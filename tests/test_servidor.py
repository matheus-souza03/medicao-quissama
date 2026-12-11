import base64
import io

import docx
import pytest

from relatorio import servidor
from relatorio.imagens import ErroFoto
from tests.auxiliares import foto_jpeg, planilha_do_app

CHAVE = "chave-de-teste"
# sexta 03/07/2026 a segunda 06/07/2026: 2 dias com expediente = 12 lançamentos (linhas 2 a 13)
PEDIDO = {
    "planilha_id": "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abc",
    "ate_linha": 15,
    "data_inicial": "03/07/2026",
    "data_final": "06/07/2026",
    "nome_arquivo": "RFM57",
    "feriados_municipais": ["12/06"],
    "outros_dias": [],
    "dias_com_expediente": [],
}


@pytest.fixture
def cliente_com(monkeypatch):
    monkeypatch.setenv("CHAVE_GERADOR", CHAVE)

    def criar(lancamentos: int = 14, exportar=None, noturnas: tuple = ()):
        """noturnas: lançamentos registrados às 20:30 (fora da faixa que a prefeitura aceita)."""
        pedidos = {}

        def exportar_falso(planilha_id):
            pedidos["planilha_id"] = planilha_id
            return planilha_do_app(lancamentos, noturnas=noturnas)

        def baixar_falso(ids):
            pedidos["ids"] = ids
            return {i: ErroFoto("Foto não encontrada no Google Drive.") if i == "a5" else foto_jpeg() for i in ids}

        app = servidor.criar_app(exportar=exportar or exportar_falso, baixar=baixar_falso)
        return app.test_client(), pedidos

    return criar


def gerar(cliente, chave=CHAVE, **mudancas):
    cabecalhos = {"X-Chave": chave} if chave is not None else {}
    return cliente.post("/gerar", json={**PEDIDO, **mudancas}, headers=cabecalhos)


def test_teste_de_vida_sem_codigo(cliente_com):
    cliente, _ = cliente_com()
    resposta = cliente.get("/")
    assert resposta.status_code == 200
    assert resposta.get_json() == {"ok": True, "servico": "relatorio"}


@pytest.mark.parametrize("chave", [None, "", "errada", "chave-de-teste "])
def test_codigo_ausente_ou_errado_recebe_403_sem_detalhes(cliente_com, chave):
    cliente, pedidos = cliente_com()
    resposta = gerar(cliente, chave=chave)
    assert resposta.status_code == 403
    assert resposta.get_json() == {"ok": False, "erro": "Acesso negado."}
    assert pedidos == {}  # nem chegou a ler a planilha


def test_servidor_sem_chave_configurada_recusa_tudo(cliente_com, monkeypatch, capsys):
    cliente, _ = cliente_com()
    monkeypatch.delenv("CHAVE_GERADOR")
    assert gerar(cliente, chave="").status_code == 403
    assert gerar(cliente, chave="qualquer").status_code == 403
    assert "CHAVE_GERADOR não está configurada" in capsys.readouterr().out


