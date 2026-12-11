// Fluxo do doPost e do "Fechar mês" com os serviços do Google imitados (tests/google_falso.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { criarAmbiente } = require("./google_falso.js");
const { CABECALHO } = require("../Logica.gs");

const JPEG_ANTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
const JPEG_DEPOIS = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6]).toString("base64");

function uuid(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function envio(n, mudancas) {
  return Object.assign(
    {
      versao: 2,
      id: uuid(n),
      registrado_em: "2026-10-30T14:05:00-03:00",
      logradouro: `Rua ${n}`,
      bairro: "Centro",
      numero: "0" + n,
      data: "2026-10-30",
      foto_antes: { tipo: "image/jpeg", base64: JPEG_ANTES },
      foto_depois: { tipo: "image/jpeg", base64: JPEG_DEPOIS },
    },
    mudancas
  );
}

/** Valor da célula pelo título da coluna (linha 1 = cabeçalho). */
function celula(aba, linha, titulo) {
  const coluna = aba.dados[0].indexOf(titulo);
  assert.ok(coluna >= 0, `coluna "${titulo}" no cabeçalho`);
  return aba.dados[linha - 1][coluna];
}

function formato(aba, linha, titulo) {
  return aba.formatos[`${linha}:${aba.dados[0].indexOf(titulo) + 1}`];
}

const ehData = (valor) => Object.prototype.toString.call(valor) === "[object Date]";

test("doGet responde o teste de vida", () => {
  const ambiente = criarAmbiente();
  const saida = ambiente.global.doGet({});
  assert.deepEqual(JSON.parse(saida.texto), { ok: true, servico: "lancamentos" });
});

test("primeiro envio cria a aba, grava as fotos e a linha", () => {
  const ambiente = criarAmbiente();
  const resposta = ambiente.post(envio(1));
  assert.deepEqual(resposta, { ok: true, id: uuid(1), linha: 2, duplicado: false });

  const aba = ambiente.aba();
  assert.deepEqual(aba.dados[0], CABECALHO);
  assert.deepEqual(aba.dados[0].slice(0, 7), [
    "Carimbo de data/hora", "Logradouro", "Bairro", "Nº", "Data", "Fotos (antes e depois)", "Lâmpada",
  ]);
  assert.deepEqual(aba.dados[0].slice(-4), ["ID", "Recebido em", "Reaproveitado", "Foto de dia"]);
  assert.equal(aba.congeladas, 1);

  const subpasta = ambiente.pastaFotos.pastas[0];
  assert.equal(subpasta.nome, "2026-10");
  const [antes, depois] = subpasta.arquivos;
  assert.equal(antes.nome, `2026-10-30_${uuid(1)}_antes.jpg`);
  assert.equal(depois.nome, `2026-10-30_${uuid(1)}_depois.jpg`);
  assert.deepEqual([...antes.bytes], [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  assert.equal(celula(aba, 2, "Carimbo de data/hora").getTime(), new Date("2026-10-30T17:05:00Z").getTime());
  assert.equal(celula(aba, 2, "Logradouro"), "Rua 1");
  assert.equal(celula(aba, 2, "Bairro"), "Centro");
  assert.equal(celula(aba, 2, "Nº"), "01"); // continua texto, com o zero
  const data = celula(aba, 2, "Data");
  assert.deepEqual([data.getFullYear(), data.getMonth() + 1, data.getDate()], [2026, 10, 30]);
  assert.equal(
    celula(aba, 2, "Fotos (antes e depois)"),
    `https://drive.google.com/open?id=${antes.id}, https://drive.google.com/open?id=${depois.id}`
  );
  assert.equal(celula(aba, 2, "ID"), uuid(1));
  assert.ok(ehData(celula(aba, 2, "Recebido em")));
  assert.equal(celula(aba, 2, "Lâmpada"), ""); // material não usado fica em branco
  assert.equal(celula(aba, 2, "Foto de dia"), ""); // caixa do escritório, desmarcada
  assert.equal(formato(aba, 2, "Nº"), "@");
  assert.equal(formato(aba, 2, "Carimbo de data/hora"), "dd/MM/yyyy HH:mm:ss");
  assert.equal(formato(aba, 2, "Data"), "dd/MM/yyyy");
});

test("material usado: texto como veio e quantidades como número", () => {
  const ambiente = criarAmbiente();
  ambiente.post(
    envio(1, { lampada: "LVS 150", lampada_qtd: "2", cabo: "COBRE 1,5MM2", cabo_metros: "1,5", porca_arruela_qtd: "06", braco: "2500MM" })
  );
  const aba = ambiente.aba();
  assert.equal(celula(aba, 2, "Lâmpada"), "LVS 150");
  assert.equal(celula(aba, 2, "Lâmpada (QTD)"), 2);
  assert.equal(celula(aba, 2, "Cabo"), "COBRE 1,5MM2");
  assert.equal(celula(aba, 2, "Cabo (metros)"), 1.5);
  assert.equal(celula(aba, 2, "Porca/Arruela (QTD)"), 6);
  assert.equal(celula(aba, 2, "Braço"), "2500MM");
  assert.equal(celula(aba, 2, "Reator (QTD)"), "");
  assert.equal(formato(aba, 2, "Lâmpada (QTD)"), undefined); // formato automático: dá para somar
  assert.equal(formato(aba, 2, "Lâmpada"), "@");
});

test("aba com 26 colunas e sem linhas sobrando: cresce para caber", () => {
  const ambiente = criarAmbiente();
  ambiente.post(envio(1));
  const aba = ambiente.aba();
  assert.ok(CABECALHO.length > 26);
  assert.equal(aba.getMaxColumns(), CABECALHO.length);
  aba.maxLinhas = aba.getLastRow(); // como depois de vários "Fechar mês", que apagam linhas
  const resposta = ambiente.post(envio(2));
  assert.equal(resposta.ok, true);
  assert.equal(resposta.linha, 3);
  assert.equal(aba.getMaxRows(), 3);
});

test("app de outra versão: o app tenta de novo sozinho, nada é gravado", () => {
  const ambiente = criarAmbiente();
  const resposta = ambiente.post(envio(1, { versao: 1 }));
  assert.equal(resposta.ok, false);
  assert.equal(resposta.temporario, true);
  assert.match(resposta.erro, /versões diferentes \(app: 1, planilha: 2\)/);
  assert.equal(ambiente.aba(), null);
});

test("quantidade que não é número: erro nos dados", () => {
  const ambiente = criarAmbiente();
  const resposta = ambiente.post(envio(1, { cabo_metros: "6 metros" }));
  assert.deepEqual(resposta, { ok: false, erro: 'Os metros de cabo precisa ser um número (veio "6 metros").', temporario: false });
});

test("ID repetido não grava de novo e devolve a linha existente", () => {
  const ambiente = criarAmbiente();
  ambiente.post(envio(1));
  ambiente.post(envio(2));
  const resposta = ambiente.post(envio(1, { logradouro: "Outra" }));
  assert.deepEqual(resposta, { ok: true, id: uuid(1), linha: 2, duplicado: true });
  assert.equal(ambiente.aba().getLastRow(), 3);
  assert.equal(ambiente.pastaFotos.pastas[0].arquivos.length, 4);
});

test("envio interrompido depois das fotos reaproveita os arquivos", () => {
  const ambiente = criarAmbiente();
  ambiente.post(envio(1));
  const aba = ambiente.aba();
  aba.dados.pop(); // a linha não chegou a ser gravada
  const resposta = ambiente.post(envio(1));
  assert.equal(resposta.ok, true);
  assert.equal(resposta.duplicado, false);
  const arquivos = ambiente.pastaFotos.pastas[0].arquivos;
  assert.equal(arquivos.length, 2);
  assert.match(celula(aba, 2, "Fotos (antes e depois)"), new RegExp(`id=${arquivos[0].id}, .*id=${arquivos[1].id}$`));
});

test("ordem de chegada vira a ordem das linhas", () => {
  const ambiente = criarAmbiente();
  [3, 1, 2].forEach((n) => ambiente.post(envio(n)));
  assert.deepEqual(ambiente.aba().dados.slice(1).map((l) => l[1]), ["Rua 3", "Rua 1", "Rua 2"]);
});

test("aba com lançamentos, colunas fora de ordem e coluna extra: a ordem é respeitada", () => {
  const ambiente = criarAmbiente();
  const aba = ambiente.global.SpreadsheetApp.getActiveSpreadsheet().insertSheet("Lançamentos");
  const cabecalho = ["ID", "Obs", "Logradouro", "Bairro", "Nº", "Fotos (antes e depois)", "Carimbo de data/hora", "Recebido em"];
  aba.dados.push(cabecalho.slice(), ["antigo", "nota do escritório", "Rua 0", "Centro", "00", "", "", ""]);
  ambiente.post(envio(1));
  assert.deepEqual(aba.dados[0].slice(0, cabecalho.length), cabecalho);
  assert.equal(aba.dados[2][0], uuid(1));
  assert.equal(aba.dados[2][1], "");
  assert.equal(aba.dados[2][4], "01");
  assert.equal(celula(aba, 3, "Data").getDate(), 30); // coluna nova, criada no fim
});

test("aba ainda sem lançamentos: cabeçalho refeito na ordem certa, colunas extras no fim", () => {
  const ambiente = criarAmbiente();
  const aba = ambiente.global.SpreadsheetApp.getActiveSpreadsheet().insertSheet("Lançamentos");
  // Como a planilha oficial ficou depois do primeiro teste de configuração, com uma coluna a mais.
  aba.dados.push(["Carimbo de data/hora", "Logradouro", "Bairro", "Nº", "Fotos (antes e depois)", "Obs", "ID", "Recebido em"]);
  ambiente.global.testarConfiguracao();
  assert.deepEqual(aba.dados[0].filter(Boolean), CABECALHO.concat(["Obs"]));
  assert.equal(aba.congeladas, 1);
  ambiente.post(envio(1));
  assert.equal(celula(aba, 2, "Nº"), "01");
  assert.equal(celula(aba, 2, "Obs"), "");
});

test("erro de dados: temporario false, nada gravado", () => {
  const ambiente = criarAmbiente();
  const resposta = ambiente.post(envio(1, { bairro: "", foto_depois: null }));
  assert.deepEqual(resposta, { ok: false, erro: "Falta o bairro. Falta a foto do depois.", temporario: false });
  assert.equal(ambiente.aba(), null);
});

test("corpo que não é JSON: temporario true", () => {
  const ambiente = criarAmbiente();
  const resposta = ambiente.post('{"versao": 1, "id": "abc');
  assert.equal(resposta.ok, false);
  assert.equal(resposta.temporario, true);
  const semCorpo = JSON.parse(ambiente.global.doPost({}).texto);
  assert.equal(semCorpo.temporario, true);
});

test("pasta das fotos sem configurar ou inacessível: temporario true, com a mensagem", () => {
  for (const [valor, trecho] of [["", /falta configurar a pasta das fotos/], ["1XyzNaoExisteNenhumaPasta00", /não foi encontrada/]]) {
    const ambiente = criarAmbiente({ PASTA_FOTOS_ID: valor });
    const resposta = ambiente.post(envio(1));
    assert.equal(resposta.ok, false);
    assert.equal(resposta.temporario, true);
    assert.match(resposta.erro, /^Não foi possível gravar agora: /);
    assert.match(resposta.erro, trecho);
    assert.match(resposta.erro, /O app vai tentar de novo sozinho\.$/);
    assert.equal(ambiente.aba().getLastRow(), 1); // só o cabeçalho
  }
});

test("link inteiro da pasta nas propriedades também funciona", () => {
  const ambiente = criarAmbiente();
  ambiente.propriedades.PASTA_FOTOS_ID = `https://drive.google.com/drive/folders/${ambiente.pastaFotos.id}?usp=sharing`;
  assert.equal(ambiente.post(envio(1)).ok, true);
});

test("planilha ocupada: temporario true", () => {
  const ambiente = criarAmbiente();
  ambiente.travaLivre = false;
  const resposta = ambiente.post(envio(1));
  assert.equal(resposta.temporario, true);
  assert.match(resposta.erro, /ocupada/);
});

test("aba com lançamentos: colunas que faltam são criadas no fim; títulos do Forms são aceitos", () => {
  const ambiente = criarAmbiente();
  const aba = ambiente.global.SpreadsheetApp.getActiveSpreadsheet().insertSheet("Lançamentos");
  aba.dados.push(["Logradouro:", "Bairro:"], ["Rua 0", "Centro"]);
  assert.equal(ambiente.post(envio(1)).ok, true);
  assert.deepEqual(aba.dados[0].slice(0, 5), ["Logradouro:", "Bairro:", "Carimbo de data/hora", "Nº", "Data"]);
  assert.equal(aba.dados[0].length, CABECALHO.length);
  assert.deepEqual(aba.dados[2].slice(0, 2), ["Rua 1", "Centro"]);
  assert.equal(celula(aba, 3, "Nº"), "01");
});

test("campo novo: uma linha na lista cria a coluna e grava o valor", () => {
  const extra = '{ chave: "material", coluna: "Material utilizado", nome: "o material" }';
  const ambiente = criarAmbiente({ campoExtra: extra });
  ambiente.post(envio(1)); // planilha nova já nasce com a coluna, antes do ID
  const aba = ambiente.aba();
  assert.deepEqual(aba.dados[0].slice(-5), ["Material utilizado", "ID", "Recebido em", "Reaproveitado", "Foto de dia"]);
  assert.equal(celula(aba, 2, "Material utilizado"), ""); // opcional: pode vir vazio

  ambiente.post(envio(2, { material: "  Lâmpada  LED " }));
  assert.equal(celula(aba, 3, "Material utilizado"), "Lâmpada LED");

  // Planilha com lançamentos, sem a coluna: ela é criada no fim do cabeçalho.
  const antiga = criarAmbiente({ campoExtra: extra });
  antiga.post(envio(3));
  const abaAntiga = antiga.aba();
  const coluna = abaAntiga.dados[0].indexOf("Material utilizado");
  abaAntiga.dados.forEach((linha) => linha.splice(coluna, 1));
  antiga.post(envio(4, { material: "Reator" }));
  assert.equal(abaAntiga.dados[0][abaAntiga.dados[0].length - 1], "Material utilizado");
  assert.equal(celula(abaAntiga, 3, "Material utilizado"), "Reator");
});

// ---------- Fechar mês ----------

function ambienteCom(linhas) {
  const ambiente = criarAmbiente();
  for (let n = 1; n <= linhas; n++) ambiente.post(envio(n));
  return ambiente;
}

/** Aba "Lançamentos" da planilha "Lançamentos Antigos". */
const abaAntigos = (ambiente) => ambiente.antigos().getSheetByName("Lançamentos");

// ---------- Fechar mês com o gerador (janela) ----------

const L = require("../Logica.gs");
const vm = require("node:vm");

const JANELA_RFM57 = { data_inicial: "27/09/2026", data_final: "26/10/2026", nome_arquivo: "RFM57" };
const DOCX_BASE64 = Buffer.from("PK conteúdo do docx").toString("base64");

/**
 * Gerador falso que segue o contrato do servidor: usa as linhas 2 até ate_linha, cabem `capacidade`
 * lançamentos no período e o resto sobra. `durante` roda no meio da geração.
 */
function geradorQueCabe(ambiente, capacidade, opcoes) {
  opcoes = opcoes || {};
  const noturnas = opcoes.noturnas || []; // linhas registradas à noite: não ocupam vaga
  ambiente.gerador = (url, params) => {
    if (!params || !params.method) return { status: 200, texto: JSON.stringify({ ok: true, servico: "relatorio" }) };
    const pedido = JSON.parse(params.payload);
    if (opcoes.durante) opcoes.durante();
    const linhas = [];
    for (let linha = 2; linha <= pedido.ate_linha; linha++) {
      if ((ambiente.aba().dados[linha - 1] || []).some(Boolean) && noturnas.indexOf(linha) < 0) linhas.push(linha);
    }
    const usadas = linhas.slice(0, capacidade);
    const sobra = linhas.slice(capacidade);
    const ocorrencias = (opcoes.ocorrencias || []).concat(
      sobra.length ? [`${sobra.length} registro(s) não couberam no período (${L.descreverLinhas(sobra)}).`] : []
    );
    return {
      status: 200,
      texto: JSON.stringify({
        ok: true,
        nome_arquivo: pedido.nome_arquivo,
        docx_base64: DOCX_BASE64,
        registros_usados: usadas.length,
        primeira_linha: usadas[0] || null,
        ultima_linha_usada: sobra.length ? sobra[0] - 1 : pedido.ate_linha,
        sobra: sobra.length ? { de: sobra[0], ate: sobra.at(-1), quantidade: sobra.length } : null,
        ...(opcoes.noturnas ? { fora_do_horario: noturnas.filter((linha) => linha <= pedido.ate_linha) } : {}), // o de antes não manda
        ocorrencias,
        periodo: "27/09/2026 a 26/10/2026 (30 dias, 20 com expediente = 120 atividades)",
      }),
    };
  };
}

const pasta = (ambiente, nome) => ambiente.pastaPlanilha.pastas.find((p) => p.nome === nome);
/** Pasta de um relatório dentro de "Relatórios" (fora da lixeira). */
const pastaDoRelatorio = (ambiente, nome) => pasta(ambiente, "Relatórios").pastas.find((p) => p.nome === nome && !p.lixeira);
/** Aba "Lançamentos" da planilha "<nome> - lançamentos", na pasta do relatório. */
const abaDoRelatorio = (ambiente, nome, base) =>
  pastaDoRelatorio(ambiente, nome).arquivos.find((a) => a.nome === `${base || nome} - lançamentos`).planilha.getSheetByName("Lançamentos");
const logradouros = (ambiente) => ambiente.aba().dados.map((l) => l[1]);
const pendente = (ambiente) => JSON.parse(ambiente.propriedadesDocumento.FECHAMENTO_PENDENTE || "null");
// Objetos criados dentro do script (outro contexto do Node): compara pelo conteúdo.
const simples = (valor) => JSON.parse(JSON.stringify(valor));

test("menu Relatório: Fechar mês e Marcar linhas selecionadas como reaproveitadas", () => {
  const ambiente = criarAmbiente();
  ambiente.global.onOpen();
  assert.deepEqual(ambiente.menus[0].itens, [
    ["Fechar mês", "abrirFechamento"],
    ["Marcar linhas selecionadas como reaproveitadas", "marcarLinhasReaproveitadas"],
  ]);
  assert.equal(ambiente.global.fecharMes, undefined); // o fechamento manual não existe mais
});

test("janela: cria a aba Configurações e abre sem sugestões na primeira vez", () => {
  const ambiente = ambienteCom(2);
  ambiente.global.abrirFechamento();
  const config = ambiente.planilha.getSheetByName("Configurações");
  assert.deepEqual(config.dados[0], L.COLUNAS_CONFIGURACOES.map((c) => c.titulo));
  assert.equal(config.congeladas, 1);
  assert.equal(config.formatos["5:1"], "@"); // "12/06" não vira data
  assert.match(config.notas["1:1"], /DD\/MM\. Exemplo: 12\/06/);
  assert.equal(config.larguras[1], 300);

  const janela = ambiente.telas.at(-1);
  assert.equal(janela.titulo, "Fechar mês");
  const dados = JSON.parse(janela.modelo.dados);
  assert.deepEqual(dados.sugestao, { data_inicial: "", data_final: "", nome_arquivo: "" });
  assert.deepEqual(dados.configuracoes, { feriados_municipais: [], outros_dias: [], dias_com_expediente: [] });
  assert.equal(dados.faltaConfigurar, "");
  // O HTML final não tem marcador sobrando e o código da página é JavaScript válido.
  assert.doesNotMatch(janela.texto, /<\?/);
  const script = /<script>([\s\S]*)<\/script>/.exec(janela.texto)[1];
  assert.doesNotThrow(() => new vm.Script(script));
});

test("gerar e confirmar: salva o relatório, passa as linhas usadas para Lançamentos Antigos e sugere o próximo mês", () => {
  const ambiente = ambienteCom(5); // linhas 2 a 6
  const config = ambiente.global.obterAbaConfiguracoes(ambiente.planilha);
  config.dados.push(["12/06", "", ""], [new Date(Date.UTC(2026, 5, 13, 15)), "20/10/2026", ""]); // a 2ª o Planilhas converteu em data
  geradorQueCabe(ambiente, 3, { ocorrencias: ["03/07/2026 – Equipe 1, Ponto 2, foto ANTES (linha 3): Foto não encontrada."] });

  const resposta = ambiente.global.gerarRelatorio(JANELA_RFM57);
  assert.equal(resposta.ok, true, resposta.erro);

  // Pedido ao gerador
  const { url, params } = ambiente.pedidosGerador.at(-1);
  assert.equal(url, "https://gerador.exemplo/gerar");
  assert.equal(params.method, "post");
  assert.equal(params.headers["X-Chave"], "chave-de-teste");
  assert.equal(params.muteHttpExceptions, true);
  assert.deepEqual(JSON.parse(params.payload), {
    planilha_id: ambiente.arquivoPlanilha.id,
    ate_linha: 6,
    data_inicial: "27/09/2026",
    data_final: "26/10/2026",
    nome_arquivo: "RFM57",
    feriados_municipais: ["12/06", "13/06"],
    outros_dias: ["20/10/2026"],
    dias_com_expediente: [],
  });

  // Relatório e ocorrências numa pasta própria, com o nome digitado, dentro de "Relatórios" (ao lado da planilha)
  const relatorios = pasta(ambiente, "Relatórios");
  assert.deepEqual(relatorios.arquivos, []);
  assert.deepEqual(relatorios.pastas.map((p) => p.nome), ["RFM57"]);
  const [docx, txt] = pastaDoRelatorio(ambiente, "RFM57").arquivos;
  assert.equal(docx.nome, "RFM57.docx");
  assert.equal(docx.bytes.toString(), "PK conteúdo do docx");
  assert.equal(txt.nome, "RFM57 - ocorrencias.txt");
  assert.match(txt.bytes, /^﻿Relatório: RFM57\.docx\nPlanilha: Lançamentos \(teste\)\nGerado em: \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}\n/);
  assert.match(txt.bytes, /- 2 registro\(s\) não couberam no período \(linhas 5 a 6\)\./);

  // O que a janela mostra; nada apagado ainda
  assert.equal(resposta.tela.titulo, "Relatório pronto: RFM57.docx");
  assert.equal(resposta.tela.pasta, "Relatórios/RFM57");
  assert.equal(resposta.baixar, `https://drive.google.com/uc?export=download&id=${docx.id}`);
  assert.equal(resposta.tela.ocorrencias.length, 2);
  assert.ok(resposta.tela.corte.includes('Saem desta aba e vão para o fim da planilha "Lançamentos Antigos": linhas 2 a 4 (3 linhas).'));
  assert.ok(resposta.tela.corte.some((t) => /Ficam só nesta aba, para o próximo relatório: linhas 5 a 6/.test(t)));
  assert.equal(resposta.tela.podeFechar, true);
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 1", "Rua 2", "Rua 3", "Rua 4", "Rua 5"]);
  assert.equal(pendente(ambiente).ultima_linha_usada, 4);

  // Fechar o mês
  const fechado = ambiente.global.confirmarFechamento();
  assert.equal(fechado.ok, true, fechado.erro);
  assert.deepEqual(abaAntigos(ambiente).dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3"]);
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 4", "Rua 5"]);
  const planilhaDoRelatorio = pastaDoRelatorio(ambiente, "RFM57").arquivos.find((a) => a.nome === "RFM57 - lançamentos");
  assert.deepEqual(simples(fechado.conclusao), {
    planilha: "Lançamentos Antigos",
    url: ambiente.antigos().getUrl(),
    de: 2,
    ate: 4,
    texto: '3 linha(s) foram para a planilha "Lançamentos Antigos". 2 linha(s) ficaram na aba para o próximo relatório.',
    relatorio: {
      planilha: "RFM57 - lançamentos",
      url: planilhaDoRelatorio.getUrl(),
      pasta: "Relatórios/RFM57",
      linhas: 3,
      texto: 'A planilha "RFM57 - lançamentos", na pasta "Relatórios/RFM57", tem os 3 lançamentos do relatório.',
    },
  });
  // A planilha do relatório: as mesmas linhas, colunas e formatos de Lançamentos Antigos, só deste relatório
  assert.deepEqual(pastaDoRelatorio(ambiente, "RFM57").arquivos.map((a) => a.nome), ["RFM57.docx", "RFM57 - ocorrencias.txt", "RFM57 - lançamentos"]);
  assert.equal(ambiente.raiz.arquivos.length, 0); // saiu da raiz do Drive
  assert.equal(planilhaDoRelatorio.planilha.getSpreadsheetTimeZone(), "America/Sao_Paulo");
  assert.deepEqual(planilhaDoRelatorio.planilha.getSheets().map((a) => a.nome), ["Lançamentos"]);
  const doRelatorio = abaDoRelatorio(ambiente, "RFM57");
  assert.deepEqual(doRelatorio.dados, abaAntigos(ambiente).dados);
  assert.equal(doRelatorio.congeladas, 1);
  assert.equal(celula(doRelatorio, 2, "Nº"), "01"); // continua texto
  assert.equal(formato(doRelatorio, 2, "Nº"), "@");
  assert.ok(ehData(celula(doRelatorio, 2, "Data")));
  assert.equal(pendente(ambiente), null);
  assert.equal(ambiente.global.confirmarFechamento().erro, "Gere o relatório de novo."); // não fecha duas vezes

  // Próxima janela já vem com as sugestões
  ambiente.global.abrirFechamento();
  assert.deepEqual(JSON.parse(ambiente.telas.at(-1).modelo.dados).sugestao, {
    data_inicial: "27/10/2026",
    data_final: "26/11/2026",
    nome_arquivo: "RFM58",
  });
});

test("lançamento que chega durante a geração fica na aba", () => {
  const ambiente = ambienteCom(3); // linhas 2 a 4
  geradorQueCabe(ambiente, 100, { durante: () => ambiente.post(envio(9)) });
  const resposta = ambiente.global.gerarRelatorio(JANELA_RFM57);
  assert.equal(JSON.parse(ambiente.pedidosGerador.at(-1).params.payload).ate_linha, 4);
  assert.ok(resposta.tela.corte.includes("1 lançamento chegou durante a geração e fica na aba."));
  assert.ok(resposta.tela.corte.some((t) => /linhas 2 a 4 \(3 linhas\)\.$/.test(t)));
  assert.equal(ambiente.global.confirmarFechamento().ok, true);
  // A que chegou fica só na principal; as usadas só em Lançamentos Antigos (nada duplicado).
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 9"]);
  assert.deepEqual(abaAntigos(ambiente).dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3"]);
});

test("linha editada, apagada ou inserida entre gerar e confirmar: recusa e não apaga nada", () => {
  const mudancas = [
    (aba) => (aba.dados[2][1] = "Rua 2 corrigida"),
    (aba) => aba.dados.splice(2, 1),
    (aba) => aba.dados.splice(1, 0, aba.dados[3].slice()),
  ];
  for (const mudar of mudancas) {
    const ambiente = ambienteCom(4);
    geradorQueCabe(ambiente, 3);
    assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
    mudar(ambiente.aba());
    const antes = JSON.stringify(ambiente.aba().dados);
    const resposta = ambiente.global.confirmarFechamento();
    assert.deepEqual(simples(resposta), { ok: false, erro: "A planilha mudou desde que o relatório foi gerado. Gere de novo.", gerarDeNovo: true });
    assert.equal(JSON.stringify(ambiente.aba().dados), antes);
    assert.equal(ambiente.antigos(), null);
  }
});

test("mudança só nas linhas que ficam não impede o fechamento", () => {
  const ambiente = ambienteCom(4); // linhas 2 a 5; cabem 3, a 5 sobra
  geradorQueCabe(ambiente, 3);
  ambiente.global.gerarRelatorio(JANELA_RFM57);
  ambiente.aba().dados[4][1] = "Rua 4 corrigida";
  assert.equal(ambiente.global.confirmarFechamento().ok, true);
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 4 corrigida"]);
});

test("Agora não: o relatório fica salvo e nada é apagado; depois de 24 h pede para gerar de novo", () => {
  const ambiente = ambienteCom(3);
  geradorQueCabe(ambiente, 100);
  assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
  // "Agora não" só fecha a janela: nenhuma chamada ao script.
  assert.deepEqual(pastaDoRelatorio(ambiente, "RFM57").arquivos.map((a) => a.nome), ["RFM57.docx"]); // sem ocorrências, sem .txt; a planilha só ao fechar
  assert.equal(ambiente.aba().getLastRow(), 4);
  assert.equal(ambiente.antigos(), null);

  const guardado = pendente(ambiente);
  guardado.gerado_em -= 25 * 60 * 60 * 1000;
  ambiente.propriedadesDocumento.FECHAMENTO_PENDENTE = JSON.stringify(guardado);
  assert.deepEqual(simples(ambiente.global.confirmarFechamento()), { ok: false, erro: "Gere o relatório de novo.", gerarDeNovo: true });
  assert.equal(ambiente.aba().getLastRow(), 4);
});

test("gerar de novo não sobrescreve o relatório e substitui o fechamento pendente", () => {
  const ambiente = ambienteCom(3);
  geradorQueCabe(ambiente, 2);
  ambiente.global.gerarRelatorio(JANELA_RFM57);
  geradorQueCabe(ambiente, 100);
  const segunda = ambiente.global.gerarRelatorio(JANELA_RFM57);
  assert.equal(segunda.tela.titulo, "Relatório pronto: RFM57 (2).docx");
  // Mesmo nome, mesma pasta
  assert.deepEqual(pasta(ambiente, "Relatórios").pastas.map((p) => p.nome), ["RFM57"]);
  assert.deepEqual(pastaDoRelatorio(ambiente, "RFM57").arquivos.map((a) => a.nome), ["RFM57.docx", "RFM57 - ocorrencias.txt", "RFM57 (2).docx"]);
  assert.equal(pendente(ambiente).ultima_linha_usada, 4);
  assert.equal(pendente(ambiente).nome, "RFM57 (2)");
  assert.equal(ambiente.global.confirmarFechamento().conclusao.relatorio.planilha, "RFM57 (2) - lançamentos");
  assert.deepEqual(abaDoRelatorio(ambiente, "RFM57", "RFM57 (2)").dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3"]);
});

test("gerador: código errado, fora do ar e erro com mensagem", () => {
  const casos = [
    [() => ({ status: 403, texto: '{"ok": false, "erro": "Acesso negado."}' }), L.MENSAGEM_CHAVE_ERRADA],
    [() => { throw new Error("Tempo limite excedido"); }, L.MENSAGEM_GERADOR_FORA],
    [() => ({ status: 502, texto: "Bad Gateway" }), L.MENSAGEM_GERADOR_FORA],
    [() => ({ status: 422, texto: '{"ok": false, "erro": "O gerador não tem acesso a esta planilha."}' }), "O gerador não tem acesso a esta planilha."],
  ];
  for (const [responder, mensagem] of casos) {
    const ambiente = ambienteCom(2);
    ambiente.gerador = responder;
    assert.deepEqual(simples(ambiente.global.gerarRelatorio(JANELA_RFM57)), { ok: false, erro: mensagem });
    assert.equal(pasta(ambiente, "Relatórios"), undefined);
    assert.equal(pendente(ambiente), null);
  }
});

test("antes de chamar o gerador: janela, aba Configurações, propriedades e aba vazia", () => {
  const invalida = ambienteCom(2);
  assert.deepEqual(simples(invalida.global.gerarRelatorio(Object.assign({}, JANELA_RFM57, { data_final: "31/02/2026" }))), {
    ok: false,
    erro: "Data inválida. Use o formato DD/MM/AAAA, por exemplo 27/09/2026.",
    campo: "data_final",
  });

  const config = ambienteCom(2);
  config.global.obterAbaConfiguracoes(config.planilha).dados.push(["12/06"], ["", "", "24-12-2026"]);
  assert.match(config.global.gerarRelatorio(JANELA_RFM57).erro, /^Configurações, coluna Dias com expediente, linha 3: use DD\/MM\/AAAA/);
  config.global.abrirFechamento();
  assert.match(JSON.parse(config.telas.at(-1).modelo.dados).erroConfiguracoes, /linha 3/);

  const semGerador = ambienteCom(2);
  semGerador.propriedades.URL_GERADOR = "";
  semGerador.propriedades.CHAVE_GERADOR = "";
  assert.match(semGerador.global.gerarRelatorio(JANELA_RFM57).erro, /falta preencher URL_GERADOR e CHAVE_GERADOR nas Propriedades do script/);
  semGerador.global.abrirFechamento();
  assert.match(JSON.parse(semGerador.telas.at(-1).modelo.dados).faltaConfigurar, /URL_GERADOR/);

  const vazia = criarAmbiente();
  assert.match(vazia.global.gerarRelatorio(JANELA_RFM57).erro, /não tem lançamentos/);

  for (const ambiente of [invalida, config, semGerador, vazia]) assert.equal(ambiente.pedidosGerador.length, 0);
});

test("período sem dias com expediente: relatório salvo, mas nada para tirar da aba", () => {
  const ambiente = ambienteCom(2);
  geradorQueCabe(ambiente, 0);
  const resposta = ambiente.global.gerarRelatorio(JANELA_RFM57);
  assert.equal(resposta.tela.podeFechar, false);
  assert.equal(pendente(ambiente), null);
  assert.equal(ambiente.global.confirmarFechamento().erro, "Gere o relatório de novo.");
  assert.equal(ambiente.aba().getLastRow(), 3);
});

test("testarConfiguracao confere o gerador e cria a aba Configurações", () => {
  const ambiente = criarAmbiente();
  ambiente.global.testarConfiguracao();
  assert.ok(ambiente.planilha.getSheetByName("Configurações"));
  assert.deepEqual(ambiente.pedidosGerador.map((p) => p.url), ["https://gerador.exemplo/"]);

  ambiente.gerador = () => ({ status: 404, texto: "<html>Not Found</html>" });
  assert.throws(() => ambiente.global.testarConfiguracao(), /não é o do gerador \(respondeu 404\)/);
  ambiente.propriedades.CHAVE_GERADOR = "";
  assert.throws(() => ambiente.global.testarConfiguracao(), /falta preencher CHAVE_GERADOR/);
});

// ---------- Lançamentos reaproveitados ----------

const marcar = (ambiente, linha) => {
  const aba = ambiente.aba();
  aba.dados[linha - 1][aba.dados[0].indexOf("Reaproveitado")] = true;
};

test("menu: marca a caixa Reaproveitado das linhas selecionadas", () => {
  const ambiente = ambienteCom(5); // linhas 2 a 6
  ambiente.global.onOpen();
  const aba = ambiente.aba();
  const coluna = aba.dados[0].indexOf("Reaproveitado") + 1;
  assert.equal(aba.validacoes[`2:${coluna}`].tipo, "caixa"); // caixas de marcar ao abrir a planilha
  assert.equal(aba.validacoes[`6:${coluna}`].tipo, "caixa");
  assert.equal(aba.validacoes[`1:${coluna}`], undefined); // o cabeçalho não
  assert.equal(aba.validacoes[`7:${coluna}`], undefined); // nem as linhas vazias

  ambiente.selecionar("Lançamentos", [[1, 4], [6, 9]]); // cabeçalho e linhas vazias são ignorados
  ambiente.global.marcarLinhasReaproveitadas();
  assert.deepEqual(aba.dados.slice(1).map((l) => l[coluna - 1]), [true, true, true, "", true]);
  assert.match(ambiente.telas.at(-1).texto, /^Marcada\(s\) como reaproveitada\(s\): linhas 2 a 4 e 6\./);

  ambiente.selecionar("Configurações", [[2, 3]]);
  ambiente.global.obterAbaConfiguracoes(ambiente.planilha);
  ambiente.global.marcarLinhasReaproveitadas();
  assert.match(ambiente.telas.at(-1).texto, /Selecione as linhas na aba "Lançamentos"/);

  ambiente.selecionar("Lançamentos", [[1, 1]]);
  ambiente.global.marcarLinhasReaproveitadas();
  assert.match(ambiente.telas.at(-1).texto, /a partir da linha 2/);
});

test("reaproveitadas que entram no relatório saem da aba, mas não vão de novo para Lançamentos Antigos", () => {
  const ambiente = ambienteCom(5); // linhas 2 a 6; cabem 4
  marcar(ambiente, 3);
  marcar(ambiente, 4);
  geradorQueCabe(ambiente, 4);
  const resposta = ambiente.global.gerarRelatorio(JANELA_RFM57);
  assert.ok(resposta.tela.corte.includes('2 dessas linhas são reaproveitadas: saem desta aba, mas não vão de novo para "Lançamentos Antigos".'));

  const fechado = simples(ambiente.global.confirmarFechamento());
  assert.equal(fechado.ok, true, fechado.erro);
  assert.deepEqual(abaAntigos(ambiente).dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 4"]);
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 5"]);
  assert.equal(fechado.conclusao.texto,
    '2 linha(s) foram para a planilha "Lançamentos Antigos". 2 linha(s) reaproveitada(s) saíram da aba sem ir de novo para ' +
    '"Lançamentos Antigos". 1 linha(s) ficaram na aba para o próximo relatório.');
  assert.deepEqual([fechado.conclusao.de, fechado.conclusao.ate], [2, 3]);
});

test("marcar a caixa depois de gerar não obriga a gerar de novo", () => {
  const ambiente = ambienteCom(3);
  geradorQueCabe(ambiente, 100);
  ambiente.global.gerarRelatorio(JANELA_RFM57);
  marcar(ambiente, 2);
  const fechado = ambiente.global.confirmarFechamento();
  assert.equal(fechado.ok, true, fechado.erro);
  assert.deepEqual(abaAntigos(ambiente).dados.map((l) => l[1]), ["Logradouro", "Rua 2", "Rua 3"]);
});

// ---------- Planilha Lançamentos Antigos ----------

/** Gera pela janela (cabem `capacidade` lançamentos no período) e clica em "Fechar o mês". */
function fecharPelaJanela(ambiente, capacidade, janela) {
  geradorQueCabe(ambiente, capacidade);
  const gerado = ambiente.global.gerarRelatorio(janela || JANELA_RFM57);
  assert.equal(gerado.ok, true, gerado.erro);
  return { gerado, fechado: simples(ambiente.global.confirmarFechamento()) };
}

test("fechar o mês com sobra: as usadas vão para Lançamentos Antigos, as que sobram ficam só na aba", () => {
  const ambiente = ambienteCom(5); // linhas 2 a 6; cabem 3
  const { gerado, fechado } = fecharPelaJanela(ambiente, 3);

  // Planilha criada na mesma pasta, com uma aba "Lançamentos" e o mesmo cabeçalho
  const antigos = ambiente.antigos();
  assert.ok(antigos, "criou a planilha Lançamentos Antigos ao lado da principal");
  assert.equal(ambiente.raiz.arquivos.length, 0); // saiu da raiz do Drive
  assert.deepEqual(antigos.getSheets().map((a) => a.nome), ["Lançamentos"]);
  assert.equal(antigos.getSpreadsheetTimeZone(), "America/Sao_Paulo");
  const arquivo = abaAntigos(ambiente);
  assert.deepEqual(arquivo.dados[0], CABECALHO.filter((titulo) => titulo !== "Reaproveitado" && titulo !== "Foto de dia")); // as caixas não vão
  assert.equal(arquivo.congeladas, 1);
  assert.deepEqual(arquivo.dados.slice(1).map((l) => l[1]), ["Rua 1", "Rua 2", "Rua 3"]);
  assert.equal(celula(arquivo, 2, "Nº"), "01"); // continua texto
  assert.equal(formato(arquivo, 2, "Nº"), "@");
  assert.ok(ehData(celula(arquivo, 2, "Data")));

  // Cada linha num lugar só
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 4", "Rua 5"]);

  assert.ok(gerado.tela.corte.includes('Saem desta aba e vão para o fim da planilha "Lançamentos Antigos": linhas 2 a 4 (3 linhas).'));
  assert.ok(gerado.tela.corte.some((t) => /Ficam só nesta aba, para o próximo relatório: linhas 5 a 6 \(2 linhas\)/.test(t)));
  assert.deepEqual([fechado.conclusao.url, fechado.conclusao.de, fechado.conclusao.ate], [antigos.getUrl(), 2, 4]);

  // O próximo envio entra logo depois das sobras.
  assert.equal(ambiente.post(envio(9)).linha, 4);
});

test("fechamentos seguintes acrescentam no fim da mesma planilha, sem repetir o cabeçalho", () => {
  const ambiente = ambienteCom(3);
  fecharPelaJanela(ambiente, 1);
  ambiente.post(envio(7));
  const { fechado } = fecharPelaJanela(ambiente, 100, { data_inicial: "27/10/2026", data_final: "26/11/2026", nome_arquivo: "RFM58" });
  const arquivo = abaAntigos(ambiente);
  assert.deepEqual(arquivo.dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3", "Rua 7"]);
  assert.equal(ambiente.pastaPlanilha.arquivos.filter((a) => a.nome === "Lançamentos Antigos").length, 1);
  assert.equal(ambiente.aba().getLastRow(), 1);
  assert.deepEqual([fechado.conclusao.de, fechado.conclusao.ate], [3, 5]); // a 1ª levou só a linha 2
});

test("planilha Lançamentos Antigos que já existe: colunas pelo título, campo novo no fim", () => {
  const ambiente = ambienteCom(2);
  // Criada antes à mão, com outra ordem de colunas e outra aba na frente.
  const antiga = ambiente.global.SpreadsheetApp.create("Lançamentos Antigos");
  ambiente.global.DriveApp.getFileById(antiga.getId()).moveTo(ambiente.pastaPlanilha);
  antiga.getSheets()[0].setName("Resumo").dados.push(["nota"]);
  const aba = antiga.insertSheet("Lançamentos");
  const reordenado = ["ID", "Logradouro", "Bairro", "Nº"];
  aba.dados.push(reordenado.slice(), ["antigo", "Rua 0", "Centro", "00"]);

  fecharPelaJanela(ambiente, 100);
  assert.equal(ambiente.antigos(), antiga);
  assert.deepEqual(aba.dados[0].slice(0, 4), reordenado);
  assert.equal(aba.dados[0].length, CABECALHO.length - 2); // as outras colunas entram no fim (menos as duas caixas)
  assert.deepEqual(aba.dados.map((l) => l[1]), ["Logradouro", "Rua 0", "Rua 1", "Rua 2"]);
  assert.equal(celula(aba, 3, "ID"), "00000000-0000-4000-8000-000000000001");
  assert.equal(celula(aba, 3, "Nº"), "01");
  assert.deepEqual(antiga.getSheetByName("Resumo").dados, [["nota"]]);
});

test("se apagar da aba falhar, as linhas são tiradas de Lançamentos Antigos: nada fica duplicado", () => {
  const ambiente = ambienteCom(3);
  ambiente.aba().falharAoApagar = "Serviço indisponível";
  const { fechado } = fecharPelaJanela(ambiente, 100);
  assert.deepEqual(fechado, { ok: false, erro: "Não foi possível fechar o mês: Serviço indisponível. Nada foi apagado." });
  assert.equal(ambiente.aba().getLastRow(), 4);
  assert.equal(abaAntigos(ambiente).getLastRow(), 1); // só o cabeçalho
});

test("fechar o mês sem sobra esvazia a aba mesmo sem linhas livres abaixo", () => {
  const ambiente = ambienteCom(3);
  ambiente.aba().maxLinhas = 4; // planilha sem nenhuma linha vazia sobrando
  const { fechado } = fecharPelaJanela(ambiente, 100);
  assert.equal(ambiente.aba().getLastRow(), 1);
  assert.match(fechado.conclusao.texto, /A aba ficou vazia/);
});

test("fechar o mês com envio sendo gravado não muda nada", () => {
  const ambiente = ambienteCom(2);
  geradorQueCabe(ambiente, 100);
  ambiente.global.gerarRelatorio(JANELA_RFM57);
  ambiente.travaLivre = false;
  assert.match(ambiente.global.confirmarFechamento().erro, /Nada foi alterado/);
  assert.equal(ambiente.aba().getLastRow(), 3);
  assert.equal(ambiente.antigos(), null);
});

test("linha que já está em Lançamentos Antigos não volta para lá, mesmo sem marcar a caixa", () => {
  const ambiente = ambienteCom(2);
  fecharPelaJanela(ambiente, 100); // Rua 1 e Rua 2 em Lançamentos Antigos
  const antiga = abaAntigos(ambiente);
  const aba = ambiente.aba();
  const coluna = (titulo) => aba.dados[0].indexOf(titulo);

  // O colaborador copia linhas antigas para a aba: uma de Lançamentos Antigos (com ID) e uma "do Forms",
  // sem ID, mas com as mesmas fotos de outra linha antiga. E chega um lançamento novo.
  const copiada = aba.dados[0].map((titulo) => (titulo === "Reaproveitado" ? "" : antiga.dados[1][antiga.dados[0].indexOf(titulo)]));
  const doForms = aba.dados[0].map(() => "");
  doForms[coluna("Logradouro")] = "Rua 2 (do Forms)";
  doForms[coluna("Fotos (antes e depois)")] = antiga.dados[2][antiga.dados[0].indexOf("Fotos (antes e depois)")];
  aba.dados.push(copiada, doForms);
  ambiente.post(envio(3));

  const { gerado } = fecharPelaJanela(ambiente, 100, { data_inicial: "27/10/2026", data_final: "26/11/2026", nome_arquivo: "RFM58" });
  assert.ok(gerado.tela.corte.some((t) => /^2 dessas linhas são reaproveitadas/.test(t)));
  assert.deepEqual(antiga.dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3"]); // sem repetir
  assert.equal(ambiente.aba().getLastRow(), 1);
});

test("todas reaproveitadas: saem da aba e a planilha Lançamentos Antigos nem é criada", () => {
  const ambiente = ambienteCom(2);
  marcar(ambiente, 2);
  marcar(ambiente, 3);
  const { fechado } = fecharPelaJanela(ambiente, 100);
  assert.equal(ambiente.aba().getLastRow(), 1);
  assert.equal(ambiente.antigos(), null);
  assert.deepEqual([fechado.conclusao.url, fechado.conclusao.de], ["", 0]);
  assert.match(fechado.conclusao.texto, /^2 linha\(s\) reaproveitada\(s\) saíram da aba/);
});

// ---------- Lançamentos registrados à noite ----------

const fundoDasFotos = (aba, linha) => aba.fundos[`${linha}:${aba.dados[0].indexOf("Fotos (antes e depois)") + 1}`];
const textoDasFotos = (aba, linha) => aba.coresTexto[`${linha}:${aba.dados[0].indexOf("Fotos (antes e depois)") + 1}`];

test("registrado à noite: vai direto para Lançamentos Antigos, de qualquer linha, com a célula das fotos em preto", () => {
  const ambiente = ambienteCom(6); // linhas 2 a 7 = Rua 1 a Rua 6
  geradorQueCabe(ambiente, 2, { noturnas: [3, 6] }); // usadas 2 e 4; sobram 5 e 7
  const gerado = ambiente.global.gerarRelatorio(JANELA_RFM57);
  assert.equal(gerado.ok, true, gerado.erro);
  assert.match(gerado.tela.corte[1], /^2 lançamentos ficaram fora do relatório por terem sido registrados à noite, .*\(linhas 3 e 6;/);
  assert.ok(gerado.tela.corte.includes('Saem desta aba e vão para o fim da planilha "Lançamentos Antigos": linhas 2 a 4 e 6 (4 linhas).'));
  assert.ok(gerado.tela.corte.some((t) => t.startsWith("Ficam só nesta aba, para o próximo relatório: linhas 5 e 7 (2 linhas).")));
  assert.deepEqual(pendente(ambiente).noturnas, [3, 6]);

  const fechado = simples(ambiente.global.confirmarFechamento());
  assert.equal(fechado.ok, true, fechado.erro);
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 4", "Rua 6"]);
  const arquivo = abaAntigos(ambiente);
  assert.deepEqual(arquivo.dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3", "Rua 5"]);
  assert.deepEqual([2, 3, 4, 5].map((linha) => fundoDasFotos(arquivo, linha)), ["#ffffff", "#000000", "#ffffff", "#000000"]);
  assert.deepEqual([2, 3, 4, 5].map((linha) => textoDasFotos(arquivo, linha)), ["#000000", "#ffffff", "#000000", "#ffffff"]);
  assert.deepEqual([fechado.conclusao.de, fechado.conclusao.ate], [2, 5]);
  assert.equal(
    fechado.conclusao.texto,
    '4 linha(s) foram para a planilha "Lançamentos Antigos" (2 registradas à noite, com a célula das fotos em preto). ' +
      "2 linha(s) ficaram na aba para o próximo relatório."
  );
});

test("planilha do relatório: entram as reaproveitadas, ficam de fora as registradas à noite", () => {
  const ambiente = ambienteCom(6); // linhas 2 a 7 = Rua 1 a Rua 6
  marcar(ambiente, 3); // Rua 2, reaproveitada: está no relatório, mas já estava em Lançamentos Antigos
  geradorQueCabe(ambiente, 3, { noturnas: [4] }); // Rua 3 registrada à noite; usadas 2, 3 e 5; sobram 6 e 7
  assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
  const fechado = simples(ambiente.global.confirmarFechamento());
  assert.equal(fechado.ok, true, fechado.erro);
  assert.deepEqual(abaAntigos(ambiente).dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 3", "Rua 4"]);
  const doRelatorio = abaDoRelatorio(ambiente, "RFM57");
  assert.deepEqual(doRelatorio.dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 4"]);
  assert.deepEqual(doRelatorio.dados[0], abaAntigos(ambiente).dados[0]); // sem as caixas Reaproveitado e Foto de dia
  assert.deepEqual([2, 3, 4].map((linha) => fundoDasFotos(doRelatorio, linha)), [undefined, undefined, undefined]); // nada em preto
  assert.equal(fechado.conclusao.relatorio.linhas, 3);
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 5", "Rua 6"]);
});

test("erro ao criar a planilha do relatório não desfaz o fechamento", () => {
  const ambiente = ambienteCom(3);
  const criar = ambiente.global.SpreadsheetApp.create;
  ambiente.global.SpreadsheetApp.create = (nome) => {
    if (nome.endsWith(" - lançamentos")) throw new Error("Limite de arquivos do Drive");
    return criar(nome);
  };
  const { fechado } = fecharPelaJanela(ambiente, 100);
  assert.equal(fechado.ok, true, fechado.erro);
  assert.deepEqual(abaAntigos(ambiente).dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3"]);
  assert.equal(ambiente.aba().getLastRow(), 1);
  assert.equal(pendente(ambiente), null);
  assert.deepEqual(fechado.conclusao.relatorio, {
    planilha: "RFM57 - lançamentos",
    erro: "Limite de arquivos do Drive.",
    texto:
      'Não foi possível criar a planilha "RFM57 - lançamentos" na pasta do relatório: Limite de arquivos do Drive. ' +
      'O mês foi fechado e os lançamentos estão em "Lançamentos Antigos".',
  });
});

test("pasta do relatório apagada entre gerar e fechar: a planilha vai para uma pasta nova com o mesmo nome", () => {
  const ambiente = ambienteCom(2);
  geradorQueCabe(ambiente, 100);
  assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
  pastaDoRelatorio(ambiente, "RFM57").lixeira = true;
  const fechado = simples(ambiente.global.confirmarFechamento());
  assert.equal(fechado.ok, true, fechado.erro);
  assert.equal(fechado.conclusao.relatorio.pasta, "Relatórios/RFM57");
  assert.deepEqual(pastaDoRelatorio(ambiente, "RFM57").arquivos.map((a) => a.nome), ["RFM57 - lançamentos"]);
});

test("linha registrada à noite abaixo do corte mexida depois de gerar: recusa e não apaga nada", () => {
  const ambiente = ambienteCom(6);
  geradorQueCabe(ambiente, 2, { noturnas: [6] });
  assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
  ambiente.aba().dados[5][1] = "Rua 5 corrigida";
  const fechado = ambiente.global.confirmarFechamento();
  assert.equal(fechado.erro, "A planilha mudou desde que o relatório foi gerado. Gere de novo.");
  assert.equal(ambiente.aba().getLastRow(), 7);
  assert.equal(ambiente.antigos(), null);
});

test("caixa Foto de dia: coluna com caixas de marcar; marcar depois de gerar obriga a gerar de novo", () => {
  const ambiente = ambienteCom(3);
  ambiente.global.abrirFechamento();
  const aba = ambiente.aba();
  const coluna = aba.dados[0].indexOf("Foto de dia") + 1;
  assert.deepEqual(aba.validacoes[`2:${coluna}`], { tipo: "caixa" });
  assert.match(aba.notas[`1:${coluna}`], /luz do dia \(dias de verão\)/);

  geradorQueCabe(ambiente, 100);
  assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
  aba.dados[2][coluna - 1] = true; // a pessoa marcou depois de gerar: o relatório já não confere
  assert.equal(ambiente.global.confirmarFechamento().erro, "A planilha mudou desde que o relatório foi gerado. Gere de novo.");
});

test("se não der para tirar da aba uma linha registrada à noite, ela fica só na aba e sai no próximo fechamento", () => {
  const ambiente = ambienteCom(6);
  geradorQueCabe(ambiente, 2, { noturnas: [3, 6] });
  assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
  ambiente.aba().falharAoApagar = (inicio, quantas) => (quantas === 1 ? "Serviço indisponível" : "");
  const fechado = simples(ambiente.global.confirmarFechamento());
  assert.equal(fechado.ok, true, fechado.erro);
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 4", "Rua 5", "Rua 6"]);
  assert.deepEqual(abaAntigos(ambiente).dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3"]); // nada nos dois lugares
  assert.deepEqual([fechado.conclusao.de, fechado.conclusao.ate], [2, 4]);
  assert.match(fechado.conclusao.texto, /^3 linha\(s\) foram .*\(1 registrada à noite.*1 linha registrada à noite não pôde sair da aba agora/);
});

test("registrado à noite e reaproveitado: só sai da aba, sem ir de novo para Lançamentos Antigos", () => {
  const ambiente = ambienteCom(6); // linhas 2 a 7 = Rua 1 a Rua 6
  marcar(ambiente, 6); // Rua 5, registrada à noite, abaixo do corte
  geradorQueCabe(ambiente, 2, { noturnas: [3, 6] }); // usadas 2 e 4; sobram 5 e 7
  const gerado = ambiente.global.gerarRelatorio(JANELA_RFM57);
  assert.equal(gerado.ok, true, gerado.erro);
  assert.match(
    gerado.tela.corte[1],
    /\(linhas 3 e 6; veja as ocorrências\)\. A linha 6 é reaproveitada e só sai desta aba; a outra vai para "Lançamentos Antigos" com a célula das fotos em preto\./
  );

  const fechado = simples(ambiente.global.confirmarFechamento());
  assert.equal(fechado.ok, true, fechado.erro);
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 4", "Rua 6"]);
  const arquivo = abaAntigos(ambiente);
  assert.deepEqual(arquivo.dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3"]);
  assert.deepEqual([2, 3, 4].map((linha) => fundoDasFotos(arquivo, linha)), ["#ffffff", "#000000", "#ffffff"]);
  assert.equal(
    fechado.conclusao.texto,
    '3 linha(s) foram para a planilha "Lançamentos Antigos" (1 registrada à noite, com a célula das fotos em preto). ' +
      '1 linha(s) reaproveitada(s) saíram da aba sem ir de novo para "Lançamentos Antigos". 2 linha(s) ficaram na aba para o próximo relatório.'
  );

  // Todas as da noite reaproveitadas: nenhuma célula preta.
  const outro = ambienteCom(4);
  marcar(outro, 3);
  geradorQueCabe(outro, 100, { noturnas: [3] });
  const tela = outro.global.gerarRelatorio(JANELA_RFM57).tela;
  assert.match(tela.corte[1], /Ele é reaproveitado e só sai desta aba, sem ir de novo para "Lançamentos Antigos"\./);
  assert.equal(simples(outro.global.confirmarFechamento()).ok, true);
  assert.deepEqual(abaAntigos(outro).dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 3", "Rua 4"]);
  assert.ok(![2, 3, 4].some((linha) => fundoDasFotos(abaAntigos(outro), linha) === "#000000"));
});

test("reaproveitada da noite que não sai da aba não entra na conta das que saíram", () => {
  const ambiente = ambienteCom(6);
  marcar(ambiente, 6);
  geradorQueCabe(ambiente, 2, { noturnas: [3, 6] });
  assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
  ambiente.aba().falharAoApagar = (inicio, quantas) => (quantas === 1 ? "Serviço indisponível" : "");
  const fechado = simples(ambiente.global.confirmarFechamento());
  assert.equal(fechado.ok, true, fechado.erro);
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 4", "Rua 5", "Rua 6"]);
  assert.deepEqual(abaAntigos(ambiente).dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3"]);
  assert.deepEqual([fechado.conclusao.de, fechado.conclusao.ate], [2, 4]);
  assert.equal(
    fechado.conclusao.texto,
    '3 linha(s) foram para a planilha "Lançamentos Antigos" (1 registrada à noite, com a célula das fotos em preto). ' +
      "1 linha registrada à noite não pôde sair da aba agora: sai no próximo fechamento. 3 linha(s) ficaram na aba para o próximo relatório."
  );
});

/** Cria antes a planilha "Lançamentos Antigos" (para o teste mexer na aba dela). */
function criarAntigos(ambiente) {
  return ambiente.global.obterAbaAntigos(ambiente.global.obterPlanilhaAntigos(ambiente.planilha, true));
}

test("depois que o bloco saiu da aba, uma falha não vira \"Nada foi apagado\": o mês fica fechado", () => {
  const ambiente = ambienteCom(6);
  geradorQueCabe(ambiente, 2, { noturnas: [3, 6] });
  assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
  const antiga = criarAntigos(ambiente);
  ambiente.aba().falharAoApagar = (inicio, quantas) => (quantas === 1 ? "Serviço indisponível" : "");
  antiga.falharAoApagar = "Serviço indisponível (antiga)"; // nem a cópia da que ficou dá para tirar de lá
  const fechado = simples(ambiente.global.confirmarFechamento());
  assert.equal(fechado.ok, true, fechado.erro);
  assert.deepEqual(logradouros(ambiente), ["Logradouro", "Rua 4", "Rua 5", "Rua 6"]);
  assert.deepEqual(antiga.dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3", "Rua 5"]);
  assert.deepEqual([fechado.conclusao.de, fechado.conclusao.ate], [2, 5]);
  assert.equal(
    fechado.conclusao.texto,
    '4 linha(s) foram para a planilha "Lançamentos Antigos" (2 registradas à noite, com a célula das fotos em preto). ' +
      '1 linha registrada à noite não pôde sair da aba agora: sai no próximo fechamento. Ela também ficou em "Lançamentos Antigos" ' +
      "e não será copiada de novo. 3 linha(s) ficaram na aba para o próximo relatório."
  );
  assert.equal(pendente(ambiente), null);
  assert.ok(ambiente.propriedadesDocumento.ULTIMO_FECHAMENTO);

  // No próximo fechamento, a Rua 5 sai da aba sem ser copiada de novo (o mesmo ID já está lá).
  delete ambiente.aba().falharAoApagar;
  delete antiga.falharAoApagar;
  geradorQueCabe(ambiente, 100, { noturnas: [3] });
  assert.equal(ambiente.global.gerarRelatorio({ data_inicial: "27/10/2026", data_final: "26/11/2026", nome_arquivo: "RFM58" }).ok, true);
  assert.equal(simples(ambiente.global.confirmarFechamento()).ok, true);
  assert.equal(ambiente.aba().getLastRow(), 1);
  assert.deepEqual(antiga.dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3", "Rua 5", "Rua 4", "Rua 6"]);
});

test("se pintar a célula das fotos falhar, a cópia é desfeita e o segundo clique arquiva com a célula preta", () => {
  const ambiente = ambienteCom(4);
  geradorQueCabe(ambiente, 100, { noturnas: [3] });
  assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
  const antiga = criarAntigos(ambiente);
  let falhas = 1;
  antiga.falharAoPintar = () => (falhas-- > 0 ? "Serviço indisponível" : "");
  const primeira = simples(ambiente.global.confirmarFechamento());
  assert.deepEqual(primeira, { ok: false, erro: "Não foi possível fechar o mês: Serviço indisponível. Nada foi apagado." });
  assert.equal(ambiente.aba().getLastRow(), 5);
  assert.equal(antiga.getLastRow(), 1); // só o cabeçalho

  const segunda = simples(ambiente.global.confirmarFechamento());
  assert.equal(segunda.ok, true, segunda.erro);
  assert.equal(segunda.conclusao.de, 2);
  assert.deepEqual(antiga.dados.map((l) => l[1]), ["Logradouro", "Rua 1", "Rua 2", "Rua 3", "Rua 4"]);
  assert.equal(fundoDasFotos(antiga, 3), "#000000");
});

test("se o Planilhas só acusar a falha no flush depois de gravar, a cópia também é desfeita", () => {
  const ambiente = ambienteCom(3);
  geradorQueCabe(ambiente, 100);
  assert.equal(ambiente.global.gerarRelatorio(JANELA_RFM57).ok, true);
  const antiga = criarAntigos(ambiente);
  let falhas = 1;
  ambiente.falharNoFlush = () => (antiga.getLastRow() > 1 && falhas-- > 0 ? "Serviço indisponível" : "");
  const fechado = simples(ambiente.global.confirmarFechamento());
  assert.match(fechado.erro, /Nada foi apagado/);
  assert.equal(ambiente.aba().getLastRow(), 4);
  assert.equal(antiga.getLastRow(), 1);
});

test("Fechar mês com a aba Lançamentos vazia abre a janela e cria o cabeçalho", () => {
  const ambiente = criarAmbiente();
  ambiente.planilha.insertSheet("Lançamentos");
  ambiente.global.abrirFechamento();
  assert.equal(ambiente.telas.at(-1).tipo, "dialogo");
  assert.ok(ambiente.aba().dados[0].includes("Reaproveitado") && ambiente.aba().dados[0].includes("Foto de dia"));
  ambiente.selecionar("Lançamentos", [[1, 1]]);
  ambiente.global.marcarLinhasReaproveitadas();
  assert.match(ambiente.telas.at(-1).texto, /a partir da linha 2/);
});

test("lançamento que chega depois de abrir a planilha ganha as caixas e vai logo abaixo do último", () => {
  const ambiente = ambienteCom(2); // linhas 2 e 3
  ambiente.global.onOpen();
  const aba = ambiente.aba();
  const colunas = ["Reaproveitado", "Foto de dia"].map((titulo) => aba.dados[0].indexOf(titulo) + 1);
  colunas.forEach((coluna) => assert.equal(aba.validacoes[`4:${coluna}`], undefined)); // linha vazia: sem caixa para clicar
  assert.equal(ambiente.post(envio(3)).linha, 4);
  colunas.forEach((coluna) => assert.deepEqual(aba.validacoes[`4:${coluna}`], { tipo: "caixa" }));
});
