import datetime as dt
from decimal import Decimal

from relatorio.calendario import montar_calendario
from relatorio.carga_horaria import (
    CAMPOS,
    HORAS_EQUIPAMENTOS_NO_MES,
    dividir_pelos_dias,
    horas_dos_dias,
)

# Medição 57 e relatório feito à mão (RF 57): 25/09 a 24/10/2026, 20 dias com expediente (12/10 é feriado).
DIA_DO_RF57 = ["11,65", "2,85", "6,40", "1,60", "11,65", "2,85", "6,40", "1,60", "6,00", "2,00"]


def equipamentos(campos):
    return [campos[f"HORAS_EQUIPAMENTO_{n}"] for n in range(1, 11)]


def mao_de_obra(campos):
    return [campos[f"HORAS_MAO_DE_OBRA_{n}"] for n in range(1, 6)]


def test_dividir_igual_e_o_ultimo_dia_acerta():
    assert dividir_pelos_dias(Decimal(233), 20) == [Decimal("11.65")] * 20
    assert dividir_pelos_dias(Decimal(233), 21) == [Decimal("11.10")] * 20 + [Decimal("11.00")]
    assert dividir_pelos_dias(Decimal(57), 22) == [Decimal("2.59")] * 21 + [Decimal("2.61")]
    assert dividir_pelos_dias(Decimal(40), 0) == []
    assert dividir_pelos_dias(Decimal("0.1"), 30) == [Decimal("0.00")] * 29 + [Decimal("0.10")]  # nunca negativo


def test_a_soma_sempre_bate_e_o_ultimo_fica_perto_dos_outros():
    for total in (Decimal(t) for t in HORAS_EQUIPAMENTOS_NO_MES):
        for dias in range(1, 63):
            partes = dividir_pelos_dias(total, dias)
            assert len(partes) == dias and sum(partes) == total
            assert len(set(partes[:-1])) <= 1
            # A média arredondada ao centésimo: o último dia fica no máximo meio centésimo por dia longe dos outros.
            assert abs(partes[-1] - partes[0]) <= Decimal("0.005") * dias


def test_periodo_do_rf57_fica_igual_ao_feito_a_mao():
    dias = montar_calendario(dt.date(2026, 9, 25), dt.date(2026, 10, 24))
    horas = horas_dos_dias(dias)
    assert len(horas) == 30
    for dia, campos in zip(dias, horas):
        assert set(campos) == set(CAMPOS)
        if dia.tem_expediente:
            assert equipamentos(campos) == DIA_DO_RF57
            assert mao_de_obra(campos) == ["8", "4", "2", "8", "8"]
        else:  # sábados, domingos e o feriado de 12/10: em branco
            assert set(campos.values()) == {""}


def test_mes_com_21_dias_uteis_acerta_no_ultimo():
    dias = montar_calendario(dt.date(2026, 6, 26), dt.date(2026, 7, 25))
    uteis = [campos for dia, campos in zip(dias, horas_dos_dias(dias)) if dia.tem_expediente]
    assert len(uteis) == 21
    assert equipamentos(uteis[0])[:4] == ["11,10", "2,71", "6,10", "1,52"]
    assert equipamentos(uteis[-1])[:4] == ["11,00", "2,80", "6,00", "1,60"]
    for n, total in enumerate(HORAS_EQUIPAMENTOS_NO_MES, 1):
        soma = sum(Decimal(campos[f"HORAS_EQUIPAMENTO_{n}"].replace(",", ".")) for campos in uteis)
        assert soma == Decimal(total)


def test_periodo_sem_dia_util_fica_todo_em_branco():
    dias = montar_calendario(dt.date(2026, 7, 4), dt.date(2026, 7, 5))  # sábado e domingo
    assert [set(campos.values()) for campos in horas_dos_dias(dias)] == [{""}, {""}]
