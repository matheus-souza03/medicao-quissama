// Testes das regras puras do app (node --test "app_campo/tests/*.test.js").
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { CAMPOS } from "../campos.js";
import { tamanhoReduzido } from "../fotos.js";
import * as R from "../regras.js";

const require = createRequire(import.meta.url);
const AppsScript = require("../../apps_script/Logica.gs");

const DIA = 24 * 60 * 60 * 1000;
const fotoFalsa = { size: 10 };

function item(n, mudancas) {
  return Object.assign(
    {
      id: `id-${n}`,
      ordem: n,
      criado_ms: 0,
      campos: { logradouro: `Rua ${n}`, bairro: "Centro", numero: String(n) },
      situacao: R.SITUACAO.PENDENTE,
    },
    mudancas
  );
}

const resumo = (c) => [c.chave, c.nome, Boolean(c.obrigatorio), c.tipo || "texto"];
const porChave = (a, b) => (a[0] < b[0] ? -1 : 1);
const HOJE = "2026-10-30";

test("campos do app são os mesmos do Apps Script", () => {
  // A ordem da tela pode ser outra (a data fica no topo); a da planilha vem do Apps Script.
  assert.deepEqual(CAMPOS.map(resumo).sort(porChave), AppsScript.CAMPOS.map(resumo).sort(porChave));
  // Nº obrigatório no app; o Apps Script ainda grava "s/n" se chegar vazio de uma versão antiga.
  assert.equal(CAMPOS.find((c) => c.chave === "numero").seVazio, undefined);
  assert.equal(AppsScript.CAMPOS.find((c) => c.chave === "numero").seVazio, "s/n");
  assert.equal(R.VERSAO_CONTRATO, AppsScript.VERSAO_CONTRATO);
  assert.equal(R.TAMANHO_MAXIMO_TEXTO, AppsScript.TAMANHO_MAXIMO_TEXTO);
});

test("opções das escolhas: botões e listas sem repetição, quantidades são números", () => {
  CAMPOS.filter((c) => c.opcoes).forEach((c) => {
    assert.ok(c.opcoes.length > 0, c.chave);
    assert.equal(new Set(c.opcoes).size, c.opcoes.length, `${c.chave} sem opção repetida`);
    if (c.tipo === "numero") c.opcoes.forEach((o) => assert.match(o, /^\d+$/, c.chave));
  });
  assert.equal(new Set(CAMPOS.map((c) => c.chave)).size, CAMPOS.length);
});

const completo = { logradouro: "Rua A", bairro: "Centro", numero: "s/n", data: HOJE };
const comFotos = { antes: fotoFalsa, depois: fotoFalsa };

test("formulário completo não tem erros; material é opcional", () => {
  assert.deepEqual(R.validarFormulario(completo, comFotos, CAMPOS, HOJE), {});
  const comMaterial = Object.assign({}, completo, { lampada: "LVS 150", lampada_qtd: "2", cabo: "COBRE 2,5MM2", cabo_metros: "1,5" });
  assert.deepEqual(R.validarFormulario(comMaterial, comFotos, CAMPOS, HOJE), {});
});

test("formulário vazio aponta cada foto e cada campo, na ordem da tela", () => {
  const erros = R.validarFormulario({ logradouro: "  ", bairro: "", numero: " " }, { antes: null, depois: null }, CAMPOS, HOJE);
  assert.deepEqual(erros, {
    data: "Preencha a data do serviço.",
    foto_antes: "Falta a foto do antes.",
    foto_depois: "Falta a foto do depois.",
    logradouro: "Preencha o logradouro.",
    bairro: "Preencha o bairro.",
    numero: "Preencha o número.",
  });
  // A data fica no topo, antes das fotos.
  assert.deepEqual(Object.keys(erros), ["data", "foto_antes", "foto_depois", "logradouro", "bairro", "numero"]);
  assert.equal(CAMPOS[0].chave, "data");
});

