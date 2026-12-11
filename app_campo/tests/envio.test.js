// Envio da fila com uma fila em memória e um fetch falso.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CAMPOS } from "../campos.js";
import { PRAZO_TRAVA_MS, enviarFila } from "../envio.js";
import { SITUACAO } from "../regras.js";
import { criarFilaFalsa } from "./fila_falsa.js";

const URL = "https://script.google.com/macros/s/teste/exec";
const DIA = 24 * 60 * 60 * 1000;
const AGORA = 100 * DIA;

function jpeg(n) {
  return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n])], { type: "image/jpeg" });
}

function item(n, mudancas) {
  return Object.assign(
    {
      id: `id-${n}`,
      ordem: n,
      registrado_em: "2026-10-30T14:05:00-03:00",
      criado_ms: AGORA,
      campos: { logradouro: `Rua ${n}`, bairro: "Centro", numero: String(n), data: "2026-10-30", lampada_qtd: "2" },
      foto_antes: jpeg(n),
      foto_depois: jpeg(n + 100),
      situacao: SITUACAO.PENDENTE,
      tentativas: 0,
      ultimo_erro: null,
    },
    mudancas
  );
}

/** fetch falso: cada chamada usa a próxima resposta da lista (ou "ok" se acabar). */
function buscaFalsa(respostas = []) {
  const chamadas = [];
  const buscar = async (url, opcoes) => {
    const corpo = JSON.parse(opcoes.body);
    chamadas.push({ url, opcoes, corpo });
    const resposta = respostas.length > 0 ? respostas.shift() : { ok: true, linha: chamadas.length + 1, duplicado: false };
    if (resposta === "sem rede") throw new TypeError("Failed to fetch");
    if (resposta.status) return { status: resposta.status, text: async () => resposta.texto || "" };
    return { status: 200, text: async () => JSON.stringify(resposta) };
  };
  return { buscar, chamadas };
}

function enviar(fila, busca, extra) {
  return enviarFila(Object.assign({ fila, url: URL, buscar: busca.buscar, agora: () => AGORA }, extra));
}

test("envia tudo na ordem de registro e apaga as fotos do celular", async () => {
  const fila = criarFilaFalsa([item(3), item(1), item(2)]);
  const busca = buscaFalsa();
  const mudancas = [];
  const resultado = await enviar(fila, busca, { avisar: () => mudancas.push(1) });

  assert.deepEqual(resultado, { situacao: "vazio", enviados: 3 });
  assert.deepEqual(busca.chamadas.map((c) => c.corpo.id), ["id-1", "id-2", "id-3"]);
  for (const salvo of await fila.listar()) {
    assert.equal(salvo.situacao, "enviado");
    assert.equal(salvo.foto_antes, null);
    assert.equal(salvo.foto_depois, null);
    assert.equal(salvo.enviado_ms, AGORA);
  }
  assert.ok(mudancas.length >= 6, "avisa a tela a cada mudança");
  assert.equal(fila.controle.has("trava"), false, "solta a trava no fim");
});

test("corpo do envio segue o contrato", async () => {
  const fila = criarFilaFalsa([item(1)]);
  const busca = buscaFalsa();
  await enviar(fila, busca);
  const { url, opcoes, corpo } = busca.chamadas[0];
  assert.equal(url, URL);
  assert.equal(opcoes.method, "POST");
  assert.equal(opcoes.headers["Content-Type"], "text/plain;charset=utf-8");
  assert.equal(opcoes.redirect, "follow");
  // Todos os campos vão no envio; o que não foi preenchido vai vazio.
  const vazios = Object.fromEntries(CAMPOS.map((c) => [c.chave, ""]));
  assert.deepEqual(corpo, {
    versao: 2,
    id: "id-1",
    registrado_em: "2026-10-30T14:05:00-03:00",
    ...vazios,
    logradouro: "Rua 1",
    bairro: "Centro",
    numero: "1",
    data: "2026-10-30",
    lampada_qtd: "2",
    foto_antes: { tipo: "image/jpeg", base64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]).toString("base64") },
    foto_depois: { tipo: "image/jpeg", base64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 101]).toString("base64") },
  });
});

