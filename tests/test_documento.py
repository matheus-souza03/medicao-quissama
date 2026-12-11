import copy
import datetime as dt

import docx
import pytest
from docx.oxml.ns import qn

from relatorio.calendario import montar_calendario
from relatorio.carga_horaria import horas_dos_dias
from relatorio.distribuicao import distribuir
from relatorio.documento import Documento, ErroModelo
from relatorio.imagens import ErroFoto
from relatorio.planilha import Registro
from tests.auxiliares import RAIZ_PROJETO, foto_jpeg

MODELO = RAIZ_PROJETO / "modelo" / "modelo_dia.docx"


def gerar(tmp_path, quantidade_registros: int, obter_foto, com_horas=False):
    registros = [
        Registro(linha=n, logradouro=f"Rua {n}", bairro="Centro", numero=str(n), link_antes=f"a{n}", link_depois=f"d{n}")
        for n in range(2, 2 + quantidade_registros)
    ]
    # sexta 03/07/2026 (com registros), sábado e domingo
    dias, _ = distribuir(montar_calendario(dt.date(2026, 7, 3), dt.date(2026, 7, 5)), registros)
    horas = horas_dos_dias([dia.dia for dia in dias]) if com_horas else [None] * len(dias)
    documento = Documento(MODELO)
    for dia, horas_do_dia in zip(dias, horas):
        documento.adicionar_dia(dia, obter_foto, horas_do_dia)
    destino = tmp_path / "saida.docx"
    documento.salvar(destino)
    return docx.Document(str(destino))


def texto_completo(doc) -> str:
    return "".join(no.text or "" for no in doc.element.body.iter(qn("w:t")))


def test_preenche_datas_enderecos_e_fotos(tmp_path):
    fotos = {"ANTES": foto_jpeg(300, 400), "DEPOIS": foto_jpeg(400, 300)}

    def obter_foto(registro, momento):
        return ErroFoto("Link da foto ausente na planilha.") if registro.linha == 7 and momento == "DEPOIS" else fotos[momento]

    doc = gerar(tmp_path, 6, obter_foto)
    texto = texto_completo(doc)

    assert "{{" not in texto
    assert texto.count("DATA: 03/07/2026 (sexta-feira)") == 3  # Equipe 1, Equipe 2 e carga horária
    assert texto.count("04/07/2026 (sábado) SEM EXPEDIENTE") == 3
    assert texto.count("SEM EXPEDIENTE") == 6
    for n in range(2, 8):
        assert f"Rua {n}Centro{n}" in texto  # logradouro <tab> bairro <tab> nº
    assert texto.count("ERRO – FOTO DEPOIS") == 1
    assert "Linha 7 da planilha" in texto

    imagens = list(doc.element.body.iter(qn("wp:inline")))
    assert len(imagens) == 11
    ids = [int(el.get("id")) for el in doc.element.body.iter(qn("wp:docPr"))]
    assert len(ids) == len(set(ids))
    assert len(doc.sections) == 6  # 2 seções por dia: paisagem (equipes) e retrato (carga horária)


def test_fotos_cabem_no_espaco_sem_distorcer(tmp_path):
    proporcoes = {"ANTES": (300, 400), "DEPOIS": (1600, 900)}
    doc = gerar(tmp_path, 1, lambda _r, momento: foto_jpeg(*proporcoes[momento]))
    tamanhos = [(int(e.get("cx")), int(e.get("cy"))) for e in doc.element.body.iter(qn("wp:extent"))]
    assert len(tamanhos) == 2
    for (cx, cy), (largura, altura) in zip(tamanhos, proporcoes.values()):
        assert cx / cy == pytest.approx(largura / altura, rel=0.01)
        assert cx <= 2200 * 635 and cy <= 2956 * 635  # largura da coluna e altura da linha do modelo


def test_modelo_sem_campos(tmp_path):
    vazio = tmp_path / "vazio.docx"
    docx.Document().save(str(vazio))
    with pytest.raises(ErroModelo, match="DATA"):
        Documento(vazio)


def horas_das_tabelas(doc):
    """Coluna de horas das tabelas de carga horária, uma lista por tabela, na ordem do documento."""
    tabelas = [t for t in doc.tables if "CARGA HORÁRIA" in t.rows[0].cells[0].text]
    return [[linha.cells[-1].text for linha in t.rows[2:]] for t in tabelas]


def test_preenche_a_carga_horaria_so_nos_dias_com_expediente(tmp_path):
    doc = gerar(tmp_path, 6, lambda _r, _m: foto_jpeg(), com_horas=True)
    assert "{{" not in texto_completo(doc)
    sexta, sabado, domingo = [horas_das_tabelas(doc)[i : i + 2] for i in (0, 2, 4)]
    # Um só dia útil no período: ele leva o total do mês inteiro.
    assert sexta == [["8", "4", "2", "8", "8"], ["233,00", "57,00", "128,00", "32,00", "233,00", "57,00", "128,00", "32,00", "120,00", "40,00"]]
    assert sabado == domingo == [[""] * 5, [""] * 10]
    # O número sai como no relatório feito à mão (RF 57): veículos em Arial 8 pt, cor 222A35, sem a fonte
    # do tema (que o Word usaria no lugar da Arial); mão de obra em 10 pt, com a fonte padrão.
    veiculos = [t for t in doc.tables if "VEÍCULOS E EQUIPAMENTOS" in t.rows[0].cells[0].text][0]
    for linha in veiculos.rows[2:]:
        run = linha.cells[-1].paragraphs[0].runs[0]
        assert (run.font.name, run.font.size.pt, str(run.font.color.rgb)) == ("Arial", 8, "222A35")
        assert run._r.rPr.rFonts.get(qn("w:asciiTheme")) is None
    mao_de_obra = [t for t in doc.tables if "MÃO DE OBRA" in t.rows[0].cells[0].text.upper()][0]
    for linha in mao_de_obra.rows[2:]:
        assert linha.cells[-1].paragraphs[0].runs[0].font.size.pt == 10


def test_sem_as_horas_as_celulas_ficam_em_branco(tmp_path):
    doc = gerar(tmp_path, 1, lambda _r, _m: foto_jpeg())
    assert "{{" not in texto_completo(doc)
    assert all(set(coluna) == {""} for coluna in horas_das_tabelas(doc))


def test_modelo_sem_os_campos_de_horas(tmp_path):
    antigo = docx.Document(str(MODELO))
    for paragrafo in antigo.element.body.iter(qn("w:p")):
        for no in paragrafo.iter(qn("w:t")):
            if "{{HORAS_EQUIPAMENTO_10}}" in (no.text or ""):
                no.text = ""
    caminho = tmp_path / "antigo.docx"
    antigo.save(str(caminho))
    with pytest.raises(ErroModelo, match=r"\{\{HORAS_EQUIPAMENTO_10\}\}"):
        Documento(caminho)


def test_modelo_com_linha_de_horas_copiada(tmp_path):
    modelo = docx.Document(str(MODELO))
    veiculos = [t for t in modelo.tables if "VEÍCULOS E EQUIPAMENTOS" in t.rows[0].cells[0].text][0]
    ultima = veiculos.rows[-1]._tr
    ultima.addnext(copy.deepcopy(ultima))  # como copiar e colar a linha no Word
    caminho = tmp_path / "linha_copiada.docx"
    modelo.save(str(caminho))
    with pytest.raises(ErroModelo, match=r"repetidos: \{\{HORAS_EQUIPAMENTO_10\}\}"):
        Documento(caminho)
