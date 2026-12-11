import datetime as dt
import io
import os
import time

import pytest

from relatorio.planilha import ErroPlanilha, formatar_numero, ler_data_hora, ler_registros, limpar_endereco, localizar_planilha, marcado
from tests.auxiliares import CABECALHO_LANCAMENTOS, criar_planilha, link, planilha_do_app


@pytest.mark.parametrize(
    "valor, esperado",
    [(14.0, "14"), (195, "195"), ("03", "3"), (" 1330 ", "1330"), ("s/n", "S/N"), ("S/N", "S/N"), ("Casa b", "Casa b"), (None, "")],
)
def test_formatar_numero(valor, esperado):
    assert formatar_numero(valor) == (esperado, None)


def test_numero_que_virou_data_volta_a_ser_numero():
    numero, aviso = formatar_numero(dt.datetime(1901, 8, 6))
    assert numero == "584"
    assert "584" in aviso


@pytest.mark.parametrize(
    "valor, esperado",
    [
        ("Rua Barão de vila franca,obs: praça Mário Moreira.", "Rua Barão de vila franca"),
        ("Estrada de palmeirinha ( casa rosa )", "Estrada de palmeirinha"),
        ("Estrada de morrinhos  ( sítio 3 irmãos  )", "Estrada de morrinhos"),
        ("  Avenida   atlântica ", "Avenida atlântica"),
        ("Rua Obstáculo", "Rua Obstáculo"),
        ("(fazenda)", "(fazenda)"),
        (None, ""),
    ],
)
def test_limpar_endereco(valor, esperado):
    assert limpar_endereco(valor) == esperado


def test_ler_registros_na_ordem_da_planilha(tmp_path):
    carimbo = dt.datetime(2026, 7, 1, 9, 30)
    caminho = criar_planilha(
        tmp_path / "p.xlsx",
        [
            [carimbo, "Rua A ", carimbo, f"{link('a1')}, {link('a2')}", "Centro ", 14.0],
            [carimbo, "Rua B", carimbo, link("b1"), "Matias", "03"],
            [None, None, None, None, None, None],
            [carimbo, "Rua C", carimbo, f"{link('c1')}, {link('c2')}, {link('c3')}", "Caxias", "S/N"],
            [carimbo, None, carimbo, " ", None, None],
        ],
    )
    registros = ler_registros(caminho)

    assert [r.linha for r in registros] == [2, 3, 5, 6]
    a, b, c, vazio = registros
    assert (a.logradouro, a.bairro, a.numero) == ("Rua A", "Centro", "14")
    assert (a.link_antes, a.link_depois) == (link("a1"), link("a2"))
    assert (b.link_antes, b.link_depois, b.numero) == (link("b1"), None, "3")
    assert (c.link_antes, c.link_depois) == (link("c1"), link("c2"))
    assert "3 links" in c.avisos[0]
    assert (vazio.link_antes, vazio.link_depois) == (None, None)


def test_planilha_sem_as_colunas_esperadas(tmp_path):
    import openpyxl

    livro = openpyxl.Workbook()
    livro.active.append(["Nome", "Telefone"])
    livro.save(tmp_path / "outra.xlsx")
    with pytest.raises(ErroPlanilha, match="colunas esperadas"):
        ler_registros(tmp_path / "outra.xlsx")


def test_localizar_planilha_usa_a_mais_recente(tmp_path):
    antiga = criar_planilha(tmp_path / "antiga.xlsx", [])
    nova = criar_planilha(tmp_path / "nova.xlsx", [])
    (tmp_path / "~$nova.xlsx").write_bytes(b"arquivo temporario do Excel")
    os.utime(antiga, (time.time() - 3600, time.time() - 3600))

    assert localizar_planilha(tmp_path) == (nova, [antiga])


def test_localizar_planilha_sem_arquivo(tmp_path):
    with pytest.raises(ErroPlanilha, match="Nenhuma planilha"):
        localizar_planilha(tmp_path)


