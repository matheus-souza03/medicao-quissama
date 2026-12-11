import datetime as dt

from relatorio import principal
from relatorio.imagens import ErroFoto
from tests.auxiliares import criar_planilha, foto_jpeg, link


def test_gera_relatorio_e_lista_ocorrencias(projeto):
    carimbo = dt.datetime(2026, 7, 1, 9, 0)
    linhas = [[carimbo, f"Rua {n}", carimbo, f"{link(f'a{n}')}, {link(f'd{n}')}", "Centro", n] for n in range(1, 14)]
    linhas[2][3] = link("a3")  # linha 4 da planilha: sem a foto DEPOIS
    criar_planilha(projeto / "entrada" / "planilha.xlsx", linhas)

    def baixar_falso(ids):
        return {i: ErroFoto("Foto não encontrada no Google Drive.") if i == "a5" else foto_jpeg() for i in ids}

    destino = principal.gerar(raiz=projeto, baixar_fotos=baixar_falso)

    assert destino == projeto / "saida" / "TESTE.docx"
    ocorrencias = (projeto / "saida" / "TESTE - ocorrencias.txt").read_text(encoding="utf-8-sig")
    assert "03/07/2026 – Equipe 1, Ponto 3, foto DEPOIS (linha 4): Link da foto ausente na planilha." in ocorrencias
    assert "03/07/2026 – Equipe 2, Ponto 2, foto ANTES (linha 6): Foto não encontrada no Google Drive." in ocorrencias
    assert "1 registro(s) não couberam no período (linha 14)" in ocorrencias

    # Gerar de novo não sobrescreve o relatório anterior (que pode ter sido editado à mão).
    assert principal.gerar(raiz=projeto, baixar_fotos=baixar_falso) == projeto / "saida" / "TESTE (2).docx"


def test_main_mostra_erro_amigavel_sem_planilha(projeto, monkeypatch, capsys):
    monkeypatch.setattr(principal, "RAIZ", projeto)
    assert principal.main([]) == 1
    assert "Nenhuma planilha" in capsys.readouterr().out


# ---------- Fotos tiradas à noite ----------

from relatorio import config as config_relatorio  # noqa: E402
from relatorio.planilha import Registro  # noqa: E402
from tests.auxiliares import RAIZ_PROJETO  # noqa: E402

MODELO = RAIZ_PROJETO / "modelo" / "modelo_dia.docx"
# sexta 03/07 e segunda 06/07/2026: 12 vagas
CFG = config_relatorio.montar("03/07/2026", "06/07/2026", "T", [], [], [])


def hora(texto):
    return None if texto is None else dt.datetime.combine(dt.date(2026, 7, 3), dt.time(*map(int, texto.split(":"))))


def registro(linha, carimbo="10:40", foto_de_dia=False):
    return Registro(linha=linha, logradouro=f"Rua {linha}", bairro="Centro", numero=str(linha),
                    link_antes=link(f"a{linha}"), link_depois=link(f"d{linha}"), carimbo=hora(carimbo), foto_de_dia=foto_de_dia)


def montar(registros, pedidos=None):
    def baixar(ids):
        if pedidos is not None:
            pedidos.extend(ids)
        return {i: foto_jpeg() for i in ids}

    return principal.montar_relatorio(CFG, registros, baixar, MODELO)


def test_faixa_aceita_das_5_45_as_18_15():
    assert [principal.dentro_do_horario(hora(h)) for h in ("05:45", "18:15", "12:00", "18:15:59")] == [True] * 4
    assert [principal.dentro_do_horario(hora(h)) for h in ("05:44:59", "18:16", "23:00", "00:00")] == [False] * 4


def test_lancamento_registrado_a_noite_fica_fora_e_nao_ocupa_vaga():
    registros = [registro(n) for n in range(2, 16)]  # 14 lançamentos, linhas 2 a 15; 12 vagas
    registros[2] = registro(4, carimbo="19:42")  # linha 4: registrada à noite
    pedidos = []
    resultado = montar(registros, pedidos)
    assert [r.linha for r in resultado.usados] == [2, 3] + list(range(5, 15))
    assert [r.linha for r in resultado.fora_do_horario] == [4]
    assert [r.linha for r in resultado.sobra] == [15]
    assert "Linha 4 (Rua 4, 4) ficou fora do relatório: registrado às 19:42 de 03/07/2026, fora das 5:45 às 18:15." in resultado.ocorrencias
    assert len(pedidos) == 24 and "a4" not in pedidos and "d15" not in pedidos  # só as fotos que entram são baixadas


def test_registrado_a_noite_depois_do_corte_tambem_sai():
    registros = [registro(n) for n in range(2, 17)]  # linhas 2 a 16
    registros[13] = registro(15, carimbo="04:10")  # linha 15, depois da última que coube
    resultado = montar(registros)
    assert [r.linha for r in resultado.sobra] == [14, 16]
    assert [r.linha for r in resultado.fora_do_horario] == [15]  # vai direto para "Lançamentos Antigos"
    assert "2 registro(s) não couberam no período (linhas 14 e 16). Eles devem entrar no próximo relatório." in resultado.ocorrencias


def test_caixa_foto_de_dia_abre_excecao():
    resultado = montar([registro(2, carimbo="18:40"), registro(3, carimbo="18:40", foto_de_dia=True)])
    assert [r.linha for r in resultado.fora_do_horario] == [2]
    assert [r.linha for r in resultado.usados] == [3]


def test_sem_carimbo_entra_sem_aviso():
    resultado = montar([registro(2, carimbo=None), registro(3)])
    assert [r.linha for r in resultado.usados] == [2, 3]
    assert resultado.fora_do_horario == []
    assert not any("horário" in o or "registrado" in o for o in resultado.ocorrencias)


def test_sem_fotos_tambem_confere_o_carimbo():
    resultado = principal.montar_relatorio(CFG, [registro(2, carimbo="21:00"), registro(3)], None, MODELO)
    assert [r.linha for r in resultado.fora_do_horario] == [2]


def test_relatorio_sai_com_a_carga_horaria():
    import io

    import docx

    doc = docx.Document(io.BytesIO(montar([registro(2)]).docx))
    tabelas = [t for t in doc.tables if "VEÍCULOS E EQUIPAMENTOS" in t.rows[0].cells[0].text]
    horas = [[linha.cells[-1].text for linha in t.rows[2:]] for t in tabelas]
    # sexta 03/07 e segunda 06/07: 2 dias com expediente dividem o mês; sábado e domingo em branco
    assert [coluna[0] for coluna in horas] == ["116,50", "", "", "116,50"]
    assert [coluna[-1] for coluna in horas] == ["20,00", "", "", "20,00"]