test("quantidade digitada precisa ser número; metros aceitam vírgula", () => {
  const com = (valores) => R.validarFormulario(Object.assign({}, completo, valores), comFotos, CAMPOS, HOJE);
  const cabo = "COBRE 2,5MM2";
  assert.deepEqual(com({ cabo, cabo_metros: "6 metros", porca_arruela_qtd: "06" }), { cabo_metros: "Use só números, por exemplo 6 ou 1,5." });
  assert.deepEqual(com({ cabo, cabo_metros: "1,5", eletroduto_metros: "2.5", parafuso: "250 MM", parafuso_qtd: "4", rele_qtd: "1", base_rele_qtd: "2" }), {});
  assert.deepEqual(com({ porca_arruela_qtd: "1,5", base_rele_qtd: "2x" }), {
    porca_arruela_qtd: "Use só números inteiros, por exemplo 6.",
    base_rele_qtd: "Use só números inteiros, por exemplo 6.",
  });
});

test("quantidade (ou metros) de cada material só com o material escolhido", () => {
  const dependentes = CAMPOS.filter((c) => c.material);
  assert.deepEqual(dependentes.map((c) => `${c.chave}<-${c.material}`), [
    "lampada_qtd<-lampada",
    "reator_qtd<-reator",
    "cabo_metros<-cabo",
    "braco_qtd<-braco",
    "luminaria_qtd<-luminaria",
    "parafuso_qtd<-parafuso",
  ]);
  dependentes.forEach((c) => {
    const material = CAMPOS[CAMPOS.indexOf(c) - 1];
    assert.equal(material.chave, c.material, `${c.chave} fica logo abaixo do material`);
    assert.ok(c.junto && material.opcoes && !material.obrigatorio, `${c.material} é uma escolha que pode ficar em "Não usou"`);
  });

  const quantidade = CAMPOS.find((c) => c.chave === "cabo_metros");
  assert.equal(R.semMaterial(quantidade, { cabo: "", cabo_metros: "3" }), true);
  assert.equal(R.semMaterial(quantidade, { cabo: "COBRE 4MM2" }), false);
  assert.equal(R.semMaterial(CAMPOS.find((c) => c.chave === "eletroduto_metros"), {}), false); // sem material: livre

  // "Não usou" com quantidade (rascunho antigo): não dá erro e a quantidade sai vazia.
  const valores = Object.assign({}, completo, { lampada: "", lampada_qtd: "2", cabo: " ", cabo_metros: "abc", parafuso_qtd: "4", reator: "RA150", reator_qtd: "1" });
  assert.deepEqual(R.validarFormulario(valores, comFotos, CAMPOS, HOJE), {});
  const limpos = R.limparCampos(valores);
  assert.deepEqual([limpos.lampada_qtd, limpos.cabo_metros, limpos.parafuso_qtd, limpos.reator, limpos.reator_qtd], ["", "", "", "RA150", "1"]);
});

test("com o material escolhido, a quantidade (ou os metros) é obrigatória e maior que zero", () => {
  const com = (valores) => R.validarFormulario(Object.assign({}, completo, valores), comFotos, CAMPOS, HOJE);
  const escolhidos = { lampada: "LVS 150", reator: "RA150", cabo: "COBRE 4MM2", braco: "1000MM", luminaria: "LED", parafuso: "250 MM" };
  assert.deepEqual(com(escolhidos), {
    lampada_qtd: "Escolha a quantidade de lâmpadas.",
    reator_qtd: "Escolha a quantidade de reatores.",
    cabo_metros: "Preencha os metros de cabo.",
    braco_qtd: "Escolha a quantidade de braços.",
    luminaria_qtd: "Escolha a quantidade de luminárias.",
    parafuso_qtd: "Preencha a quantidade de parafusos.",
  });
  const quantidades = { lampada_qtd: "2", reator_qtd: "1", cabo_metros: "1,5", braco_qtd: "1", luminaria_qtd: "3", parafuso_qtd: "4" };
  assert.deepEqual(com(Object.assign({}, escolhidos, quantidades)), {});
  assert.deepEqual(com({ cabo: "COBRE 4MM2", cabo_metros: "0,0", parafuso: "250 MM", parafuso_qtd: "00" }), {
    cabo_metros: "Use um número maior que zero.",
    parafuso_qtd: "Use um número maior que zero.",
  });
  // Campos de número sem material continuam opcionais e aceitam zero.
  assert.deepEqual(com({ eletroduto_metros: "", porca_arruela_qtd: "0" }), {});
});

