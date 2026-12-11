"""Servidor do gerador no AWS Lambda, chamado pelo menu "Relatório > Fechar mês" da planilha.

Contrato em docs/lancamento_offline/especificacao.md ("Geração do relatório"). O servidor lê a planilha
direto do Drive como a conta de serviço, monta o .docx e devolve tudo na resposta. Não grava nada
no Drive. Publicação: docs/lancamento_offline/servidor_gerador.md e aws/publicar_lambda.sh.

Rodar no computador (teste): CHAVE_GERADOR=teste flask --app relatorio.servidor run
"""

from __future__ import annotations

import base64
import hmac
import json
import logging
import os
import re
import sys
import threading
import time
from io import BytesIO
from pathlib import Path
from typing import Callable

from flask import Flask, Response, jsonify, request

from . import config, documento, google_drive, planilha
from .imagens import ErroFoto
from .principal import montar_relatorio

RAIZ = Path(__file__).resolve().parent.parent
MODELO = RAIZ / "modelo" / "modelo_dia.docx"
RE_ID_DO_DRIVE = re.compile(r"[A-Za-z0-9_-]{20,128}")
CAMPOS_DE_TEXTO = ("data_inicial", "data_final", "nome_arquivo")
CAMPOS_DE_LISTA = ("feriados_municipais", "outros_dias", "dias_com_expediente")
ERRO_INESPERADO = "Erro inesperado no gerador. Avise quem mantém o programa."
TAMANHO_DO_PEDACO = 1024 * 1024

ExportarPlanilha = Callable[[str], bytes]
BaixarFotos = Callable[[list[str]], "dict[str, bytes | ErroFoto]"]

log = logging.getLogger("relatorio.servidor")


class ErroPedido(Exception):
    """Corpo do pedido fora do contrato; a mensagem vai para o usuário."""


class _FormatoDoLog(logging.Formatter):
    """Uma linha JSON por mensagem, com a gravidade (INFO, ERROR) em "severity": fácil de filtrar no CloudWatch."""

    def format(self, registro: logging.LogRecord) -> str:
        mensagem = registro.getMessage()
        if registro.exc_info:
            mensagem += "\n" + self.formatException(registro.exc_info)
        return json.dumps({"severity": registro.levelname, "message": mensagem}, ensure_ascii=False)


class _SaidaPadrao(logging.Handler):
    """Escreve no stdout (o Lambda envia o stdout para o CloudWatch Logs)."""

    def emit(self, registro: logging.LogRecord) -> None:
        try:
            print(self.format(registro), file=sys.stdout, flush=True)
        except Exception:
            self.handleError(registro)


def _configurar_log() -> None:
    if log.handlers:
        return
    saida = _SaidaPadrao()
    saida.setFormatter(_FormatoDoLog())
    log.addHandler(saida)
    log.setLevel(logging.INFO)
    log.propagate = False


def criar_app(exportar: ExportarPlanilha | None = None, baixar: BaixarFotos | None = None) -> Flask:
    """exportar e baixar são trocados nos testes; o padrão usa o Google como a conta de serviço."""
    _configurar_log()
    exportar = exportar or _exportar_do_drive
    baixar = baixar or _baixar_do_drive
    app = Flask(__name__)
    app.json.ensure_ascii = False
    app.json.sort_keys = False

    @app.get("/")
    def vida():
        return jsonify(ok=True, servico="relatorio")

    @app.post("/gerar")
    def gerar():
        if not _chave_confere(request.headers.get("X-Chave", "")):
            log.warning("Pedido recusado: código secreto ausente ou errado.")
            return jsonify(ok=False, erro="Acesso negado."), 403
        try:
            resposta = _gerar(request.get_json(silent=True), exportar, baixar)
        except (ErroPedido, config.ErroConfiguracao) as erro:
            log.info("Pedido recusado: %s", erro)
            return jsonify(ok=False, erro=str(erro)), 400
        except (planilha.ErroPlanilha, google_drive.ErroCredenciais, documento.ErroModelo) as erro:
            log.warning("Geração recusada: %s", erro)
            return jsonify(ok=False, erro=str(erro)), 422
        except Exception:
            log.exception("Erro inesperado na geração")
            return jsonify(ok=False, erro=ERRO_INESPERADO), 500
        # Em pedaços: a URL do Lambda usa o modo de streaming, que aceita respostas acima de 6 MB.
        corpo = json.dumps(resposta, ensure_ascii=False).encode("utf-8")
        pedacos = (corpo[i : i + TAMANHO_DO_PEDACO] for i in range(0, len(corpo), TAMANHO_DO_PEDACO))
        return Response(pedacos, mimetype="application/json")

    return app


def _chave_confere(recebida: str) -> bool:
    chave = os.environ.get("CHAVE_GERADOR", "")
    if not chave:
        log.error("CHAVE_GERADOR não está configurada no servidor: todos os pedidos são recusados.")
        return False
    return hmac.compare_digest(recebida.encode("utf-8"), chave.encode("utf-8"))


