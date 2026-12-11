"""Gerador de verdade (relatorio/servidor.py) para o teste de ponta a ponta do Apps Script.

A planilha "exportada" vem de um arquivo JSON que o teste grava com a aba falsa; as fotos são falsas.
Uso: CHAVE_GERADOR=... python gerador_local.py <arquivo da aba.json>   (mostra "PORTA <n>")
"""

import datetime as dt
import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import openpyxl
from PIL import Image
from werkzeug.serving import make_server

from relatorio import servidor

ARQUIVO_ABA = Path(sys.argv[1])


def exportar(_planilha_id):
    livro = openpyxl.Workbook()
    livro.active.title = "Configurações"
    aba = livro.create_sheet("Lançamentos")
    for linha in json.loads(ARQUIVO_ABA.read_text(encoding="utf-8")):
        aba.append([dt.datetime.fromisoformat(v["data"]) if isinstance(v, dict) else v for v in linha])
    saida = io.BytesIO()
    livro.save(saida)
    return saida.getvalue()


def baixar(ids):
    fotos = {}
    for numero, id_arquivo in enumerate(ids):
        saida = io.BytesIO()
        Image.new("RGB", (1600, 1200), (numero * 7 % 256, 90, 160)).save(saida, "JPEG", quality=80)
        fotos[id_arquivo] = saida.getvalue()
    return fotos


app = servidor.criar_app(exportar=exportar, baixar=lambda ids: {i: servidor.google_drive.processar_imagem(f) for i, f in baixar(ids).items()})
servidor_http = make_server("127.0.0.1", 0, app)
print(f"PORTA {servidor_http.server_port}", flush=True)
servidor_http.serve_forever()