test("campos de número: só algarismos (e uma vírgula nos metros)", () => {
  const decimais = CAMPOS.filter((c) => c.decimais).map((c) => c.chave);
  assert.deepEqual(decimais, ["cabo_metros", "eletroduto_metros"]);
  const digitados = CAMPOS.filter((c) => c.tipo === "numero" && !c.opcoes).map((c) => c.chave);
  assert.deepEqual(digitados, ["cabo_metros", "eletroduto_metros", "porca_arruela_qtd", "parafuso_qtd", "rele_qtd", "base_rele_qtd"]);
  assert.equal(R.somenteNumeros("12 metros", false), "12");
  assert.equal(R.somenteNumeros("1,5", false), "15");
  assert.equal(R.somenteNumeros("-3a", false), "3");
  assert.equal(R.somenteNumeros("1,5 m", true), "1,5");
  assert.equal(R.somenteNumeros("1.5.2", true), "1.52");
  assert.equal(R.somenteNumeros("1,,5", true), "1,5");
  assert.equal(R.somenteNumeros("", true), "");
});

test("data do serviço: válida e não depois de hoje", () => {
  const com = (data) => R.validarFormulario(Object.assign({}, completo, { data }), comFotos, CAMPOS, HOJE).data;
  assert.equal(com("2026-10-29"), undefined);
  assert.equal(com("2026-10-31"), "A data não pode ser depois de hoje.");
  assert.equal(com("2026-02-30"), "Data inválida.");
  assert.equal(R.dataDeHoje(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});

test("formulário em branco: a data preenchida sozinha não conta", () => {
  assert.equal(R.formularioVazio({ data: HOJE, logradouro: " " }, { antes: null, depois: null }), true);
  assert.equal(R.formularioVazio({ data: HOJE, lampada_qtd: "1" }, { antes: null, depois: null }), false);
  assert.equal(R.formularioVazio({ data: HOJE }, { antes: fotoFalsa, depois: null }), false);
});

test("endereço do Apps Script mesmo colado com texto em volta", () => {
  const url = "https://script.google.com/macros/s/AKfy_abc-123/exec";
  assert.equal(R.lerUrl(url), url);
  assert.equal(R.lerUrl(`APP da web: ${url}`), url);
  assert.equal(R.lerUrl(` ${url} `), url);
  assert.equal(R.lerUrl("COLE_AQUI_A_URL_DO_APPS_SCRIPT"), "");
  assert.equal(R.lerUrl(undefined), "");
});

test("texto longo demais e campo opcional", () => {
  const campos = CAMPOS.concat([{ chave: "material", nome: "o material" }]);
  const valores = Object.assign({}, completo, { logradouro: "x".repeat(301) });
  assert.deepEqual(R.validarFormulario(valores, comFotos, campos, HOJE), {
    logradouro: "Use no máximo 300 letras.",
  });
});

test("Nº é obrigatório; quem não tem número escreve s/n", () => {
  const com = (numero) => R.validarFormulario(Object.assign({}, completo, { numero }), comFotos, CAMPOS, HOJE).numero;
  assert.equal(com(""), "Preencha o número.");
  assert.equal(com("   "), "Preencha o número.");
  assert.equal(com("s/n"), undefined);
  assert.equal(R.limparCampos({ numero: " 12 " }).numero, "12");
  assert.equal(R.limparCampos({ lampada: "  " }).lampada, "");
  assert.equal(CAMPOS.find((c) => c.chave === "numero").dica, "Sem número? Escreva s/n.");
});

test("limpa espaços sobrando", () => {
  const limpos = R.limparCampos({ logradouro: "  Rua   da  Paz ", bairro: "Centro\n", numero: " 03 " });
  assert.deepEqual([limpos.logradouro, limpos.bairro, limpos.numero, limpos.lampada], ["Rua da Paz", "Centro", "03", ""]);
});

test("envio montado pelo app passa na validação do Apps Script", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]).toString("base64");
  const registro = Object.assign(item(1), {
    id: "0f8fad5b-d9cb-469f-a165-70867728950e",
    registrado_em: R.isoComFuso(new Date("2026-10-30T17:05:00Z"), 180),
    campos: R.limparCampos({ logradouro: "Rua A", bairro: "Centro", numero: "s/n", data: HOJE, reator: "RA150", reator_qtd: "1", cabo: "COBRE 2,5MM2", cabo_metros: "1,5" }),
  });
  const corpo = R.montarEnvio(registro, jpeg, jpeg);
  assert.deepEqual(Object.keys(corpo), ["versao", "id", "registrado_em"].concat(CAMPOS.map((c) => c.chave), ["foto_antes", "foto_depois"]));
  const { erros, envio } = AppsScript.validarEnvio(JSON.parse(JSON.stringify(corpo)));
  assert.deepEqual(erros, []);
  assert.equal(envio.registradoEm, "2026-10-30T14:05:00-03:00");
  const v = envio.valores;
  assert.deepEqual(
    [v.logradouro, v.bairro, v.numero, v.reator, v.reator_qtd, v.cabo, v.cabo_metros, v.lampada],
    ["Rua A", "Centro", "s/n", "RA150", 1, "COBRE 2,5MM2", 1.5, ""]
  );
  assert.equal(v.data.getDate(), 30);
});

