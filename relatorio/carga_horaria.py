"""Horas da página de carga horária de cada dia: mão de obra e veículos e equipamentos.

Só os dias com expediente têm horas; nos outros, as células ficam em branco.
- Mão de obra: horas fixas por dia.
- Veículos e equipamentos: a medição tem o mesmo total de horas todo mês. O total é dividido pelos
  dias com expediente do período: o mesmo valor (arredondado ao centésimo) em todos, e o último dia
  acerta a diferença para a soma bater. Ex.: 233 h em 20 dias = 11,65 h por dia; em 21 dias, 11,10 h
  em 20 dias e 11,00 h no último.

A ordem é a das linhas das tabelas do modelo (campos {{HORAS_MAO_DE_OBRA_n}} e {{HORAS_EQUIPAMENTO_n}}).
"""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

from .calendario import Dia

# Horas em cada dia com expediente: Amilto (encarregado), Renato (téc. de segurança do trabalho),
# Victor (aux. técnico), Anderson e Oracy (eletricistas).
HORAS_MAO_DE_OBRA_POR_DIA = ("8", "4", "2", "8", "8")

# Horas no mês de cada veículo e equipamento, na ordem da tabela do modelo: caminhão 3,5 t (2 linhas),
# caminhão 7,5 t (CI e CP), guindauto 4 t (2), guindauto 10,5 t (2) e veículo de passeio (2).
HORAS_EQUIPAMENTOS_NO_MES = ("233", "57", "128", "32", "233", "57", "128", "32", "120", "40")

CAMPOS_MAO_DE_OBRA = tuple(f"HORAS_MAO_DE_OBRA_{n}" for n in range(1, len(HORAS_MAO_DE_OBRA_POR_DIA) + 1))
CAMPOS_EQUIPAMENTOS = tuple(f"HORAS_EQUIPAMENTO_{n}" for n in range(1, len(HORAS_EQUIPAMENTOS_NO_MES) + 1))
CAMPOS = CAMPOS_MAO_DE_OBRA + CAMPOS_EQUIPAMENTOS

CENTESIMO = Decimal("0.01")


def dividir_pelos_dias(total: Decimal, dias: int) -> list[Decimal]:
    """O total em `dias` partes de centésimos: todas iguais (o mais perto da média) e a última acerta a soma."""
    if dias <= 0:
        return []
    centesimos = int((total / CENTESIMO).to_integral_value(rounding=ROUND_HALF_UP))
    por_dia = int((Decimal(centesimos) / dias).to_integral_value(rounding=ROUND_HALF_UP))
    ultimo = centesimos - por_dia * (dias - 1)
    if ultimo < 0:  # total pequeno demais para tantos dias: arredonda para baixo
        por_dia = centesimos // dias
        ultimo = centesimos - por_dia * (dias - 1)
    return [Decimal(por_dia) * CENTESIMO] * (dias - 1) + [Decimal(ultimo) * CENTESIMO]


def horas_dos_dias(dias: list[Dia]) -> list[dict[str, str]]:
    """Para cada dia do período, o texto de cada campo de horas do modelo ("" nos dias sem expediente)."""
    uteis = sum(dia.tem_expediente for dia in dias)
    equipamentos = [dividir_pelos_dias(Decimal(total), uteis) for total in HORAS_EQUIPAMENTOS_NO_MES]
    resultado = []
    numero_util = 0
    for dia in dias:
        campos = dict.fromkeys(CAMPOS, "")
        if dia.tem_expediente:
            for campo, horas in zip(CAMPOS_MAO_DE_OBRA, HORAS_MAO_DE_OBRA_POR_DIA):
                campos[campo] = _sem_zeros(Decimal(horas))
            for campo, partes in zip(CAMPOS_EQUIPAMENTOS, equipamentos):
                campos[campo] = _duas_casas(partes[numero_util])
            numero_util += 1
        resultado.append(campos)
    return resultado


def _duas_casas(valor: Decimal) -> str:
    """11,65 / 6,40 / 2,00: como na medição e no relatório feito à mão."""
    return f"{valor:.2f}".replace(".", ",")


def _sem_zeros(valor: Decimal) -> str:
    """8 / 7,5: como a mão de obra no relatório feito à mão."""
    return format(valor.normalize(), "f").replace(".", ",")
