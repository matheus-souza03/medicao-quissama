// Ponta a ponta: o Apps Script (imitado) chama o gerador de verdade (relatorio/servidor.py) rodando aqui.
// Opcional, porque precisa do Python com as dependências do gerador:
//   PYTHON_GERADOR=/caminho/do/python node --test "apps_script/tests/*.test.js"
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { criarAmbiente } = require("./google_falso.js");

const PYTHON = process.env.PYTHON_GERADOR;
const CHAVE = "chave-ponta-a-ponta";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
// Como a exportação do Planilhas: datas e horas no fuso da planilha (Brasília, UTC-3, sem horário de verão).
const horaDeBrasilia = (data) => new Date(data.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 19);

function iniciarGerador(arquivoAba) {
  const processo = spawn(PYTHON, [path.join(__dirname, "gerador_local.py"), arquivoAba], {
    env: Object.assign({}, process.env, { CHAVE_GERADOR: CHAVE }),
    stdio: ["ignore", "pipe", "inherit"],
  });
  return new Promise((resolver, rejeitar) => {
    processo.on("error", rejeitar);
    processo.on("exit", (codigo) => rejeitar(new Error(`o gerador saiu com o código ${codigo}`)));
    processo.stdout.on("data", (dados) => {
      const porta = /PORTA (\d+)/.exec(String(dados));
      if (porta) resolver({ processo, url: `http://127.0.0.1:${porta[1]}` });
    });
  });
}

/** UrlFetchApp de verdade não existe no Node: o curl faz a chamada HTTP, síncrona como no Apps Script. */
function chamarComCurl(url, params) {
  const args = ["-s", "-o", "-", "-w", "\n%{http_code}", "--max-time", "60"];
  if (params && params.method) {
    args.push("-X", "POST", "-H", `Content-Type: ${params.contentType}`, "--data-binary", "@-");
    Object.keys(params.headers || {}).forEach((nome) => args.push("-H", `${nome}: ${params.headers[nome]}`));
  }
  const saida = execFileSync("curl", args.concat([url]), { input: (params && params.payload) || "", maxBuffer: 200 * 1024 * 1024 }).toString();
  const corte = saida.lastIndexOf("\n");
  return { status: Number(saida.slice(corte + 1)), texto: saida.slice(0, corte) };
}