test("próximo a enviar é sempre o mais antigo ainda não enviado", () => {
  const itens = [item(3), item(1, { situacao: R.SITUACAO.ENVIADO }), item(2)];
  assert.equal(R.proximoParaEnviar(itens).item.id, "id-2");
  assert.equal(R.proximoParaEnviar(itens).parado, false);
  assert.deepEqual(R.proximoParaEnviar([]), { item: null, parado: false });
});

test("item com erro na frente para a fila", () => {
  const itens = [item(2), item(1, { situacao: R.SITUACAO.ERRO })];
  assert.deepEqual(R.proximoParaEnviar(itens), { item: itens[1], parado: true });
});

test("só pendente e erro podem ser corrigidos ou apagados", () => {
  assert.equal(R.podeMexer(item(1)), true);
  assert.equal(R.podeMexer(item(1, { situacao: R.SITUACAO.ERRO })), true);
  assert.equal(R.podeMexer(item(1, { situacao: R.SITUACAO.ENVIANDO })), false);
  assert.equal(R.podeMexer(item(1, { situacao: R.SITUACAO.ENVIADO })), false);
  assert.equal(R.podeMexer(null), false);
});

test("respostas da planilha", () => {
  const json = (dados) => ({ status: 200, texto: JSON.stringify(dados) });
  assert.deepEqual(R.interpretarResposta(json({ ok: true, id: "x", linha: 7, duplicado: false })), {
    tipo: "enviado",
    linha: 7,
    duplicado: false,
  });
  assert.equal(R.interpretarResposta(json({ ok: true, linha: 7, duplicado: true })).tipo, "enviado");
  assert.deepEqual(R.interpretarResposta(json({ ok: false, erro: "Falta o bairro.", temporario: false })), {
    tipo: "erro",
    mensagem: "Falta o bairro.",
  });
  assert.deepEqual(R.interpretarResposta(json({ ok: false, erro: "Ocupada.", temporario: true })), {
    tipo: "tentar_depois",
    mensagem: "Ocupada.",
  });
  // Sem o campo temporario (contrato antigo) conta como erro nos dados.
  assert.equal(R.interpretarResposta(json({ ok: false, erro: "x" })).tipo, "erro");
  assert.equal(R.interpretarResposta(json({ ok: false })).mensagem, "A planilha recusou o lançamento.");
});

test("falhas de conexão e respostas estranhas: tentar depois", () => {
  for (const entrada of [
    { erroRede: true },
    { erroRede: true, abortado: true },
    { status: 500, texto: "" },
    { status: 200, texto: "<html>Faça login</html>" },
    { status: 200, texto: "null" },
  ]) {
    assert.equal(R.interpretarResposta(entrada).tipo, "tentar_depois", JSON.stringify(entrada));
  }
  assert.match(R.interpretarResposta({ erroRede: true, abortado: true }).mensagem, /demorou/);
  assert.match(R.interpretarResposta({ status: 404, texto: "" }).mensagem, /código 404/);
});

