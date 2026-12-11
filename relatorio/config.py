"""Configuração do relatório: período, nome do arquivo e dias sem expediente.

Recebida no pedido ao servidor (AWS Lambda), a partir da planilha.
"""

from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass

FORMATO_DATA = "%d/%m/%Y"
MAXIMO_DIAS_NO_PERIODO = 62
CARACTERES_PROIBIDOS_EM_NOME = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


class ErroConfiguracao(Exception):
    """Problema na configuração; a mensagem é exibida ao usuário."""


@dataclass
class Configuracao:
    data_inicial: dt.date
    data_final: dt.date
    nome_arquivo: str
    feriados_municipais: set[tuple[int, int]]  # (dia, mês), repetem todo ano
    outros_dias_sem_expediente: set[dt.date]
    dias_com_expediente: set[dt.date]


def montar(
    data_inicial: str,
    data_final: str,
    nome_arquivo: str,
    feriados_municipais: list[str],
    outros_dias: list[str],
    dias_com_expediente: list[str],
) -> Configuracao:
    """Monta a configuração a partir dos valores recebidos pelo servidor.

    As listas têm uma data por item; itens em branco são ignorados.
    """
    inicio = _data(data_inicial, "data_inicial")
    fim = _data(data_final, "data_final")
    if fim < inicio:
        raise ErroConfiguracao("A data_final não pode ser anterior à data_inicial.")
    if (fim - inicio).days + 1 > MAXIMO_DIAS_NO_PERIODO:
        raise ErroConfiguracao(
            f"O período de {inicio:%d/%m/%Y} a {fim:%d/%m/%Y} tem mais de {MAXIMO_DIAS_NO_PERIODO} dias. "
            "Confira a data inicial e a data final."
        )

    nome = CARACTERES_PROIBIDOS_EM_NOME.sub("", nome_arquivo).strip(" .")
    if nome.lower().endswith(".docx"):
        nome = nome[:-5].strip()
    if not nome:
        nome = f"Relatorio_Fotografico_{inicio:%d-%m-%Y}_a_{fim:%d-%m-%Y}"

    return Configuracao(
        data_inicial=inicio,
        data_final=fim,
        nome_arquivo=nome,
        feriados_municipais=_lista_dia_mes(feriados_municipais, "feriados_municipais"),
        outros_dias_sem_expediente=_lista_datas(outros_dias, "outros_dias"),
        dias_com_expediente=_lista_datas(dias_com_expediente, "dias_com_expediente"),
    )


def _data(texto: str, campo: str) -> dt.date:
    try:
        return dt.datetime.strptime(texto.strip(), FORMATO_DATA).date()
    except ValueError:
        raise ErroConfiguracao(
            f'O campo "{campo}" deve estar no formato DD/MM/AAAA (encontrado: "{texto.strip()}").'
        ) from None


def _lista_datas(itens: list[str], campo: str) -> set[dt.date]:
    return {_data(item, campo) for item in itens if item.strip()}


def _lista_dia_mes(itens: list[str], campo: str) -> set[tuple[int, int]]:
    dias = set()
    for item in (item.strip() for item in itens):
        if not item:
            continue
        try:
            data = dt.datetime.strptime(f"{item}/2000", FORMATO_DATA)  # 2000 é bissexto: aceita 29/02
        except ValueError:
            raise ErroConfiguracao(f'O campo "{campo}" deve ter datas no formato DD/MM (encontrado: "{item}").') from None
        dias.add((data.day, data.month))
    return dias
