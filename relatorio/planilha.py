"""Leitura da planilha de lançamentos (.xlsx): a do app de campo ou a antiga do Google Forms."""

from __future__ import annotations

import datetime as dt
import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import BinaryIO

import openpyxl

# Nomes aceitos para cada coluna, já normalizados (minúsculas, sem acento e sem ":").
COLUNAS = {
    "carimbo": ("carimbo de data/hora",),
    "logradouro": ("logradouro",),
    "bairro": ("bairro",),
    "numero": ("no", "n", "numero", "num"),
    "fotos": ("fotos (antes e depois)", "fotos"),
    # Caixa que o escritório marca quando o lançamento foi registrado fora do horário aceito, mas as
    # fotos têm luz do dia (dias de verão): entra no relatório mesmo assim
    "foto_de_dia": ("foto de dia",),
}
COLUNAS_OBRIGATORIAS = ("logradouro", "bairro", "numero", "fotos")
NOME_ABA = "Lançamentos"  # aba gravada pelo app de campo (apps_script/); outras colunas dela são ignoradas
LINHAS_PROCURANDO_CABECALHO = 10

RE_LINK = re.compile(r"https?://[^\s,;]+")
RE_OBSERVACAO = re.compile(r"[\s,;\-–]*\bobs\b.*$", re.IGNORECASE | re.DOTALL)
RE_PARENTESES = re.compile(r"\s*\([^)]*\)?")
RE_SEM_NUMERO = re.compile(r"s\s*/?\s*n[º°o.]?", re.IGNORECASE)
RE_DATA_HORA = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?")
RE_MARCADO = re.compile(r"true|verdadeiro|sim|x")
EPOCA_EXCEL = dt.datetime(1899, 12, 30)


class ErroPlanilha(Exception):
    """Problema que impede a leitura da planilha; a mensagem é exibida ao usuário."""


@dataclass
class Registro:
    """Uma linha da planilha: um serviço, com foto de antes, de depois e o endereço."""

    linha: int  # número da linha como aparece no Excel/Google Planilhas
    logradouro: str
    bairro: str
    numero: str
    link_antes: str | None
    link_depois: str | None
    avisos: list[str] = field(default_factory=list)
    carimbo: dt.datetime | None = None  # "Carimbo de data/hora": registrado à noite = fora do relatório
    foto_de_dia: bool = False  # caixa "Foto de dia" marcada: entra no relatório mesmo fora do horário