def test_aba_lancamentos_mesmo_nao_sendo_a_primeira():
    # Antes dela: "Configurações" e a aba antiga do Forms, que também tem o cabeçalho esperado.
    registros = ler_registros(io.BytesIO(planilha_do_app(3)))
    assert [(r.linha, r.logradouro) for r in registros] == [(2, "Rua 1"), (3, "Rua 2"), (4, "Rua 3")]


def test_sem_aba_lancamentos_ignora_configuracoes_e_usa_a_primeira_com_cabecalho():
    registros = ler_registros(io.BytesIO(planilha_do_app(0, com_lancamentos=False)))
    assert [r.logradouro for r in registros] == ["Rua do Forms"]


def test_colunas_extras_da_aba_lancamentos_sao_ignoradas_sem_aviso():
    (registro,) = ler_registros(io.BytesIO(planilha_do_app(1)))
    assert (registro.logradouro, registro.bairro, registro.numero) == ("Rua 1", "Centro", "1")
    assert (registro.link_antes, registro.link_depois) == (link("a1"), link("d1"))
    assert registro.avisos == []
    for coluna in ("ID", "Recebido em", "Data", "Reaproveitado"):
        assert coluna in CABECALHO_LANCAMENTOS


def test_ate_linha_ignora_as_linhas_de_baixo():
    arquivo = planilha_do_app(10)
    assert [r.linha for r in ler_registros(io.BytesIO(arquivo), ate_linha=5)] == [2, 3, 4, 5]
    assert len(ler_registros(io.BytesIO(arquivo), ate_linha=500)) == 10
    assert ler_registros(io.BytesIO(arquivo), ate_linha=2)[-1].linha == 2


def test_aba_lancamentos_sem_cabecalho(tmp_path):
    import openpyxl

    livro = openpyxl.Workbook()
    livro.active.title = "Lançamentos"
    livro.active.append(["Nome", "Telefone"])
    livro.save(tmp_path / "p.xlsx")
    with pytest.raises(ErroPlanilha, match='aba "Lançamentos".*colunas esperadas'):
        ler_registros(tmp_path / "p.xlsx")


def test_carimbo_e_caixa_foto_de_dia():
    registros = ler_registros(io.BytesIO(planilha_do_app(2, foto_de_dia=(2,))))
    assert [r.carimbo for r in registros] == [dt.datetime(2026, 7, 1, 9, 1), dt.datetime(2026, 7, 1, 9, 2)]
    assert [r.foto_de_dia for r in registros] == [False, True]
    assert ler_data_hora("30/10/2026 19:42") == dt.datetime(2026, 10, 30, 19, 42)
    assert ler_data_hora(" 9/11/2026  05:45:10 ") == dt.datetime(2026, 11, 9, 5, 45, 10)
    assert ler_data_hora(46000.5) == dt.datetime(2025, 12, 9, 12, 0)  # data do Excel em número
    # Só a data (texto, célula de data ou número inteiro): sem hora, como sem carimbo
    for valor in ("", None, "19:42", "31/02/2026 10:00", "09/11/2026", dt.datetime(2026, 11, 9), 46335, True):
        assert ler_data_hora(valor) is None
    assert [marcado(v) for v in (True, "TRUE", "Verdadeiro", "x", False, "FALSE", "", None, 1)] == [True] * 4 + [False] * 5


def test_linha_so_com_a_caixa_desmarcada_nao_e_lancamento(tmp_path):
    import openpyxl

    livro = openpyxl.Workbook()
    aba = livro.active
    aba.title = "Lançamentos"
    aba.append(CABECALHO_LANCAMENTOS)
    aba.append([None] * (len(CABECALHO_LANCAMENTOS) - 1) + [False])
    livro.save(tmp_path / "p.xlsx")
    assert ler_registros(tmp_path / "p.xlsx") == []


def test_planilha_do_forms_sem_a_caixa(tmp_path):
    caminho = criar_planilha(tmp_path / "p.xlsx", [[dt.datetime(2026, 7, 1, 19, 0), "Rua A", None, link("a1"), "Centro", 1]])
    (registro,) = ler_registros(caminho)
    assert (registro.carimbo, registro.foto_de_dia) == (dt.datetime(2026, 7, 1, 19, 0), False)