test("sem rede: o item fica pendente com a mensagem e os seguintes esperam", async () => {
  const fila = criarFilaFalsa([item(1), item(2)]);
  const busca = buscaFalsa(["sem rede"]);
  const resultado = await enviar(fila, busca);
  assert.equal(resultado.situacao, "tentar_depois");
  assert.equal(busca.chamadas.length, 1);
  const primeiro = await fila.obter("id-1");
  assert.equal(primeiro.situacao, "pendente");
  assert.equal(primeiro.ultimo_erro, "Sem conexão com a planilha.");
  assert.equal(primeiro.tentativas, 1);
  assert.ok(primeiro.foto_antes, "as fotos continuam no celular");
  assert.equal((await fila.obter("id-2")).tentativas, 0);

  // Voltou a internet: vai tudo, ainda na ordem.
  const depois = buscaFalsa();
  assert.equal((await enviar(fila, depois)).enviados, 2);
  assert.deepEqual(depois.chamadas.map((c) => c.corpo.id), ["id-1", "id-2"]);
});

test("erro nos dados: marca Erro e a fila para até corrigir ou apagar", async () => {
  const fila = criarFilaFalsa([item(1), item(2)]);
  const busca = buscaFalsa([{ ok: false, erro: "Falta o bairro.", temporario: false }]);
  assert.deepEqual(await enviar(fila, busca), { situacao: "parado", enviados: 0, mensagem: "Falta o bairro." });
  assert.equal((await fila.obter("id-1")).situacao, "erro");

  // Nova rodada não envia nada enquanto o erro estiver na frente.
  const outra = buscaFalsa();
  assert.equal((await enviar(fila, outra)).situacao, "parado");
  assert.equal(outra.chamadas.length, 0);

  // O técnico apaga o item com erro: o seguinte vai.
  await fila.apagarSe("id-1", () => true);
  assert.equal((await enviar(fila, outra)).enviados, 1);
});

test("falha passageira do Google: continua pendente e não trava a fila", async () => {
  const fila = criarFilaFalsa([item(1)]);
  const busca = buscaFalsa([{ ok: false, erro: "A planilha está ocupada.", temporario: true }]);
  const resultado = await enviar(fila, busca);
  assert.equal(resultado.situacao, "tentar_depois");
  const salvo = await fila.obter("id-1");
  assert.equal(salvo.situacao, "pendente");
  assert.equal(salvo.ultimo_erro, "A planilha está ocupada.");
});

test("resposta que não é da planilha (página de login, erro 500): tentar depois", async () => {
  for (const resposta of [{ status: 200, texto: "<html>login</html>" }, { status: 500 }]) {
    const fila = criarFilaFalsa([item(1)]);
    assert.equal((await enviar(fila, buscaFalsa([resposta]))).situacao, "tentar_depois");
    assert.equal((await fila.obter("id-1")).situacao, "pendente");
  }
});

test("duplicado conta como enviado", async () => {
  const fila = criarFilaFalsa([item(1)]);
  await enviar(fila, buscaFalsa([{ ok: true, linha: 5, duplicado: true }]));
  const salvo = await fila.obter("id-1");
  assert.equal(salvo.situacao, "enviado");
  assert.equal(salvo.linha, 5);
});

test("outro envio em andamento (página ou service worker): não faz nada", async () => {
  const fila = criarFilaFalsa([item(1)]);
  await fila.pegarTrava("outro", AGORA, 60000);
  const busca = buscaFalsa();
  assert.deepEqual(await enviar(fila, busca), { situacao: "ocupado", enviados: 0, livreEm: AGORA + 60000 });
  assert.equal(busca.chamadas.length, 0);
  // Trava vencida (app fechado no meio do envio): pode seguir.
  const depois = await enviarFila({ fila, url: URL, buscar: busca.buscar, agora: () => AGORA + 61000 });
  assert.equal(depois.enviados, 1);
});

