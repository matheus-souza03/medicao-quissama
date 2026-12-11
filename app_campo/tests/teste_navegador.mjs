// Roteiro no Chrome de verdade (opcional, para quem desenvolve; não vai para o GitHub Pages).
// Sobe o app em http://127.0.0.1:8765 e uma "planilha falsa" em :8766 que roda o código real do
// Apps Script (apps_script/*.gs com o Google imitado). Depois controla o Chrome pelo protocolo
// de depuração: lança sem internet, recarrega com o servidor desligado, volta a internet, força
// erros, corrige, apaga e atualiza a versão. Salva prints de cada etapa.
//
// Uso: node app_campo/tests/teste_navegador.mjs <pasta-para-os-prints>
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { criarAmbiente } = require("../../apps_script/tests/google_falso.js");

const PASTA_APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASTA_PRINTS = path.resolve(process.argv[2] || path.join(os.tmpdir(), "prints_app_campo"));
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ENDERECO = "127.0.0.1"; // como "localhost", conta como endereço seguro (service worker funciona)
const PORTA_APP = 8765;
const PORTA_PLANILHA = 8766;
const LIMITE_TOTAL_MS = 7 * 60 * 1000;
const PORTA_DEPURACAO = 9333;

fs.mkdirSync(PASTA_PRINTS, { recursive: true });
const falhas = [];
const verificar = (condicao, texto) => {
  console.log(`${condicao ? "ok  " : "FALHOU"}  ${texto}`);
  if (!condicao) falhas.push(texto);
};

// ---------- Servidor do app ----------

const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let extraNoSw = "";
const servidorApp = http.createServer((pedido, resposta) => {
  let caminho = decodeURIComponent(new URL(pedido.url, "http://x").pathname);
  if (caminho === "/") caminho = "/index.html";
  if (caminho.startsWith("/tests/")) return resposta.writeHead(404).end();
  if (caminho === "/config.js") {
    resposta.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-cache" });
    return resposta.end(`export const URL_APPS_SCRIPT = "http://${ENDERECO}:${PORTA_PLANILHA}/exec";\n`);
  }
  const arquivo = path.join(PASTA_APP, caminho);
  if (!arquivo.startsWith(PASTA_APP) || !fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) {
    return resposta.writeHead(404).end();
  }
  let conteudo = fs.readFileSync(arquivo);
  if (caminho === "/sw.js") conteudo = Buffer.concat([conteudo, Buffer.from(extraNoSw)]);
  resposta.writeHead(200, { "Content-Type": TIPOS[path.extname(arquivo)] || "application/octet-stream", "Cache-Control": "max-age=600" });
  resposta.end(conteudo);
});
const conexoesApp = new Set();
servidorApp.on("connection", (s) => {
  conexoesApp.add(s);
  s.on("close", () => conexoesApp.delete(s));
});

// ---------- Planilha falsa (código real do Apps Script) ----------

const planilha = criarAmbiente();
let modoPlanilha = "normal"; // normal | recusar | ocupada | lenta (grava e demora a responder) | fora (sem rede)
const respostasGuardadas = new Map();
let proximaResposta = 1;
const servidorPlanilha = http.createServer((pedido, resposta) => {
  const cors = { "Access-Control-Allow-Origin": "*" };
  const endereco = new URL(pedido.url, "http://x");
  if (modoPlanilha === "fora") return pedido.socket.destroy();
  if (pedido.method === "POST" && endereco.pathname === "/exec") {
    let corpo = "";
    pedido.on("data", (parte) => (corpo += parte));
    pedido.on("end", () => {
      let saida;
      if (modoPlanilha === "recusar") saida = { ok: false, erro: "Falta o bairro.", temporario: false };
      else if (modoPlanilha === "ocupada") saida = { ok: false, erro: "A planilha está ocupada com outro envio. O app vai tentar de novo sozinho.", temporario: true };
      else saida = planilha.post(corpo);
      // Como o Google: o POST responde 302 e o fetch busca o resultado noutro endereço.
      const numero = proximaResposta++;
      respostasGuardadas.set(String(numero), saida);
      const responder = () => {
        if (resposta.destroyed) return;
        resposta.writeHead(302, Object.assign({ Location: `http://${ENDERECO}:${PORTA_PLANILHA}/echo?r=${numero}` }, cors)).end();
      };
      // O Apps Script de verdade leva uns 7 s: a linha já foi gravada e a resposta ainda não chegou.
      if (modoPlanilha === "lenta") setTimeout(responder, 5000);
      else responder();
    });
    return;
  }
  if (pedido.method === "GET" && endereco.pathname === "/echo") {
    const saida = respostasGuardadas.get(endereco.searchParams.get("r"));
    resposta.writeHead(200, Object.assign({ "Content-Type": "application/json" }, cors));
    return resposta.end(JSON.stringify(saida));
  }
  resposta.writeHead(404, cors).end();
});