def localizar_planilha(pasta: Path) -> tuple[Path, list[Path]]:
    """Retorna a planilha .xlsx mais recente da pasta e a lista das outras encontradas."""
    candidatas = sorted(
        (p for p in pasta.glob("*.xlsx") if not p.name.startswith(("~$", "."))),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    if not candidatas:
        raise ErroPlanilha(f'Nenhuma planilha (.xlsx) foi encontrada na pasta "{pasta.name}".')
    return candidatas[0], candidatas[1:]


def ler_registros(arquivo: Path | BinaryIO, ate_linha: int | None = None) -> list[Registro]:
    """Lê os registros na ordem da planilha, ignorando linhas totalmente vazias.

    Usa a aba "Lançamentos", se existir; senão, a primeira aba com o cabeçalho esperado.
    Com ate_linha, as linhas abaixo dela são ignoradas, como se não existissem.
    """
    nome = f'"{arquivo.name}"' if isinstance(arquivo, Path) else "do Google"
    try:
        livro = openpyxl.load_workbook(arquivo, read_only=True, data_only=True)
    except Exception as erro:
        raise ErroPlanilha(f"Não foi possível abrir a planilha {nome}: {erro}") from erro

    try:
        aba_lancamentos = next((aba for aba in livro.worksheets if aba.title.strip() == NOME_ABA), None)
        for aba in [aba_lancamentos] if aba_lancamentos else livro.worksheets:
            linhas = enumerate(aba.iter_rows(values_only=True, max_row=ate_linha), start=1)
            colunas = _localizar_cabecalho(linhas)
            if colunas is None:
                continue
            registros = []
            for numero_linha, valores in linhas:
                registro = _criar_registro(numero_linha, valores, colunas)
                if registro is not None:
                    registros.append(registro)
            return registros
    finally:
        livro.close()

    onde = f'A aba "{NOME_ABA}" da planilha {nome}' if aba_lancamentos else f"A planilha {nome}"
    raise ErroPlanilha(
        f"{onde} não tem as colunas esperadas: "
        '"Logradouro:", "Bairro:", "Nº" e "Fotos (antes e depois)".'
    )


def limpar_endereco(valor: object) -> str:
    """Remove espaços extras e observações, como faz o Gledson ao montar o relatório à mão.

    Ex.: "Rua Barão de vila franca,obs: praça Mário Moreira." -> "Rua Barão de vila franca"
         "Estrada de palmeirinha ( casa rosa )"             -> "Estrada de palmeirinha"
    """
    original = _sem_espacos_extras(valor)
    texto = RE_PARENTESES.sub("", RE_OBSERVACAO.sub("", original)).strip(" ,;-–.")
    return texto or original


def formatar_numero(valor: object) -> tuple[str, str | None]:
    """Formata a coluna "Nº". Retorna (texto, aviso ou None)."""
    if valor is None:
        return "", None
    if isinstance(valor, (dt.datetime, dt.date)):
        # O Excel/Google às vezes converte o número digitado em data; a data guarda o número original.
        momento = valor if isinstance(valor, dt.datetime) else dt.datetime.combine(valor, dt.time())
        numero = str((momento - EPOCA_EXCEL).days)
        return numero, f'o Nº veio como data ({momento:%d/%m/%Y}); foi usado "{numero}". Confira.'
    if isinstance(valor, float) and valor.is_integer():
        return str(int(valor)), None
    texto = _sem_espacos_extras(valor)
    if re.fullmatch(r"[0-9]+", texto):
        return str(int(texto)), None  # "03" -> "3"
    if RE_SEM_NUMERO.fullmatch(texto):
        return "S/N", None
    return texto, None


def ler_data_hora(valor: object) -> dt.datetime | None:
    """Data e hora de uma célula: data do Excel/Planilhas ou texto "30/10/2026 14:05:00".

    Célula só com a data (o Planilhas guarda meia-noite em ponto) ou outra coisa: None, como sem carimbo.
    """
    if isinstance(valor, (int, float)) and not isinstance(valor, bool) and 0 < valor < 2958466:
        valor = EPOCA_EXCEL + dt.timedelta(days=valor)
    if isinstance(valor, dt.datetime):
        return None if valor.time() == dt.time() else valor
    achado = RE_DATA_HORA.fullmatch(_sem_espacos_extras(valor))
    if not achado:
        return None
    dia, mes, ano, hora, minuto, segundo = (int(parte or 0) for parte in achado.groups())
    try:
        return dt.datetime(ano, mes, dia, hora, minuto, segundo)
    except ValueError:
        return None


def marcado(valor: object) -> bool:
    """Caixa de marcar: VERDADEIRO no Planilhas (ou o texto "TRUE", "sim", "x")."""
    return valor is True or bool(RE_MARCADO.fullmatch(_normalizar(valor)))


def extrair_links(valor: object) -> list[str]:
    return RE_LINK.findall(str(valor)) if valor is not None else []


def _localizar_cabecalho(linhas) -> dict[str, int] | None:
    for numero_linha, valores in linhas:
        colunas: dict[str, int] = {}
        for indice, valor in enumerate(valores):
            nome = _normalizar(valor)
            for chave, aceitos in COLUNAS.items():
                if nome in aceitos and chave not in colunas:
                    colunas[chave] = indice
        if all(chave in colunas for chave in COLUNAS_OBRIGATORIAS):
            return colunas
        if numero_linha >= LINHAS_PROCURANDO_CABECALHO:
            return None
    return None


def _criar_registro(numero_linha: int, valores: tuple, colunas: dict[str, int]) -> Registro | None:
    def valor(chave: str) -> object:
        indice = colunas.get(chave)
        if indice is None or indice >= len(valores):
            return None
        return valores[indice]

    # Uma caixa desmarcada numa linha sem nada não faz dela um lançamento.
    if all(_vazio(valor(chave)) for chave in colunas if chave != "foto_de_dia"):
        return None

    avisos = []
    links = extrair_links(valor("fotos"))
    if len(links) > 2:
        avisos.append(f"tem {len(links)} links de fotos; foram usados os dois primeiros.")
    numero, aviso_numero = formatar_numero(valor("numero"))
    if aviso_numero:
        avisos.append(aviso_numero)

    return Registro(
        linha=numero_linha,
        logradouro=limpar_endereco(valor("logradouro")),
        bairro=limpar_endereco(valor("bairro")),
        numero=numero,
        link_antes=links[0] if len(links) > 0 else None,
        link_depois=links[1] if len(links) > 1 else None,
        avisos=avisos,
        carimbo=ler_data_hora(valor("carimbo")),
        foto_de_dia=marcado(valor("foto_de_dia")),
    )


def _normalizar(valor: object) -> str:
    if valor is None:
        return ""
    texto = unicodedata.normalize("NFKD", str(valor).replace("°", "o"))
    texto = "".join(c for c in texto if not unicodedata.combining(c))
    return " ".join(texto.lower().split()).rstrip(" :")


def _sem_espacos_extras(valor: object) -> str:
    return " ".join(str(valor).split()) if valor is not None else ""


def _vazio(valor: object) -> bool:
    return valor is None or (isinstance(valor, str) and not valor.strip())