test("resultado de cada tentativa", () => {
  const base = item(1, { tentativas: 2, foto_antes: fotoFalsa, foto_depois: fotoFalsa });
  assert.deepEqual(R.aplicarResultado(base, { tipo: "enviado", linha: 9 }, 1000), {
    situacao: "enviado",
    enviado_ms: 1000,
    linha: 9,
    foto_antes: null,
    foto_depois: null,
    tentativas: 3,
    ultimo_erro: null,
  });
  assert.deepEqual(R.aplicarResultado(base, { tipo: "erro", mensagem: "Falta o bairro." }, 1000), {
    situacao: "erro",
    tentativas: 3,
    ultimo_erro: "Falta o bairro.",
    ultima_tentativa_ms: 1000,
  });
  assert.equal(R.aplicarResultado(item(1), { tipo: "tentar_depois", mensagem: "x" }, 1).situacao, "pendente");
});

test("enviados somem depois de 7 dias; pendência antiga depois de 2", () => {
  const agora = 30 * DIA;
  const itens = [
    item(1, { situacao: "enviado", enviado_ms: agora - 8 * DIA }),
    item(2, { situacao: "enviado", enviado_ms: agora - 6 * DIA }),
    item(3, { criado_ms: agora - DIA }),
  ];
  assert.deepEqual(R.enviadosParaLimpar(itens, agora), ["id-1"]);
  assert.equal(R.temPendenciaAntiga(itens, agora), false);
  itens.push(item(4, { situacao: "erro", criado_ms: agora - 3 * DIA }));
  assert.equal(R.temPendenciaAntiga(itens, agora), true);
  // Enviado antigo não conta como pendência.
  assert.equal(R.temPendenciaAntiga([item(5, { situacao: "enviado", criado_ms: 0 })], agora), false);
});

test("data com o fuso do celular", () => {
  const momento = new Date("2026-10-30T17:05:09.500Z");
  assert.equal(R.isoComFuso(momento, 180), "2026-10-30T14:05:09-03:00");
  assert.equal(R.isoComFuso(momento, 0), "2026-10-30T17:05:09+00:00");
  assert.equal(R.isoComFuso(momento, -330), "2026-10-30T22:35:09+05:30");
  assert.ok(AppsScript.lerDataIso(R.isoComFuso(new Date())), "o Apps Script aceita a data gerada");
});

test("quando foi, em texto curto", () => {
  const agora = new Date(2026, 9, 30, 15, 0).getTime();
  assert.equal(R.formatarQuando(new Date(2026, 9, 30, 9, 5).getTime(), agora), "hoje às 09:05");
  assert.equal(R.formatarQuando(new Date(2026, 9, 29, 23, 59).getTime(), agora), "ontem às 23:59");
  assert.equal(R.formatarQuando(new Date(2026, 9, 2, 7, 0).getTime(), agora), "02/10 às 07:00");
});

test("endereço em uma linha", () => {
  assert.equal(R.textoEndereco({ logradouro: "Rua A", numero: "12", bairro: "Centro" }), "Rua A, 12");
  assert.equal(R.textoEndereco({ logradouro: "Rua A", numero: "" }), "Rua A");
});

test("base64 igual ao do Node, inclusive para fotos grandes", () => {
  const bytes = new Uint8Array(200001).map((_, i) => (i * 7) % 256);
  assert.equal(R.bytesParaBase64(bytes), Buffer.from(bytes).toString("base64"));
  assert.equal(R.bytesParaBase64(new Uint8Array()), "");
});

test("tamanho reduzido mantém a proporção", () => {
  assert.deepEqual(tamanhoReduzido(4000, 3000), { largura: 1600, altura: 1200 });
  assert.deepEqual(tamanhoReduzido(3000, 4000), { largura: 1200, altura: 1600 });
  assert.deepEqual(tamanhoReduzido(1600, 900), { largura: 1600, altura: 900 });
  assert.deepEqual(tamanhoReduzido(800, 600), { largura: 800, altura: 600 });
  assert.deepEqual(tamanhoReduzido(4032, 1816), { largura: 1600, altura: 721 });
});