const ouvir = (servidor, porta) => new Promise((ok) => servidor.listen(porta, ENDERECO, ok));
const fecharApp = () =>
  new Promise((ok) => {
    servidorApp.close(ok);
    conexoesApp.forEach((s) => s.destroy());
  });

// ---------- Chrome pelo protocolo de depuração ----------

const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
let ws;
let ultimoId = 0;
const pendentes = new Map();
const errosNaPagina = [];

async function cdp(metodo, parametros = {}) {
  const id = ++ultimoId;
  ws.send(JSON.stringify({ id, method: metodo, params: parametros }));
  return new Promise((resolver, rejeitar) => {
    pendentes.set(id, { resolver, rejeitar, metodo });
    setTimeout(() => pendentes.has(id) && (pendentes.delete(id), rejeitar(new Error(`${metodo}: sem resposta do Chrome`))), 20000);
  });
}

async function avaliar(expressao) {
  const r = await cdp("Runtime.evaluate", { expression: expressao, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${expressao}\n${JSON.stringify(r.exceptionDetails)}`);
  return r.result.value;
}

async function esperar(expressao, descricao, limiteMs = 15000) {
  console.log(`      … ${descricao}`);
  const fim = Date.now() + limiteMs;
  while (Date.now() < fim) {
    try {
      if (await avaliar(expressao)) return true;
    } catch (e) {
      // a página pode estar recarregando
    }
    await pausa(150);
  }
  verificar(false, `esperando: ${descricao}`);
  // Para achar a causa: a situação de cada item da fila e o último erro.
  const fila = await avaliar(`import("./fila.js").then((m) => m.criarFila().listar())
    .then((itens) => itens.map((i) => i.situacao + (i.ultimo_erro ? ": " + i.ultimo_erro : "")))`).catch((e) => [String(e)]);
  console.log(`        fila: ${JSON.stringify(fila)}`);
  return false;
}

/** Como esperar(), mas a condição roda aqui no Node (ex.: olhar a planilha falsa). */
async function esperarAqui(condicao, descricao, limiteMs = 15000) {
  console.log(`      … ${descricao}`);
  const fim = Date.now() + limiteMs;
  while (Date.now() < fim) {
    if (condicao()) return true;
    await pausa(100);
  }
  verificar(false, `esperando: ${descricao}`);
  return false;
}

async function print(nome) {
  await pausa(250);
  const r = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  fs.writeFileSync(path.join(PASTA_PRINTS, `${nome}.png`), Buffer.from(r.data, "base64"));
}

async function printInteiro(nome) {
  const altura = await avaliar("Math.ceil(document.documentElement.scrollHeight)");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: Math.max(844, altura), deviceScaleFactor: 2, mobile: true });
  await print(nome);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
}

async function semInternet(sim) {
  // O modo offline do Chrome vale só para a página; a planilha também sai do ar para o
  // service worker (envio em segundo plano) não conseguir enviar.
  modoPlanilha = sim ? "fora" : "normal";
  await cdp("Network.emulateNetworkConditions", { offline: sim, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
}

async function escolherArquivo(seletor, arquivo) {
  const { root } = await cdp("DOM.getDocument", { depth: 1 });
  const { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector: seletor });
  await cdp("DOM.setFileInputFiles", { nodeId, files: [arquivo] });
}

async function preencher(valores) {
  for (const [chave, valor] of Object.entries(valores)) {
    await avaliar(`(() => { const e = document.getElementById("campo-${chave}"); e.value = ${JSON.stringify(valor)}; e.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  }
}

const texto = (id) => avaliar(`document.getElementById(${JSON.stringify(id)}).textContent.trim()`);
const visivel = (id) => avaliar(`!document.getElementById(${JSON.stringify(id)}).hidden`);
const clicar = (seletor) => avaliar(`(() => { document.querySelector(${JSON.stringify(seletor)}).click(); return true; })()`);
const clicarTexto = (textoBotao) =>
  avaliar(`(() => { const b = [...document.querySelectorAll("button")].find((b) => b.offsetParent && b.textContent.trim() === ${JSON.stringify(textoBotao)}); b.click(); return true; })()`);
const linhasDaPlanilha = () => (planilha.aba() ? planilha.aba().dados.slice(1) : []);
/** Valor da planilha falsa pelo título da coluna; linha 0 = primeiro lançamento. */
const celula = (linha, titulo) => linhasDaPlanilha()[linha][planilha.aba().dados[0].indexOf(titulo)];
/** Toca no botão de uma escolha pronta (ex.: quantidade "2"). */
const escolher = (chave, opcao) =>
  avaliar(`(() => { [...document.querySelectorAll("#campo-${chave} .opcao")].find((b) => b.textContent === ${JSON.stringify(opcao)}).click(); return true; })()`);
/** Tecla Enter de verdade no campo com foco (o "Próximo"/"Ir" do teclado do celular). */
async function teclarEnter(id) {
  await avaliar(`(() => { document.getElementById(${JSON.stringify(id)}).focus(); return true; })()`);
  const tecla = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...tecla });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...tecla });
  await pausa(300);
}
const comFoco = () => avaliar(`document.activeElement && document.activeElement.id`);
const hoje = () => avaliar(`(() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })()`);