test("trava renovada enquanto a planilha demora a responder; vence logo se o app morrer", async () => {
  assert.ok(PRAZO_TRAVA_MS <= 30000);
  const fila = criarFilaFalsa([item(1)]);
  let relogio = AGORA;
  let travaNoMeio = null;
  const buscar = async () => {
    relogio = AGORA + 25000; // a planilha está demorando
    await new Promise((ok) => setTimeout(ok, 60));
    travaNoMeio = fila.controle.get("trava");
    return { status: 200, text: async () => JSON.stringify({ ok: true, linha: 2, duplicado: false }) };
  };
  await enviarFila({ fila, url: URL, buscar, agora: () => relogio, renovarCadaMs: 10 });
  assert.equal(travaNoMeio.ate, AGORA + 25000 + PRAZO_TRAVA_MS);
  assert.equal((await fila.obter("id-1")).situacao, SITUACAO.ENVIADO);
});

test("resposta atrasada não desfaz o que outro envio já confirmou", async () => {
  const fila = criarFilaFalsa([item(1)]);
  const buscar = async () => {
    // Enquanto esta resposta não vinha, o app reaberto reenviou e a planilha confirmou.
    await fila.atualizarSe("id-1", () => true, { situacao: SITUACAO.ENVIADO, enviado_ms: AGORA });
    throw new TypeError("Failed to fetch");
  };
  await enviarFila({ fila, url: URL, buscar, agora: () => AGORA });
  assert.equal((await fila.obter("id-1")).situacao, SITUACAO.ENVIADO);
});

test("item que ficou 'enviando' (app fechado no meio) é enviado de novo", async () => {
  const fila = criarFilaFalsa([item(1, { situacao: SITUACAO.ENVIANDO })]);
  const busca = buscaFalsa();
  assert.equal((await enviar(fila, busca)).enviados, 1);
  assert.equal((await fila.obter("id-1")).situacao, "enviado");
});

test("enviados com mais de 7 dias saem da lista", async () => {
  const fila = criarFilaFalsa([
    item(1, { situacao: SITUACAO.ENVIADO, enviado_ms: AGORA - 8 * DIA, foto_antes: null, foto_depois: null }),
    item(2, { situacao: SITUACAO.ENVIADO, enviado_ms: AGORA - DIA, foto_antes: null, foto_depois: null }),
  ]);
  await enviar(fila, buscaFalsa());
  assert.deepEqual((await fila.listar()).map((i) => i.id), ["id-2"]);
});

test("sem URL configurada: não tenta enviar e explica", async () => {
  const fila = criarFilaFalsa([item(1)]);
  const busca = buscaFalsa();
  const resultado = await enviarFila({ fila, url: "COLE_AQUI_A_URL_DO_APPS_SCRIPT", buscar: busca.buscar, agora: () => AGORA });
  assert.equal(resultado.situacao, "tentar_depois");
  assert.match(resultado.mensagem, /config\.js/);
  assert.equal(busca.chamadas.length, 0);
});

test("URL colada com texto na frente ainda funciona", async () => {
  const fila = criarFilaFalsa([item(1)]);
  const busca = buscaFalsa();
  const resultado = await enviarFila({ fila, url: `APP da web: ${URL}`, buscar: busca.buscar, agora: () => AGORA });
  assert.equal(resultado.situacao, "vazio");
  assert.equal(busca.chamadas[0].url, URL);
});

test("fotos perdidas no celular viram erro para o técnico corrigir", async () => {
  const fila = criarFilaFalsa([item(1, { foto_depois: null })]);
  const resultado = await enviar(fila, buscaFalsa());
  assert.equal(resultado.situacao, "parado");
  assert.match((await fila.obter("id-1")).ultimo_erro, /fotos/);
});

test("item corrigido ou apagado durante o envio não é atropelado", async () => {
  const fila = criarFilaFalsa([item(1), item(2)]);
  const busca = buscaFalsa();
  // O técnico apaga o item 1 logo depois que ele foi marcado "enviando": não pode, ele segue.
  const original = fila.atualizarSe;
  fila.atualizarSe = async (id, condicao, mudancas) => {
    const r = await original(id, condicao, mudancas);
    if (r.ok && r.item.situacao === SITUACAO.ENVIANDO && id === "id-1") {
      assert.equal(await fila.apagarSe("id-1", (i) => i.situacao === "pendente" || i.situacao === "erro"), false);
    }
    return r;
  };
  assert.equal((await enviar(fila, busca)).enviados, 2);
});
