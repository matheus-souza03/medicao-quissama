// A janela do "Fechar mês" (Janela.html) com um navegador mínimo imitado: roda o JavaScript da página,
// ligado ao script imitado (tests/google_falso.js) pelo google.script.run.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { criarAmbiente } = require("./google_falso.js");

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");

function ambienteCom(linhas) {
  const ambiente = criarAmbiente();
  for (let n = 1; n <= linhas; n++) {
    ambiente.post({
      versao: 2, id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, registrado_em: "2026-10-30T14:05:00-03:00",
      logradouro: `Rua ${n}`, bairro: "Centro", numero: String(n), data: "2026-10-30",
      foto_antes: { tipo: "image/jpeg", base64: JPEG }, foto_depois: { tipo: "image/jpeg", base64: JPEG },
    });
  }
  ambiente.gerador = (url, params) => {
    if (!params || !params.method) return { status: 200, texto: '{"ok": true, "servico": "relatorio"}' };
    const pedido = JSON.parse(params.payload);
    return {
      status: 200,
      texto: JSON.stringify({
        ok: true, nome_arquivo: pedido.nome_arquivo, docx_base64: "UEs=", registros_usados: pedido.ate_linha - 1,
        primeira_linha: 2, ultima_linha_usada: pedido.ate_linha, sobra: null, ocorrencias: [], periodo: "27/09/2026 a 26/10/2026",
      }),
    };
  };
  return ambiente;
}

/** Abre a janela e roda a página num "navegador" com só o que ela usa. */
function abrirJanela(ambiente) {
  ambiente.global.abrirFechamento();
  const html = ambiente.telas.at(-1).texto;
  const elementos = {};
  for (const [, tag, atributos] of html.matchAll(/<(\w+)([^>]*\sid="[^"]+"[^>]*)>/g)) {
    const id = /\sid="([^"]+)"/.exec(atributos)[1];
    elementos[id] = {
      id, tag, value: "", textContent: "", href: "", disabled: false, hidden: /\shidden(\s|>|$)/.test(atributos + ">"),
      atributos: {}, ouvintes: {}, filhos: [],
      setAttribute(nome, valor) { this.atributos[nome] = valor; },
      addEventListener(evento, funcao) { this.ouvintes[evento] = funcao; },
      focus() { pagina.foco = this.id; },
      appendChild(filho) { this.filhos.push(filho); },
    };
  }
  // textContent = "" também limpa os filhos (como no navegador)
  Object.values(elementos).forEach((el) => {
    let texto = "";
    Object.defineProperty(el, "textContent", { get: () => texto, set: (v) => { texto = String(v); el.filhos = []; } });
  });
  const botoesFechar = [...html.matchAll(/<button[^>]*data-fechar[^>]*>/g)].map(() => ({ addEventListener(e, f) { this.clique = f; } }));
  const chamadas = [];
  const pagina = { elementos, chamadas, fechada: false, foco: null, botoesFechar };
  const runner = () => {
    const chamada = {};
    const proxy = new Proxy({}, {
      get(_, nome) {
        if (nome === "withSuccessHandler") return (f) => ((chamada.sucesso = f), proxy);
        if (nome === "withFailureHandler") return (f) => ((chamada.falha = f), proxy);
        return (...args) => { chamada.funcao = nome; chamada.args = args; chamadas.push(chamada); };
      },
    });
    return proxy;
  };
  const contexto = {
    document: {
      getElementById: (id) => elementos[id],
      createElement: () => ({ textContent: "" }),
      querySelectorAll: () => botoesFechar,
    },
    google: { script: { get run() { return runner(); }, host: { close: () => (pagina.fechada = true) } } },
    setInterval: () => 1, clearInterval: () => {}, Date, JSON, String, Math, Array, Boolean, Object,
  };
  vm.runInNewContext(/<script>([\s\S]*)<\/script>/.exec(html)[1], contexto);
  /** Roda no script imitado a função que a página chamou e devolve a resposta à página. */
  pagina.responder = () => {
    const chamada = chamadas.at(-1);
    chamada.sucesso(JSON.parse(JSON.stringify(ambiente.global[chamada.funcao](...chamada.args))));
  };
  pagina.telaVisivel = () => ["formulario", "gerando", "pronto", "erro", "fechado"].filter((t) => !elementos[`tela-${t}`].hidden);
  pagina.enviar = () => elementos.formulario.ouvintes.submit({ preventDefault() {} });
  return pagina;
}

test("janela: sugestões, resumo da aba Configurações e erro no campo sem chamar o script", () => {
  const ambiente = ambienteCom(2);
  ambiente.propriedadesDocumento.ULTIMO_FECHAMENTO = JSON.stringify({ data_final: "26/09/2026", nome: "RFM56" });
  ambiente.global.obterAbaConfiguracoes(ambiente.planilha).dados.push(["12/06", "20/10/2026", ""]);
  const pagina = abrirJanela(ambiente);
  const { elementos } = pagina;
  assert.deepEqual([elementos.data_inicial.value, elementos.data_final.value, elementos.nome_arquivo.value], ["27/09/2026", "26/10/2026", "RFM57"]);
  assert.equal(
    elementos.configuracoes.textContent,
    "Feriados municipais: 12/06. Outros dias sem expediente no período: 20/10/2026. Dias com expediente no período: nenhum. " +
      "Para mudar, edite a aba Configurações."
  );
  assert.equal(elementos.gerar.disabled, false);
  assert.equal(pagina.foco, "gerar");

  elementos.data_final.value = "20/09/2026";
  elementos.data_final.ouvintes.input();
  assert.match(elementos.configuracoes.textContent, /Outros dias sem expediente: 20\/10\/2026\./); // datas inválidas: mostra todos
  pagina.enviar();
  assert.match(elementos["erro-data_final"].textContent, /antes da inicial/);
  assert.equal(elementos.data_final.atributos["aria-invalid"], "true");
  assert.equal(pagina.chamadas.length, 0);
  assert.deepEqual(pagina.telaVisivel(), ["formulario"]);
});