def test_geracao_com_sobra(cliente_com, capsys):
    cliente, pedidos = cliente_com(lancamentos=14)  # linhas 2 a 15
    resposta = gerar(cliente)
    corpo = resposta.get_json()

    assert resposta.status_code == 200 and corpo["ok"] is True
    assert pedidos["planilha_id"] == PEDIDO["planilha_id"]
    assert len(pedidos["ids"]) == 24  # 12 lançamentos usados x 2 fotos
    assert corpo["nome_arquivo"] == "RFM57"
    assert (corpo["registros_usados"], corpo["primeira_linha"], corpo["ultima_linha_usada"]) == (12, 2, 13)
    assert corpo["sobra"] == {"de": 14, "ate": 15, "quantidade": 2}
    assert corpo["periodo"] == "03/07/2026 a 06/07/2026 (4 dias, 2 com expediente = 12 atividades)"
    assert "03/07/2026 – Equipe 2, Ponto 2, foto ANTES (linha 6): Foto não encontrada no Google Drive." in corpo["ocorrencias"]
    assert any("2 registro(s) não couberam no período (linhas 14 a 15)" in o for o in corpo["ocorrencias"])

    documento = docx.Document(io.BytesIO(base64.b64decode(corpo["docx_base64"])))
    texto = "".join(no.text or "" for no in documento.element.body.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t"))
    assert "Rua 1" in texto and "Rua 12" in texto and "Rua 13" not in texto

    log = capsys.readouterr().out
    assert "Exportar planilha" in log and "Baixar fotos" in log and "Montar documento" in log
    assert CHAVE not in log


def test_geracao_sem_sobra_e_ate_linha_corta_os_de_baixo(cliente_com):
    cliente, _ = cliente_com(lancamentos=14)
    corpo = gerar(cliente, ate_linha=11).get_json()  # linhas 2 a 11: 10 lançamentos, cabem nos 2 dias
    assert corpo["ok"] is True
    assert (corpo["registros_usados"], corpo["ultima_linha_usada"], corpo["sobra"]) == (10, 11, None)
    documento = docx.Document(io.BytesIO(base64.b64decode(corpo["docx_base64"])))
    assert len(documento.sections) == 8  # 4 dias x 2 seções


@pytest.mark.parametrize(
    "mudancas, mensagem",
    [
        ({"data_inicial": "2026-07-03"}, 'O campo "data_inicial" deve estar no formato DD/MM/AAAA'),
        ({"data_final": "30/09/2026"}, "mais de 62 dias"),
        ({"outros_dias": ["20/11"]}, '"outros_dias" deve estar no formato DD/MM/AAAA'),
        ({"ate_linha": 1}, '"ate_linha"'),
        ({"ate_linha": "15"}, '"ate_linha"'),
        ({"planilha_id": "../../outra"}, '"planilha_id"'),
        ({"feriados_municipais": "12/06"}, '"feriados_municipais" deve ser uma lista'),
    ],
)
def test_pedido_invalido_vira_ok_false_com_a_mensagem(cliente_com, mudancas, mensagem):
    cliente, pedidos = cliente_com()
    resposta = gerar(cliente, **mudancas)
    corpo = resposta.get_json()
    assert resposta.status_code == 400 and corpo["ok"] is False
    assert mensagem in corpo["erro"]
    assert pedidos == {}


def test_aba_sem_lancamentos(cliente_com):
    cliente, _ = cliente_com(lancamentos=0)
    resposta = gerar(cliente)
    assert resposta.status_code == 422
    assert resposta.get_json() == {
        "ok": False,
        "erro": 'A aba "Lançamentos" não tem nenhum lançamento até a linha 15. Não há o que colocar no relatório.',
    }


def test_erro_inesperado_nao_mostra_detalhes(cliente_com, capsys):
    def exportar_quebrado(_id):
        raise RuntimeError("detalhe interno")

    cliente, _ = cliente_com(exportar=exportar_quebrado)
    resposta = gerar(cliente)
    assert resposta.status_code == 500
    assert resposta.get_json() == {"ok": False, "erro": "Erro inesperado no gerador. Avise quem mantém o programa."}
    log = capsys.readouterr().out
    assert "RuntimeError: detalhe interno" in log and '"severity": "ERROR"' in log


def test_lancamentos_registrados_a_noite_ficam_fora(cliente_com):
    # lançamento 3 = linha 4 (antes do corte); lançamento 15 = linha 16 (entre as sobras)
    cliente, pedidos = cliente_com(lancamentos=16, noturnas=(3, 15))
    corpo = gerar(cliente, ate_linha=17).get_json()
    assert corpo["ok"] is True
    assert corpo["fora_do_horario"] == [4, 16]  # vão direto para "Lançamentos Antigos"
    # 12 vagas: linhas 2, 3 e 5 a 14; sobram a 15 e a 17.
    assert (corpo["registros_usados"], corpo["ultima_linha_usada"], corpo["sobra"]) == (12, 14, {"de": 15, "ate": 17, "quantidade": 2})
    assert "Linha 4 (Rua 3, 3) ficou fora do relatório: registrado às 20:30 de 01/07/2026, fora das 5:45 às 18:15." in corpo["ocorrencias"]
    # a linha 16, no meio da sobra, sai da aba: não fica para o próximo relatório
    assert "2 registro(s) não couberam no período (linhas 15 e 17). Eles devem entrar no próximo relatório." in corpo["ocorrencias"]
    assert len(pedidos["ids"]) == 24 and "a3" not in pedidos["ids"]  # as fotos dos que ficaram fora nem são baixadas