def _gerar(corpo: object, exportar: ExportarPlanilha, baixar: BaixarFotos) -> dict:
    planilha_id, ate_linha, cfg = _validar(corpo)
    log.info("Pedido: planilha %s até a linha %d, %s", planilha_id, ate_linha, cfg.nome_arquivo)

    inicio = time.monotonic()
    xlsx = exportar(planilha_id)
    log.info("Exportar planilha: %.1f s (%d KB)", time.monotonic() - inicio, len(xlsx) // 1024)

    registros = planilha.ler_registros(BytesIO(xlsx), ate_linha=ate_linha)
    if not registros:
        raise planilha.ErroPlanilha(
            f'A aba "{planilha.NOME_ABA}" não tem nenhum lançamento até a linha {ate_linha}. '
            "Não há o que colocar no relatório."
        )

    tempos = {}

    def baixar_medindo(ids: list[str]) -> dict[str, bytes | ErroFoto]:
        comeco = time.monotonic()
        fotos = baixar(ids) if ids else {}
        erros = sum(isinstance(foto, ErroFoto) for foto in fotos.values())
        log.info("Baixar fotos: %.1f s (%d fotos, %d com erro)", time.monotonic() - comeco, len(set(ids)), erros)
        tempos["montar"] = time.monotonic()
        return fotos

    resultado = montar_relatorio(cfg, registros, baixar_medindo, MODELO)
    log.info(
        "Montar documento: %.1f s (%d registros usados, %d de sobra, %d fora do horário, %d KB). Total: %.1f s",
        time.monotonic() - tempos["montar"],
        len(resultado.usados),
        len(resultado.sobra),
        len(resultado.fora_do_horario),
        len(resultado.docx) // 1024,
        time.monotonic() - inicio,
    )

    sobra = resultado.sobra
    return {
        "ok": True,
        "nome_arquivo": cfg.nome_arquivo,
        "docx_base64": base64.b64encode(resultado.docx).decode("ascii"),
        "registros_usados": len(resultado.usados),
        "primeira_linha": resultado.usados[0].linha if resultado.usados else None,
        # Até onde o "Fechar o mês" apaga: com sobra, a linha anterior à primeira que sobrou.
        "ultima_linha_usada": sobra[0].linha - 1 if sobra else ate_linha,
        "sobra": {"de": sobra[0].linha, "ate": sobra[-1].linha, "quantidade": len(sobra)} if sobra else None,
        # Linhas registradas à noite (Carimbo de data/hora fora das 5:45–18:15, sem "Foto de dia"): ficaram
        # fora do relatório e vão direto para "Lançamentos Antigos", antes ou depois de ultima_linha_usada.
        "fora_do_horario": [registro.linha for registro in resultado.fora_do_horario],
        "ocorrencias": resultado.ocorrencias,
        "periodo": resultado.periodo,
    }


def _validar(corpo: object) -> tuple[str, int, config.Configuracao]:
    if not isinstance(corpo, dict):
        raise ErroPedido("Pedido inválido: o corpo deve ser um objeto JSON.")

    planilha_id = corpo.get("planilha_id")
    if not isinstance(planilha_id, str) or not RE_ID_DO_DRIVE.fullmatch(planilha_id):
        raise ErroPedido('Pedido inválido: "planilha_id" não é um ID de planilha do Google.')

    ate_linha = corpo.get("ate_linha")
    if isinstance(ate_linha, bool) or not isinstance(ate_linha, int) or ate_linha < 2:
        raise ErroPedido('Pedido inválido: "ate_linha" deve ser um número inteiro a partir de 2.')

    for campo in CAMPOS_DE_TEXTO:
        if not isinstance(corpo.get(campo, ""), str):
            raise ErroPedido(f'Pedido inválido: "{campo}" deve ser um texto.')
    for campo in CAMPOS_DE_LISTA:
        valor = corpo.get(campo, [])
        if not isinstance(valor, list) or not all(isinstance(item, str) for item in valor):
            raise ErroPedido(f'Pedido inválido: "{campo}" deve ser uma lista de datas em texto.')

    cfg = config.montar(
        **{campo: corpo.get(campo, "") for campo in CAMPOS_DE_TEXTO},
        **{campo: corpo.get(campo, []) for campo in CAMPOS_DE_LISTA},
    )
    return planilha_id, ate_linha, cfg


# Credenciais da conta de serviço, obtidas uma vez por instância.
_credenciais = None
_trava_credenciais = threading.Lock()


def _credenciais_do_servidor():
    global _credenciais
    with _trava_credenciais:
        if _credenciais is None:
            _credenciais = google_drive.credenciais_do_servidor()
        return _credenciais


def _exportar_do_drive(planilha_id: str) -> bytes:
    return google_drive.exportar_planilha(_credenciais_do_servidor(), planilha_id)


def _baixar_do_drive(ids: list[str]) -> dict[str, bytes | ErroFoto]:
    return google_drive.baixar_fotos(_credenciais_do_servidor(), ids, google_drive.pasta_cache_servidor())


app = criar_app()