test("janela: gerar, ver o relatório pronto e fechar o mês", () => {
  const ambiente = ambienteCom(3);
  const pagina = abrirJanela(ambiente);
  const { elementos } = pagina;
  elementos.data_inicial.value = "27/09/2026";
  elementos.data_final.value = "26/10/2026";
  elementos.nome_arquivo.value = "RFM57";
  pagina.enviar();
  assert.deepEqual(pagina.telaVisivel(), ["gerando"]);
  assert.equal(pagina.chamadas.at(-1).funcao, "gerarRelatorio");

  pagina.responder();
  assert.deepEqual(pagina.telaVisivel(), ["pronto"]);
  assert.equal(elementos["titulo-pronto"].textContent, "Relatório pronto: RFM57.docx");
  assert.equal(elementos["pasta-relatorio"].textContent, "Salvo na pasta Relatórios/RFM57.");
  assert.match(elementos.baixar.href, /^https:\/\/drive\.google\.com\/uc\?export=download&id=/);
  assert.deepEqual(elementos.ocorrencias.filhos.map((f) => f.textContent), ["Nenhuma ocorrência: todas as fotos foram inseridas."]);
  assert.ok(elementos.corte.filhos.some((f) => /"Lançamentos Antigos": linhas 2 a 4 \(3 linhas\)\.$/.test(f.textContent)));
  assert.match(elementos.lembrete.textContent, /fila vazia/);
  assert.equal(elementos["fechar-mes"].hidden, false);

  elementos["fechar-mes"].ouvintes.click();
  assert.equal(elementos["fechar-mes"].disabled, true); // não fecha duas vezes
  assert.equal(elementos["agora-nao"].disabled, true);
  pagina.responder();
  assert.deepEqual(pagina.telaVisivel(), ["fechado"]);
  assert.match(elementos["texto-conclusao"].textContent, /3 linha\(s\) foram para a planilha "Lançamentos Antigos"/);
  assert.equal(elementos["linhas-antigos"].textContent, "Lá elas estão nas linhas 2 a 4.");
  assert.equal(elementos["abrir-antigos"].textContent, 'Abrir a planilha "Lançamentos Antigos"');
  assert.equal(elementos["abrir-antigos"].href, ambiente.antigos().getUrl());
  assert.equal(
    elementos["texto-relatorio"].textContent,
    'A planilha "RFM57 - lançamentos", na pasta "Relatórios/RFM57", tem os 3 lançamentos do relatório.'
  );
  assert.equal(elementos["abrir-relatorio"].textContent, 'Abrir a planilha "RFM57 - lançamentos"');
  assert.match(elementos["abrir-relatorio"].href, /^https:\/\/docs\.google\.com\/spreadsheets\/d\//);
  assert.equal(elementos["abrir-relatorio"].hidden, false);
  assert.equal(ambiente.aba().getLastRow(), 1);
});

test("janela: Agora não fecha sem apagar; planilha mudou volta para gerar de novo", () => {
  const ambiente = ambienteCom(2);
  const pagina = abrirJanela(ambiente);
  Object.assign(pagina.elementos.data_inicial, { value: "27/09/2026" });
  Object.assign(pagina.elementos.data_final, { value: "26/10/2026" });
  Object.assign(pagina.elementos.nome_arquivo, { value: "RFM57" });
  pagina.enviar();
  pagina.responder();
  pagina.elementos["agora-nao"].ouvintes.click();
  assert.equal(pagina.fechada, true);
  assert.equal(ambiente.aba().getLastRow(), 3);

  ambiente.aba().dados[1][1] = "Rua 1 corrigida";
  pagina.elementos["fechar-mes"].ouvintes.click();
  pagina.responder();
  assert.deepEqual(pagina.telaVisivel(), ["erro"]);
  assert.match(pagina.elementos["mensagem-erro"].textContent, /A planilha mudou/);
  pagina.elementos.voltar.ouvintes.click();
  assert.deepEqual(pagina.telaVisivel(), ["formulario"]);
});

test("janela: gerador não configurado ou com erro", () => {
  const ambiente = ambienteCom(2);
  ambiente.propriedades.CHAVE_GERADOR = "";
  const semGerador = abrirJanela(ambiente);
  assert.equal(semGerador.elementos.gerar.disabled, true);
  assert.match(semGerador.elementos["falta-configurar"].textContent, /falta preencher CHAVE_GERADOR/);

  ambiente.propriedades.CHAVE_GERADOR = "chave";
  ambiente.gerador = () => ({ status: 403, texto: '{"ok": false, "erro": "Acesso negado."}' });
  const pagina = abrirJanela(ambiente);
  Object.assign(pagina.elementos.data_inicial, { value: "27/09/2026" });
  Object.assign(pagina.elementos.data_final, { value: "26/10/2026" });
  Object.assign(pagina.elementos.nome_arquivo, { value: "RFM57" });
  pagina.enviar();
  pagina.responder();
  assert.deepEqual(pagina.telaVisivel(), ["erro"]);
  assert.match(pagina.elementos["mensagem-erro"].textContent, /código secreto do gerador não confere/);
});
