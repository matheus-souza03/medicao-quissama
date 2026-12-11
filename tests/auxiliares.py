"""Funções de apoio para os testes."""

import datetime as dt
import io
from pathlib import Path

import openpyxl
from PIL import Image

RAIZ_PROJETO = Path(__file__).resolve().parent.parent
CABECALHO = ["Carimbo de data/hora", "Logradouro:", "Coluna 2", "Fotos (antes e depois)", "Bairro:", "Nº"]


def link(id_arquivo: str) -> str:
    return f"https://drive.google.com/open?id={id_arquivo}"


def criar_planilha(caminho: Path, linhas: list[list]) -> Path:
    livro = openpyxl.Workbook()
    aba = livro.active
    aba.title = "Respostas ao formulário 1"
    aba.append(CABECALHO)
    for linha in linhas:
        aba.append(linha)
    livro.save(caminho)
    return caminho


def foto_jpeg(largura: int = 300, altura: int = 400, cor: str = "steelblue") -> bytes:
    saida = io.BytesIO()
    Image.new("RGB", (largura, altura), cor).save(saida, "JPEG")
    return saida.getvalue()


# Aba "Lançamentos" gravada pelo Apps Script (docs/lancamento_offline/especificacao.md).
CABECALHO_LANCAMENTOS = [
    "Carimbo de data/hora", "Logradouro", "Bairro", "Nº", "Data", "Fotos (antes e depois)",
    "Lâmpada", "Lâmpada (QTD)", "Reator", "Reator (QTD)", "Cabo", "Cabo (metros)", "Braço", "Braço (QTD)",
    "Luminária", "Luminária (QTD)", 'Eletroduto de pvc 3/4" (metros)', "Cinta (par)", "Porca/Arruela (QTD)",
    "Parafuso", "Parafuso (QTD)", "Relé (QTD)", "Base para relé (QTD)", "Chave contactora", "Disjuntor",
    "Receptáculo (QTD)", "Conector Perfurante (QTD)", "ID", "Recebido em", "Reaproveitado", "Foto de dia",
]
CABECALHO_CONFIGURACOES = ["Feriados municipais (repetem todo ano)", "Outros dias sem expediente", "Dias com expediente"]


def lancamento(n: int, foto_de_dia: bool = False, noturna: bool = False) -> list:
    """Linha da aba "Lançamentos" para o serviço n, com material e colunas de controle.

    Registrado em 01/07/2026 às 9h0n; noturna: às 20:30 (fora da faixa que a prefeitura aceita).
    """
    momento = dt.datetime(2026, 7, 1, 20, 30) if noturna else dt.datetime(2026, 7, 1, 9, 0) + dt.timedelta(minutes=n)
    material = ["LVS 150", 2, "", None, "PP 2x1,5", 12.5] + [None] * 15
    return [momento, f"Rua {n}", "Centro", str(n), momento.date(), f"{link(f'a{n}')}, {link(f'd{n}')}",
            *material, f"uuid-{n}", momento + dt.timedelta(hours=1), n % 2 == 0, foto_de_dia]


def planilha_do_app(quantidade: int, com_lancamentos: bool = True, foto_de_dia: tuple = (), noturnas: tuple = ()) -> bytes:
    """Planilha como a exportada do Google: "Configurações", a aba antiga do Forms e "Lançamentos"."""
    livro = openpyxl.Workbook()
    configuracoes = livro.active
    configuracoes.title = "Configurações"
    configuracoes.append(CABECALHO_CONFIGURACOES)
    configuracoes.append(["12/06", "20/11/2026", None])
    forms = livro.create_sheet("Respostas ao formulário 1")
    forms.append(CABECALHO)
    forms.append([None, "Rua do Forms", None, f"{link('f1')}, {link('f2')}", "Centro", 1])
    if com_lancamentos:
        aba = livro.create_sheet("Lançamentos")
        aba.append(CABECALHO_LANCAMENTOS)
        for n in range(1, quantidade + 1):
            aba.append(lancamento(n, foto_de_dia=n in foto_de_dia, noturna=n in noturnas))
    saida = io.BytesIO()
    livro.save(saida)
    return saida.getvalue()
