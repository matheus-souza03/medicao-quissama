"""Montagem do relatório fotográfico: distribui os registros, obtém as fotos e gera o .docx."""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Callable

from . import calendario, carga_horaria, config, distribuicao, documento, google_drive
from .distribuicao import DiaDoRelatorio
from .imagens import ErroFoto
from .planilha import Registro

MOMENTOS = ("ANTES", "DEPOIS")
# A prefeitura não aceita fotos tiradas à noite: só entram os lançamentos registrados nesta faixa
# (o "Carimbo de data/hora", hora do celular).
HORA_PRIMEIRA_FOTO = dt.time(5, 45)
HORA_ULTIMA_FOTO = dt.time(18, 15)
TEXTO_FAIXA_DAS_FOTOS = "das 5:45 às 18:15"
ATIVIDADES_POR_DIA = distribuicao.EQUIPES * distribuicao.PONTOS_POR_EQUIPE

BaixarFotos = Callable[[list[str]], "dict[str, bytes | ErroFoto]"]


@dataclass
class Resultado:
    """Relatório montado em memória, pronto para ser devolvido pelo servidor."""

    docx: bytes
    ocorrencias: list[str]
    usados: list[Registro]
    sobra: list[Registro]  # registros que não couberam no período (abrem o próximo relatório)
    fora_do_horario: list[Registro]  # registrados à noite: fora do relatório, vão direto para "Lançamentos Antigos"
    periodo: str  # ex.: "27/09/2026 a 26/10/2026 (30 dias, 21 com expediente = 126 atividades)"


def montar_relatorio(
    cfg: config.Configuracao,
    registros: list[Registro],
    baixar_fotos: BaixarFotos | None,
    caminho_modelo: Path,
) -> Resultado:
    """Distribui os registros, obtém as fotos e monta o .docx em memória.

    baixar_fotos recebe os IDs do Drive das fotos usadas; None = sem baixar fotos.
    """
    dias = _calendario(cfg)
    # Os registrados à noite não ocupam vaga e, de qualquer linha, vão direto para "Lançamentos Antigos".
    fora = [registro for registro in registros if registrado_fora_do_horario(registro)]
    noturnos = {registro.linha for registro in fora}
    dias_relatorio, sobra = distribuicao.distribuir(dias, [r for r in registros if r.linha not in noturnos])
    usados = [registro for dia in dias_relatorio for registro in _registros_do_dia(dia)]
    ids = [
        id_arquivo
        for registro in usados
        for link in (registro.link_antes, registro.link_depois)
        if link and (id_arquivo := google_drive.id_do_link(link))
    ]
    sem_fotos = baixar_fotos is None
    fotos = {} if sem_fotos else baixar_fotos(ids)

    def obter_foto(registro: Registro, momento: str) -> bytes | ErroFoto:
        if sem_fotos:
            return ErroFoto("Fotos não baixadas.")
        link = registro.link_antes if momento == "ANTES" else registro.link_depois
        if not link:
            return ErroFoto("Link da foto ausente na planilha.")
        id_arquivo = google_drive.id_do_link(link)
        if not id_arquivo:
            return ErroFoto("O link da foto não é do Google Drive.")
        return fotos.get(id_arquivo) or ErroFoto("A foto não foi baixada.")

    relatorio = documento.Documento(caminho_modelo)
    # Página de carga horária: horas da mão de obra e dos veículos (o total do mês dividido pelos dias úteis).
    horas = carga_horaria.horas_dos_dias([dia.dia for dia in dias_relatorio])
    for dia, horas_do_dia in zip(dias_relatorio, horas):
        relatorio.adicionar_dia(dia, obter_foto, horas_do_dia)
    saida = BytesIO()
    relatorio.salvar(saida)

    return Resultado(
        docx=saida.getvalue(),
        ocorrencias=_ocorrencias(dias_relatorio, sobra, fora, obter_foto, incluir_fotos=not sem_fotos),
        usados=usados,
        sobra=sobra,
        fora_do_horario=fora,
        periodo=texto_do_periodo(dias),
    )