test("ponta a ponta com o gerador de verdade", { skip: PYTHON ? false : "defina PYTHON_GERADOR para rodar" }, async () => {
  const arquivoAba = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "aba-")), "aba.json");
  const gerador = await iniciarGerador(arquivoAba);
  try {
    const ambiente = criarAmbiente();
    ambiente.arquivoPlanilha.id = "1PE3RP91PwUPvBtdQ8vIntoxXm8yTesteFvFPNo6Cak"; // formato de um ID do Drive
    ambiente.propriedades.URL_GERADOR = gerador.url + "/";
    ambiente.propriedades.CHAVE_GERADOR = CHAVE;
    // 15 lançamentos (linhas 2 a 16); de sexta 03/07 a segunda 06/07/2026 cabem 12. Registrados à noite: o 3º
    // às 20:30 (linha 4, antes do corte) e o 15º às 5:30 (linha 16, depois do corte). Os dois ficam fora do
    // relatório e vão direto para "Lançamentos Antigos". O 5º (linha 6), às 19:00, tem a caixa "Foto de dia"
    // marcada: entra.
    const registradoEm = { 3: "20:30", 5: "19:00", 15: "05:30" };
    for (let n = 1; n <= 15; n++) {
      const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
      ambiente.post({
        versao: 2, id, registrado_em: `2026-07-03T${registradoEm[n] || "09:00"}:00-03:00`, logradouro: `Rua ${n}`, bairro: "Centro",
        numero: String(n), data: "2026-07-03", foto_antes: { tipo: "image/jpeg", base64: JPEG }, foto_depois: { tipo: "image/jpeg", base64: JPEG },
      });
    }
    ambiente.global.abrirFechamento(); // cria as caixas
    const aba = ambiente.aba();
    aba.dados[5][aba.dados[0].indexOf("Foto de dia")] = true; // linha 6 = 5º lançamento
    ambiente.gerador = (url, params) => {
      const linhas = aba.dados.map((linha) =>
        linha.map((v) => (Object.prototype.toString.call(v) === "[object Date]" ? { data: horaDeBrasilia(v) } : v))
      );
      fs.writeFileSync(arquivoAba, JSON.stringify(linhas));
      return chamarComCurl(url, params);
    };

    ambiente.global.testarConfiguracao(); // GET / no gerador de verdade
    const resposta = ambiente.global.gerarRelatorio({ data_inicial: "03/07/2026", data_final: "06/07/2026", nome_arquivo: "RFM57" });
    assert.equal(resposta.ok, true, resposta.erro);
    assert.equal(resposta.tela.titulo, "Relatório pronto: RFM57.docx");
    assert.equal(resposta.tela.corte[0], "Entraram no relatório: 12 lançamentos, das linhas 2 a 14.");
    assert.match(resposta.tela.corte[1], /^2 lançamentos ficaram fora do relatório por terem sido registrados à noite, .*\(linhas 4 e 16;/);
    assert.equal(resposta.tela.corte[2], 'Saem desta aba e vão para o fim da planilha "Lançamentos Antigos": linhas 2 a 14 e 16 (14 linhas).');
    const ocorrencias = resposta.tela.ocorrencias;
    assert.ok(ocorrencias.includes("Linha 4 (Rua 3, 3) ficou fora do relatório: registrado às 20:30 de 03/07/2026, fora das 5:45 às 18:15."));
    assert.ok(ocorrencias.includes("Linha 16 (Rua 15, 15) ficou fora do relatório: registrado às 05:30 de 03/07/2026, fora das 5:45 às 18:15."));
    assert.ok(ocorrencias.some((o) => /1 registro\(s\) não couberam no período \(linha 15\)/.test(o)));
    assert.equal(ocorrencias.filter((o) => /hor[aá]rio|fora do relatório/.test(o)).length, 2); // e nenhum aviso de horário

    const relatorios = ambiente.pastaPlanilha.pastas.find((p) => p.nome === "Relatórios");
    const pastaDoRelatorio = relatorios.pastas.find((p) => p.nome === "RFM57");
    const docx = pastaDoRelatorio.arquivos.find((a) => a.nome === "RFM57.docx");
    assert.equal(docx.bytes.subarray(0, 2).toString(), "PK"); // .docx de verdade (zip)
    assert.ok(docx.bytes.length > 50 * 1024);

    assert.equal(ambiente.global.confirmarFechamento().ok, true);
    assert.deepEqual(ambiente.aba().dados.map((l) => l[1]), ["Logradouro", "Rua 14"]);
    const arquivo = ambiente.antigos().getSheetByName("Lançamentos");
    assert.deepEqual(arquivo.dados.map((l) => l[1]), ["Logradouro"].concat(Array.from({ length: 13 }, (_, i) => `Rua ${i + 1}`), ["Rua 15"]));
    const colunaFotos = arquivo.dados[0].indexOf("Fotos (antes e depois)") + 1;
    const pretas = arquivo.dados.slice(1).filter((_, i) => arquivo.fundos[`${i + 2}:${colunaFotos}`] === "#000000").map((l) => l[1]);
    assert.deepEqual(pretas, ["Rua 3", "Rua 15"]); // a Rua 5 ("Foto de dia") entrou no relatório

    // Planilha do relatório, na pasta dele: os 12 que entraram (sem as registradas à noite, com a Rua 5)
    const doRelatorio = pastaDoRelatorio.arquivos.find((a) => a.nome === "RFM57 - lançamentos").planilha.getSheetByName("Lançamentos");
    assert.deepEqual(doRelatorio.dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2"].concat(Array.from({ length: 10 }, (_, i) => `Rua ${i + 4}`)));
    assert.deepEqual(doRelatorio.dados[0], arquivo.dados[0]);

    ambiente.propriedades.CHAVE_GERADOR = "errada";
    const recusada = ambiente.global.gerarRelatorio({ data_inicial: "03/07/2026", data_final: "06/07/2026", nome_arquivo: "RFM58" });
    assert.match(recusada.erro, /código secreto do gerador não confere/);
  } finally {
    gerador.processo.removeAllListeners("exit");
    gerador.processo.kill();
  }
});
