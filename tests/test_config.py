import datetime as dt

import pytest

from relatorio.config import ErroConfiguracao, montar


def montar_listas(**valores):
    padrao = dict(
        data_inicial="27/09/2026",
        data_final="26/10/2026",
        nome_arquivo="RFM57",
        feriados_municipais=[],
        outros_dias=[],
        dias_com_expediente=[],
    )
    return montar(**{**padrao, **valores})


def test_montar_a_partir_de_listas():
    cfg = montar_listas(
        feriados_municipais=["12/06", " ", "29/02"],
        outros_dias=["20/11/2026", ""],
        dias_com_expediente=[" 24/12/2026 "],
    )
    assert (cfg.data_inicial, cfg.data_final, cfg.nome_arquivo) == (dt.date(2026, 9, 27), dt.date(2026, 10, 26), "RFM57")
    assert cfg.feriados_municipais == {(12, 6), (29, 2)}
    assert cfg.outros_dias_sem_expediente == {dt.date(2026, 11, 20)}
    assert cfg.dias_com_expediente == {dt.date(2026, 12, 24)}


@pytest.mark.parametrize(
    "valores, mensagem",
    [
        ({"data_inicial": "2026-09-27"}, 'O campo "data_inicial" deve estar no formato DD/MM/AAAA'),
        ({"data_final": "31/02/2026"}, '"data_final"'),
        ({"data_inicial": "27/10/2026", "data_final": "26/09/2026"}, "anterior"),
        ({"data_final": "26/10/2027"}, "mais de 62 dias"),
        ({"outros_dias": ["20/11"]}, '"outros_dias" deve estar no formato DD/MM/AAAA'),
        ({"feriados_municipais": ["32/01"]}, '"feriados_municipais" deve ter datas no formato DD/MM'),
    ],
)
def test_montar_com_valores_invalidos(valores, mensagem):
    with pytest.raises(ErroConfiguracao, match=mensagem):
        montar_listas(**valores)


def test_montar_limpa_o_nome_do_arquivo():
    assert montar_listas(nome_arquivo=' RFM:57/<out>?.docx ').nome_arquivo == "RFM57out"
    assert montar_listas(nome_arquivo=' *?. ').nome_arquivo == "Relatorio_Fotografico_27-09-2026_a_26-10-2026"