def registrado_fora_do_horario(registro: Registro) -> bool:
    """Registrado fora da faixa aceita pela prefeitura. Sem carimbo, ou com a caixa "Foto de dia" marcada: não."""
    return registro.carimbo is not None and not registro.foto_de_dia and not dentro_do_horario(registro.carimbo)


def dentro_do_horario(quando: dt.datetime) -> bool:
    return HORA_PRIMEIRA_FOTO <= quando.time().replace(second=0, microsecond=0) <= HORA_ULTIMA_FOTO


def texto_do_periodo(dias: list[calendario.Dia]) -> str:
    uteis = sum(dia.tem_expediente for dia in dias)
    return (
        f"{dias[0].data:%d/%m/%Y} a {dias[-1].data:%d/%m/%Y} "
        f"({len(dias)} dias, {uteis} com expediente = {uteis * ATIVIDADES_POR_DIA} atividades)"
    )


def _calendario(cfg: config.Configuracao) -> list[calendario.Dia]:
    return calendario.montar_calendario(
        cfg.data_inicial,
        cfg.data_final,
        cfg.feriados_municipais,
        cfg.outros_dias_sem_expediente,
        cfg.dias_com_expediente,
    )


def _registros_do_dia(dia: DiaDoRelatorio) -> list[Registro]:
    return [registro for equipe in dia.equipes for registro in equipe if registro is not None]


def _ocorrencias(
    dias_relatorio: list[DiaDoRelatorio],
    sobra: list[Registro],
    fora_do_horario: list[Registro],
    obter_foto: Callable[[Registro, str], bytes | ErroFoto],
    incluir_fotos: bool,
) -> list[str]:
    ocorrencias = []
    for dia in dias_relatorio:
        for numero_equipe, equipe in enumerate(dia.equipes, start=1):
            for numero_ponto, registro in enumerate(equipe, start=1):
                if registro is None:
                    continue
                local = f"{dia.dia.data:%d/%m/%Y} – Equipe {numero_equipe}, Ponto {numero_ponto}"
                for aviso in registro.avisos:
                    ocorrencias.append(f"{local} (linha {registro.linha}): {aviso}")
                if not incluir_fotos:
                    continue
                for momento in MOMENTOS:
                    foto = obter_foto(registro, momento)
                    if isinstance(foto, ErroFoto):
                        ocorrencias.append(f"{local}, foto {momento} (linha {registro.linha}): {foto}")

    for registro in fora_do_horario:
        ocorrencias.append(
            f"Linha {registro.linha} ({registro.logradouro}, {registro.numero or 's/n'}) ficou fora do relatório: "
            f"registrado às {registro.carimbo:%H:%M} de {registro.carimbo:%d/%m/%Y}, fora {TEXTO_FAIXA_DAS_FOTOS}."
        )

    sem_registros = [
        dia for dia in dias_relatorio if dia.dia.tem_expediente and len(_registros_do_dia(dia)) < ATIVIDADES_POR_DIA
    ]
    if sem_registros:
        ocorrencias.append(
            f"Os registros da planilha acabaram em {sem_registros[0].dia.data:%d/%m/%Y}: "
            f"{len(sem_registros)} dia(s) com expediente ficaram sem fotos (ou incompletos)."
        )
    if sobra:
        # As linhas uma a uma (em faixas): as registradas à noite no meio da sobra não ficam para o próximo.
        ocorrencias.append(
            f"{len(sobra)} registro(s) não couberam no período ({_descrever_linhas([r.linha for r in sobra])}). "
            "Eles devem entrar no próximo relatório."
        )
    return ocorrencias


def _descrever_linhas(numeros: list[int]) -> str:
    """[5, 6, 7, 9] vira "linhas 5 a 7 e 9"; [4] vira "linha 4" (como descreverLinhas, no Apps Script)."""
    faixas: list[list[int]] = []
    for numero in numeros:
        if faixas and numero == faixas[-1][1] + 1:
            faixas[-1][1] = numero
        else:
            faixas.append([numero, numero])
    partes = [str(de) if de == ate else f"{de} a {ate}" for de, ate in faixas]
    texto = partes[0] if len(partes) == 1 else f"{', '.join(partes[:-1])} e {partes[-1]}"
    return f"{'linha' if len(numeros) == 1 else 'linhas'} {texto}"