async function lancar(valores, recadoEsperado) {
  await escolherArquivo("#entrada-antes", fotoAntes);
  await escolherArquivo("#entrada-depois", fotoDepois);
  await esperar(`!document.querySelector("#foto-antes .foto-imagem").hidden && !document.querySelector("#foto-depois .foto-imagem").hidden`, "miniaturas das fotos");
  await preencher(valores);
  await avaliar(`(() => { document.getElementById("recado").textContent = ""; return true; })()`); // o recado anterior pode estar na tela
  await clicar("#salvar");
  await esperar(`document.getElementById("recado").textContent.includes(${JSON.stringify(recadoEsperado)})`, `recado "${recadoEsperado}"`);
}

// ---------- Roteiro ----------

let fotoAntes;
let fotoDepois;

async function principal() {
  await ouvir(servidorApp, PORTA_APP);
  await ouvir(servidorPlanilha, PORTA_PLANILHA);

  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-app-campo-"));
  const chrome = spawn(CHROME, [
    "--headless=new",
    `--remote-debugging-port=${PORTA_DEPURACAO}`,
    `--user-data-dir=${perfil}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--lang=pt-BR",
    "about:blank",
  ]);
  try {
    let alvo;
    for (let i = 0; i < 50 && !alvo; i++) {
      await pausa(200);
      try {
        const lista = await (await fetch(`http://127.0.0.1:${PORTA_DEPURACAO}/json`)).json();
        alvo = lista.find((t) => t.type === "page");
      } catch (e) {
        // Chrome ainda abrindo
      }
    }
    ws = new WebSocket(alvo.webSocketDebuggerUrl);
    await new Promise((ok) => (ws.onopen = ok));
    ws.onmessage = (mensagem) => {
      const dados = JSON.parse(mensagem.data);
      if (dados.id && pendentes.has(dados.id)) {
        const { resolver, rejeitar, metodo } = pendentes.get(dados.id);
        pendentes.delete(dados.id);
        if (dados.error) rejeitar(new Error(`${metodo}: ${dados.error.message}`));
        else resolver(dados.result);
      } else if (dados.method === "Runtime.exceptionThrown") {
        errosNaPagina.push(dados.params.exceptionDetails.exception?.description || dados.params.exceptionDetails.text);
      } else if (dados.method === "Runtime.consoleAPICalled" && dados.params.type === "error") {
        errosNaPagina.push(dados.params.args.map((a) => a.value || a.description).join(" "));
      }
    };
    await cdp("Runtime.enable");
    await cdp("Network.enable");
    await cdp("Page.enable");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });

    // Fotos de teste: uma deitada (4000x3000) e uma em pé (3000x4000), geradas no próprio Chrome.
    await cdp("Page.navigate", { url: `http://${ENDERECO}:${PORTA_APP}/` });
    await esperar(`document.readyState === "complete"`, "página carregar");
    const gerar = (largura, altura, cor, rotulo) =>
      avaliar(`(() => { const c = document.createElement("canvas"); c.width = ${largura}; c.height = ${altura};
        const g = c.getContext("2d"); g.fillStyle = "${cor}"; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = "#fff"; g.font = "bold 400px sans-serif"; g.fillText("${rotulo}", 200, ${altura / 2});
        return c.toDataURL("image/jpeg", 0.9).split(",")[1]; })()`);
    fotoAntes = path.join(PASTA_PRINTS, "foto_antes.jpg");
    fotoDepois = path.join(PASTA_PRINTS, "foto_depois.jpg");
    fs.writeFileSync(fotoAntes, Buffer.from(await gerar(4000, 3000, "#6b5b3e", "ANTES"), "base64"));
    fs.writeFileSync(fotoDepois, Buffer.from(await gerar(3000, 4000, "#2f4f6f", "DEPOIS"), "base64"));

    // 1. Primeira abertura: instala o service worker e recarrega já controlado por ele.
    await esperar(`navigator.serviceWorker.ready.then(() => true)`, "service worker instalado");
    await cdp("Page.reload");
    await esperar(`!!navigator.serviceWorker.controller && document.getElementById("conexao-estado").textContent === "Com internet"`, "página controlada pelo service worker");
    verificar((await texto("conexao-fila")) === "Tudo enviado", 'topo mostra "Tudo enviado"');
    await print("01_formulario_vazio");

    // 2. Salvar sem preencher: erros em cada campo.
    await clicar("#salvar");
    await esperar(`document.getElementById("erro-logradouro").textContent !== ""`, "erros de validação");
    verificar((await texto("erro-foto_antes")) === "Falta a foto do antes.", "erro da foto do antes");
    verificar((await texto("erro-numero")) === "Preencha o número.", "Nº é obrigatório");
    verificar((await texto("dica-numero")) === "Sem número? Escreva s/n.", 'dica "Sem número?"');
    verificar(await avaliar(`document.querySelector("#formulario > :first-child").contains(document.getElementById("campo-data"))`), "data do serviço no topo, antes das fotos");
    verificar(
      await avaliar(`(() => { const secao = document.querySelector(".secao"); const blocos = [...secao.querySelectorAll(".campo")]; return blocos[0].contains(document.getElementById("campo-lampada")) && blocos[1].contains(document.getElementById("campo-lampada_qtd")); })()`),
      "Lâmpada é o primeiro campo de Material usado, com a quantidade logo abaixo"
    );
    verificar(await avaliar(`document.getElementById("campo-porca_arruela_qtd").inputMode === "numeric" && document.getElementById("campo-cabo_metros").inputMode === "decimal"`), "teclado numérico nos campos de número");
    verificar(
      await avaliar(`[...document.querySelectorAll("#campo-lampada_qtd .opcao, #campo-reator_qtd .opcao, #campo-braco_qtd .opcao, #campo-luminaria_qtd .opcao")].every((b) => b.disabled) && document.getElementById("campo-cabo_metros").disabled && document.getElementById("campo-parafuso_qtd").disabled`),
      'com "Não usou", quantidade e metros ficam bloqueados'
    );
    await printInteiro("02_erros_de_validacao");

    // 3. Sem internet: dois lançamentos ficam na fila.
    await semInternet(true);
    await esperar(`document.getElementById("conexao-estado").textContent === "Sem internet"`, 'topo mostra "Sem internet"');
    await escolherArquivo("#entrada-antes", fotoAntes);
    await escolherArquivo("#entrada-depois", fotoDepois);
    await esperar(`!document.querySelector("#foto-depois .foto-imagem").hidden`, "miniaturas");
    verificar((await avaliar(`document.getElementById("campo-data").value`)) === (await hoje()), "data do serviço já vem com hoje");
    // "Próximo" no teclado (Enter): vai para o campo seguinte e não salva (antes, salvava ou mostrava os erros).
    // Ao salvar com erro, o app põe o foco no 1º campo com erro (o logradouro, vazio): o foco no bairro mostra que não salvou.
    await teclarEnter("campo-logradouro");
    const focoDepoisDoEnter = await comFoco();
    verificar(focoDepoisDoEnter === "campo-bairro", `"Próximo" no logradouro vai para o bairro, sem salvar (foco: ${focoDepoisDoEnter})`);
    await preencher({ logradouro: "Rua Barão de Vila Franca", bairro: "Centro", numero: "s/n", lampada: "LVS 150", cabo: "COBRE 2,5MM2", cabo_metros: "1,5" });
    await teclarEnter("campo-numero");
    verificar((await comFoco()) === "campo-lampada", '"Próximo" no Nº vai para a lâmpada');
    await teclarEnter("campo-cabo_metros");
    verificar((await comFoco()) === "campo-braco", '"Próximo" nos metros vai para o braço');
    verificar((await texto("conexao-fila")) === "Tudo enviado", "o Enter não salvou nada");
    // Material escolhido sem a quantidade: não salva e aponta a quantidade.
    await clicar("#salvar");
    await esperar(`document.getElementById("erro-lampada_qtd").textContent !== ""`, "erro na quantidade da lâmpada");
    verificar((await texto("erro-lampada_qtd")) === "Escolha a quantidade de lâmpadas." && (await texto("conexao-fila")) === "Tudo enviado", "material escolhido pede a quantidade e não salva");
    verificar(
      await avaliar(`!document.querySelector("#campo-lampada_qtd .opcao").disabled && !document.getElementById("campo-cabo_metros").disabled && document.getElementById("campo-parafuso_qtd").disabled`),
      "escolhido o material, a quantidade libera (só a dele)"
    );
    // Voltar para "Não usou" apaga a quantidade escolhida e bloqueia de novo.
    await preencher({ reator: "RA150" });
    await escolher("reator_qtd", "1");
    await preencher({ reator: "" });
    verificar(
      await avaliar(`document.querySelectorAll('#campo-reator_qtd [aria-pressed="true"]').length === 0 && document.querySelector("#campo-reator_qtd .opcao").disabled`),
      '"Não usou" apaga a quantidade e bloqueia de novo'
    );
    await preencher({ porca_arruela_qtd: "6 un", eletroduto_metros: "2,5 m" });
    verificar(
      (await avaliar(`document.getElementById("campo-porca_arruela_qtd").value + "|" + document.getElementById("campo-eletroduto_metros").value`)) === "6|2,5",
      "campos de número só aceitam números"
    );
    await preencher({ porca_arruela_qtd: "", eletroduto_metros: "" });
    await escolher("lampada_qtd", "2");
    await escolher("braco", "2500MM");
    await escolher("braco", "1000MM");
    await escolher("braco_qtd", "1");
    await escolher("luminaria", "LED");
    await escolher("luminaria", "LED"); // tocar de novo desmarca
    verificar((await avaliar(`document.querySelector('#campo-braco [aria-pressed="true"]').textContent`)) === "1000MM", "escolha pronta troca com um toque");
    verificar((await avaliar(`document.querySelectorAll('#campo-luminaria [aria-pressed="true"]').length`)) === 0, "tocar de novo desmarca a escolha");
    await printInteiro("03_formulario_preenchido_offline");
    await clicar("#salvar");
    await esperar(`document.getElementById("recado").textContent === "Salvo. Será enviado quando houver internet."`, "recado de salvo offline");
    verificar((await avaliar(`document.getElementById("campo-logradouro").value`)) === "", "formulário limpo depois de salvar");
    verificar((await avaliar(`document.getElementById("campo-lampada").value + document.querySelectorAll('[aria-pressed="true"]').length`)) === "0", "material limpo depois de salvar");
    verificar((await avaliar(`document.getElementById("campo-data").value`)) === (await hoje()), "data volta a ser hoje depois de salvar");
    await print("04_salvo_offline");
    await lancar({ logradouro: "Avenida Amilcar Pereira da Silva", bairro: "Piteiras", numero: "120" }, "Será enviado quando houver internet");
    verificar((await texto("conexao-fila")) === "2 aguardando", 'topo mostra "2 aguardando"');
    verificar((await texto("aba-contagem")) === "2", "aba Fila mostra 2");
    verificar(linhasDaPlanilha().length === 0, "nada chegou à planilha sem internet");

    // Foto reduzida para 1600 px antes de entrar na fila.
    const dimensoes = await avaliar(`import("./fila.js").then(async (m) => { const itens = await m.criarFila().listar();
      const ler = (b) => createImageBitmap(b).then((i) => [i.width, i.height, b.size]);
      return Promise.all([ler(itens[0].foto_antes), ler(itens[0].foto_depois)]); })`);
    verificar(dimensoes[0][0] === 1600 && dimensoes[0][1] === 1200, `foto deitada reduzida para 1600x1200 (${dimensoes[0]})`);
    verificar(dimensoes[1][0] === 1200 && dimensoes[1][1] === 1600, `foto em pé reduzida para 1200x1600 (${dimensoes[1]})`);

    await clicar("#aba-fila");
    await esperar(`!document.getElementById("tela-fila").hidden`, "tela da fila");
    verificar(await visivel("explicacao-offline"), "explica que envia quando a internet voltar");
    await print("05_fila_offline");

    // 4. Rascunho: foto escolhida e app recarregado antes de salvar.
    await clicar("#aba-novo");
    await escolherArquivo("#entrada-antes", fotoAntes);
    await esperar(`!document.querySelector("#foto-antes .foto-imagem").hidden`, "miniatura do rascunho");
    await preencher({ logradouro: "Rua do rascunho", reator: "RA250" });
    await escolher("reator_qtd", "3");
    await pausa(700);

    // 5. Servidor do app desligado: o app abre do cache do celular.
    await fecharApp();
    await cdp("Page.reload");
    await esperar(`document.readyState === "complete" && !!document.getElementById("campo-logradouro")`, "app abrir sem servidor");
    await esperar(`document.getElementById("campo-logradouro").value === "Rua do rascunho"`, "rascunho restaurado");
    verificar(!(await avaliar(`document.querySelector("#foto-antes .foto-imagem").hidden`)), "foto do rascunho restaurada");
    verificar(
      (await avaliar(`document.getElementById("campo-reator").value + "|" + document.querySelector('#campo-reator_qtd [aria-pressed="true"]')?.textContent + "|" + document.querySelector("#campo-reator_qtd .opcao").disabled`)) === "RA250|3|false",
      "material e quantidade do rascunho restaurados (quantidade liberada)"
    );
    verificar((await texto("conexao-fila")) === "2 aguardando", "fila continua com 2 depois de recarregar");
    await print("06_aberto_sem_servidor_com_rascunho");
    await preencher({ logradouro: "", reator: "" }); // limpa o rascunho: "Não usou" apaga a quantidade
    verificar(
      await avaliar(`document.querySelectorAll('#campo-reator_qtd [aria-pressed="true"]').length === 0 && document.querySelector("#campo-reator_qtd .opcao").disabled`),
      'rascunho: "Não usou" apaga a quantidade e bloqueia'
    );
    await ouvir(servidorApp, PORTA_APP);

    // 6. A internet volta: envia sozinho, na ordem.
    await semInternet(false);
    // Até 40 s: o recarregamento do começo do roteiro pode interromper o 1º envio do app com a trava
    // na mão, e aí a fila só anda quando ela vence (30 s, PRAZO_TRAVA_MS em envio.js), como no celular.
    await esperar(`document.getElementById("conexao-fila").textContent === "Tudo enviado"`, "envio automático ao voltar a internet", 40000);
    const linhas = linhasDaPlanilha();
    verificar(linhas.length === 2, `planilha recebeu 2 linhas (${linhas.length})`);
    verificar(celula(0, "Logradouro") === "Rua Barão de Vila Franca" && celula(1, "Logradouro") === "Avenida Amilcar Pereira da Silva", "ordem das linhas igual à ordem de registro");
    verificar(celula(0, "Nº") === "s/n", 'Nº "s/n" chegou como texto');
    verificar(/^https:\/\/drive\.google\.com\/open\?id=\S+, https:\/\/drive\.google\.com\/open\?id=\S+$/.test(celula(0, "Fotos (antes e depois)")), "links das fotos no formato do Forms");
    const dataServico = celula(0, "Data");
    // A planilha falsa roda em outro contexto do Node: instanceof Date não serve.
    verificar(Object.prototype.toString.call(dataServico) === "[object Date]" && dataServico.getDate() === new Date().getDate(), "data do serviço gravada como data");
    verificar(celula(0, "Lâmpada") === "LVS 150" && celula(0, "Lâmpada (QTD)") === 2, "lâmpada e quantidade gravadas (quantidade como número)");
    verificar(celula(0, "Cabo") === "COBRE 2,5MM2" && celula(0, "Cabo (metros)") === 1.5, "cabo e metros gravados");
    verificar(celula(0, "Reator") === "" && celula(0, "Reator (QTD)") === "", 'reator em "Não usou" sem quantidade');
    verificar(celula(0, "Braço") === "1000MM" && celula(0, "Braço (QTD)") === 1 && celula(0, "Luminária") === "", "braço com quantidade e luminária desmarcada");
    verificar(celula(1, "Lâmpada") === "" && celula(1, "Reator (QTD)") === "", "material do lançamento seguinte não herdou nada");
    const fotosNoDrive = planilha.pastaFotos.pastas[0].arquivos;
    verificar(fotosNoDrive.length === 4 && fotosNoDrive[0].bytes[0] === 0xff && fotosNoDrive[0].bytes[1] === 0xd8, "4 fotos JPEG gravadas no Drive");
    await clicar("#aba-fila");
    await esperar(`document.querySelectorAll("#lista-enviados .item").length === 2`, "2 enviados na lista");
    await print("07_fila_enviados");

    // 7. Planilha recusa (erro nos dados): fila para; corrigir e reenviar.
    modoPlanilha = "recusar";
    await clicar("#aba-novo");
    await lancar({ logradouro: "Rua Sem Bairro", bairro: "Centro", numero: "7" }, "A planilha recusou o lançamento. Veja o erro na fila.");
    await lancar({ logradouro: "Rua Que Espera", bairro: "Centro", numero: "8" }, "A fila está parada num lançamento com erro");
    await clicar("#aba-fila");
    await esperar(`!document.getElementById("aviso-parado").hidden`, "aviso de fila parada");
    verificar((await avaliar(`document.querySelector("#lista-aguardando .item--erro .item-situacao").textContent`)) === "Erro: Falta o bairro.", "item mostra o erro da planilha");
    verificar(await avaliar(`document.getElementById("enviar-agora").hidden`), '"Enviar agora" some com a fila parada');
    await printInteiro("08_fila_parada_por_erro");

    modoPlanilha = "normal";
    await clicarTexto("Corrigir");
    await esperar(`document.getElementById("titulo-novo").textContent === "Corrigir lançamento"`, "tela de correção");
    verificar((await avaliar(`document.getElementById("campo-logradouro").value`)) === "Rua Sem Bairro", "correção traz os dados do item");
    await printInteiro("09_corrigindo");
    await preencher({ bairro: "Barra do Furado" });
    await clicar("#salvar");
    await esperar(`document.getElementById("conexao-fila").textContent === "Tudo enviado"`, "correção e o seguinte enviados", 20000);
    const depoisDaCorrecao = linhasDaPlanilha();
    verificar(depoisDaCorrecao.length === 4 && celula(2, "Bairro") === "Barra do Furado" && celula(3, "Logradouro") === "Rua Que Espera", "corrigido entrou antes do que esperava");
    verificar(celula(2, "Reator") === "" && celula(2, "Reator (QTD)") === "", "o reator do rascunho limpo não foi junto");
    verificar((await avaliar(`document.getElementById("campo-logradouro").value`)) === "", "depois da correção o formulário volta ao rascunho/novo");

    // 8. Falha passageira: continua pendente, mostra a última tentativa.
    modoPlanilha = "ocupada";
    await clicar("#aba-novo");
    await lancar({ logradouro: "Rua Ocupada", bairro: "Centro", numero: "9" }, "O app tenta de novo sozinho");
    await clicar("#aba-fila");
    await esperar(`!!document.querySelector("#lista-aguardando .item-ultimo")`, "mensagem da última tentativa");
    verificar(await avaliar(`document.getElementById("aviso-parado").hidden`), "falha passageira não para a fila");
    await print("10_falha_passageira");

    // 9. Apagar com confirmação.
    await clicarTexto("Apagar");
    await esperar(`document.getElementById("dialogo").open`, "diálogo de confirmação");
    await print("11_confirmar_apagar");
    await clicar("#dialogo-sim");
    await esperar(`document.getElementById("conexao-fila").textContent === "Tudo enviado"`, "item apagado");
    modoPlanilha = "normal";
    await print("12_fila_vazia");

    // 10. App fechado no meio do envio (o Android tira o app da memória quando o técnico troca de
    // app): a planilha gravou, mas o celular não recebeu a resposta. Tem de se resolver sozinho.
    modoPlanilha = "lenta";
    const linhasAntes = linhasDaPlanilha().length;
    await clicar("#aba-novo");
    await escolherArquivo("#entrada-antes", fotoAntes);
    await escolherArquivo("#entrada-depois", fotoDepois);
    await esperar(`!document.querySelector("#foto-depois .foto-imagem").hidden`, "miniaturas");
    await preencher({ logradouro: "Rua Interrompida", bairro: "Centro", numero: "10" });
    await clicar("#salvar");
    await esperarAqui(() => linhasDaPlanilha().length === linhasAntes + 1, "planilha gravar antes de responder");
    await cdp("ServiceWorker.enable");
    await cdp("ServiceWorker.stopAllWorkers");
    await cdp("Page.reload");
    modoPlanilha = "normal";
    const inicioEspera = Date.now();
    await esperar(`document.readyState === "complete" && !!document.getElementById("conexao-fila")`, "app reaberto");
    await esperar(`document.getElementById("conexao-fila").textContent === "Tudo enviado"`, "lançamento interrompido vira enviado sozinho", 100000);
    console.log(`        (levou ${Math.round((Date.now() - inicioEspera) / 1000)} s)`);
    verificar(linhasDaPlanilha().length === linhasAntes + 1, "sem linha repetida na planilha");
    await clicar("#aba-fila");
    await print("12b_interrompido_enviado");

    // 11. Nova versão publicada: aviso para atualizar.
    extraNoSw = "\n// nova versão\n";
    await avaliar(`navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => true)`);
    await esperar(`!document.getElementById("aviso-atualizar").hidden`, "aviso de nova versão");
    await print("13_nova_versao");
    await clicar("#aviso-atualizar");
    await esperar(`document.readyState === "complete" && document.getElementById("aviso-atualizar").hidden && !!navigator.serviceWorker.controller`, "app recarregado na versão nova");

    verificar(errosNaPagina.length === 0, `sem erros no console${errosNaPagina.length ? ": " + errosNaPagina.join(" | ") : ""}`);
  } finally {
    try {
      ws && ws.close();
    } catch (e) {
      // já fechado
    }
    chrome.kill();
    servidorApp.close();
    conexoesApp.forEach((s) => s.destroy());
    servidorPlanilha.close();
  }
}

setTimeout(() => {
  console.error(`Passou de ${LIMITE_TOTAL_MS / 1000} s; parando.`);
  process.exit(2);
}, LIMITE_TOTAL_MS).unref();

principal()
  .catch((erro) => {
    console.error(erro);
    falhas.push(String(erro));
  })
  .finally(() => {
    console.log(`\nPrints em ${PASTA_PRINTS}`);
    console.log(falhas.length === 0 ? "Tudo certo." : `${falhas.length} falha(s).`);
    process.exit(falhas.length === 0 ? 0 : 1);
  });
