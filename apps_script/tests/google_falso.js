// Imitação mínima dos serviços do Google usados pelo script, para testar o fluxo no Node.
// Carrega os .gs num contexto isolado, como o Apps Script faz (todos no mesmo escopo global).
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const PASTA_SCRIPT = path.join(__dirname, "..");
const ARQUIVOS_GS = ["Logica.gs", "Codigo.gs", "Menu.gs"];

function iterador(itens) {
  let i = 0;
  return { hasNext: () => i < itens.length, next: () => itens[i++] };
}

let proximoId = 1;
const novoId = (prefixo) => `${prefixo}_${String(proximoId++).padStart(12, "0")}`; // tamanho de um código real

const MIME_PLANILHA = "application/vnd.google-apps.spreadsheet";
const NOME_ABA_PADRAO = "Lançamentos";

class Arquivo {
  constructor(nome, bytes, pasta, tipo) {
    this.id = novoId("arq");
    this.nome = nome;
    this.bytes = bytes;
    this.pastas = [pasta];
    this.lixeira = false;
    this.tipo = tipo || "application/octet-stream";
  }
  getId() { return this.id; }
  getName() { return this.nome; }
  getUrl() { return `https://docs.google.com/spreadsheets/d/${this.id}/edit`; }
  getMimeType() { return this.tipo; }
  isTrashed() { return this.lixeira; }
  getParents() { return iterador(this.pastas); }
  moveTo(destino) {
    this.pastas.forEach((pasta) => pasta.arquivos.splice(pasta.arquivos.indexOf(this), 1));
    destino.arquivos.push(this);
    this.pastas = [destino];
    return this;
  }
}

/** Uma planilha do Google: o arquivo no Drive e as abas. */
class Planilha {
  constructor(arquivo) {
    this.arquivo = arquivo;
    this.abas = [];
    this.fuso = "America/Sao_Paulo";
    arquivo.planilha = this;
  }
  getId() { return this.arquivo.id; }
  getName() { return this.arquivo.nome; }
  getUrl() { return this.arquivo.getUrl(); }
  getSpreadsheetTimeZone() { return this.fuso; }
  setSpreadsheetTimeZone(fuso) { this.fuso = fuso; }
  getSheets() { return this.abas.slice(); }
  getSheetByName(nome) { return this.abas.find((a) => a.nome === nome) || null; }
  // Seleção na planilha: ambiente.selecao = {aba: "Lançamentos", intervalos: [[linha inicial, linha final], ...]}
  getActiveSheet() { return this.getSheetByName(this.selecao ? this.selecao.aba : NOME_ABA_PADRAO) || this.abas[0]; }
  getActiveRangeList() {
    const aba = this.getActiveSheet();
    const intervalos = (this.selecao ? this.selecao.intervalos : []).map(([de, ate]) => new Intervalo(aba, de, 1, ate - de + 1, 1));
    return { getRanges: () => intervalos };
  }
  insertSheet(nome) { const aba = new Aba(nome); this.abas.push(aba); return aba; }
}

class Pasta {
  constructor(nome) {
    this.id = novoId("pasta");
    this.nome = nome;
    this.pastas = [];
    this.arquivos = [];
    this.lixeira = false;
  }
  getId() { return this.id; }
  getName() { return this.nome; }
  isTrashed() { return this.lixeira; }
  getFoldersByName(nome) { return iterador(this.pastas.filter((p) => p.nome === nome)); }
  getFilesByName(nome) { return iterador(this.arquivos.filter((a) => a.nome === nome)); }
  getFiles() { return iterador(this.arquivos.slice()); }
  createFolder(nome) {
    const pasta = new Pasta(nome);
    this.pastas.push(pasta);
    return pasta;
  }
  createFile(blob) {
    const arquivo = new Arquivo(blob.nome, blob.bytes, this, blob.tipo);
    this.arquivos.push(arquivo);
    return arquivo;
  }
}

class Intervalo {
  constructor(aba, linha, coluna, linhas, colunas) {
    Object.assign(this, { aba, linha, coluna, linhas: linhas || 1, colunas: colunas || 1 });
  }
  getValues() {
    const valores = [];
    for (let l = 0; l < this.linhas; l++) {
      const linha = this.aba.dados[this.linha - 1 + l] || [];
      const recorte = [];
      for (let c = 0; c < this.colunas; c++) {
        const v = linha[this.coluna - 1 + c];
        recorte.push(v === undefined ? "" : v);
      }
      valores.push(recorte);
    }
    return valores;
  }
  setValues(valores) {
    if (valores.length !== this.linhas || valores[0].length !== this.colunas) throw new Error("tamanho errado");
    valores.forEach((linha, l) => {
      const destino = (this.aba.dados[this.linha - 1 + l] = this.aba.dados[this.linha - 1 + l] || []);
      linha.forEach((v, c) => {
        const formato = this.aba.formatos[`${this.linha + l}:${this.coluna + c}`];
        // Como no Planilhas: texto em célula sem formato "@" que parece número vira número.
        destino[this.coluna - 1 + c] = formato !== "@" && typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
      });
    });
    return this;
  }
  getNumberFormats() {
    const formatos = [];
    for (let l = 0; l < this.linhas; l++) {
      const linha = [];
      for (let c = 0; c < this.colunas; c++) linha.push(this.aba.formatos[`${this.linha + l}:${this.coluna + c}`] || "General");
      formatos.push(linha);
    }
    return formatos;
  }
  setNumberFormats(formatos) {
    if (formatos.length !== this.linhas || formatos[0].length !== this.colunas) throw new Error("tamanho errado");
    formatos.forEach((linha, l) => linha.forEach((formato, c) => (this.aba.formatos[`${this.linha + l}:${this.coluna + c}`] = formato)));
    return this;
  }
  setNumberFormat(formato) {
    for (let l = 0; l < this.linhas; l++)
      for (let c = 0; c < this.colunas; c++) this.aba.formatos[`${this.linha + l}:${this.coluna + c}`] = formato;
    return this;
  }
  setValue(valor) { return this.setValues([[valor]]); }
  // Cor de fundo e do texto, por célula ("#000000"); sem cor = "#ffffff" e "#000000", como no Planilhas.
  // falharAoPintar (na aba): mensagem, ou função que devolve a mensagem ou "".
  setBackgrounds(cores) { return this.pintar("fundos", cores); }
  setFontColors(cores) { return this.pintar("coresTexto", cores); }
  getBackgrounds() { return this.cores("fundos", "#ffffff"); }
  getFontColors() { return this.cores("coresTexto", "#000000"); }
  pintar(onde, cores) {
    const falha = typeof this.aba.falharAoPintar === "function" ? this.aba.falharAoPintar() : this.aba.falharAoPintar;
    if (falha) throw new Error(falha);
    if (cores.length !== this.linhas || cores[0].length !== this.colunas) throw new Error("tamanho errado");
    cores.forEach((linha, l) => linha.forEach((cor, c) => {
      if (typeof cor !== "string" || !/^#[0-9a-f]{6}$/i.test(cor)) throw new Error(`cor inválida: ${cor}`);
      this.aba[onde][`${this.linha + l}:${this.coluna + c}`] = cor;
    }));
    return this;
  }
  cores(onde, padrao) {
    return Array.from({ length: this.linhas }, (_, l) =>
      Array.from({ length: this.colunas }, (_, c) => this.aba[onde][`${this.linha + l}:${this.coluna + c}`] || padrao)
    );
  }
  getLastRow() { return this.linha + this.linhas - 1; }
  setDataValidation(regra) {
    for (let l = 0; l < this.linhas; l++)
      for (let c = 0; c < this.colunas; c++) this.aba.validacoes[`${this.linha + l}:${this.coluna + c}`] = regra;
    return this;
  }
  clearDataValidations() {
    for (let l = 0; l < this.linhas; l++)
      for (let c = 0; c < this.colunas; c++) delete this.aba.validacoes[`${this.linha + l}:${this.coluna + c}`];
    return this;
  }
  setFontWeight() { return this; }
  setNote(nota) { this.aba.notas[`${this.linha}:${this.coluna}`] = nota; return this; }
  getRow() { return this.linha; }
  createTextFinder(texto) {
    const intervalo = this;
    return {
      matchEntireCell() { return this; },
      findNext() {
        const valores = intervalo.getValues();
        const l = valores.findIndex((linha) => linha.some((v) => String(v) === texto));
        return l < 0 ? null : new Intervalo(intervalo.aba, intervalo.linha + l, intervalo.coluna);
      },
    };
  }
}

class Aba {
  constructor(nome) {
    this.nome = nome;
    this.dados = [];
    this.formatos = {};
    this.maxLinhas = 1000; // como uma aba nova do Planilhas: 1000 linhas e 26 colunas (A a Z)
    this.maxColunas = 26;
    this.congeladas = 0;
    this.notas = {};
    this.larguras = {};
    this.validacoes = {};
    this.fundos = {};
    this.coresTexto = {};
  }
  getName() { return this.nome; }
  getLastRow() {
    for (let i = this.dados.length - 1; i >= 0; i--) {
      if ((this.dados[i] || []).some((v) => v !== "" && v !== undefined && v !== null)) return i + 1;
    }
    return 0;
  }
  getLastColumn() { return Math.max(0, ...this.dados.map((linha) => (linha || []).length)); }
  getMaxRows() { return this.maxLinhas; }
  getMaxColumns() { return this.maxColunas; }
  getRange(linha, coluna, linhas, colunas) {
    // Como no Planilhas: 0 linhas ou 0 colunas dá erro (sem o argumento, é 1).
    if (linhas === 0) throw new Error("The number of rows in the range must be at least 1.");
    if (colunas === 0) throw new Error("The number of columns in the range must be at least 1.");
    // Como no Planilhas: fora da grade dá erro, não cresce sozinho.
    if (linha + (linhas || 1) - 1 > this.maxLinhas || coluna + (colunas || 1) - 1 > this.maxColunas) {
      throw new Error("As coordenadas do intervalo estão fora das dimensões da planilha.");
    }
    return new Intervalo(this, linha, coluna, linhas, colunas);
  }
  setName(nome) { this.nome = nome; return this; }
  setFrozenRows(n) { this.congeladas = n; }
  setColumnWidth(coluna, largura) { this.larguras[coluna] = largura; }
  insertRowsAfter(_, n) { this.maxLinhas += n; }
  insertColumnsAfter(_, n) { this.maxColunas += n; }
  deleteRows(inicio, n) {
    // falharAoApagar: mensagem (toda exclusão falha) ou função (inicio, n) que devolve a mensagem ou "".
    const falha = typeof this.falharAoApagar === "function" ? this.falharAoApagar(inicio, n) : this.falharAoApagar;
    if (falha) throw new Error(falha);
    if (this.maxLinhas - n <= this.congeladas) throw new Error("Não é possível excluir todas as linhas não congeladas.");
    this.dados.splice(inicio - 1, n);
    // Os formatos, as cores, as caixas e as notas das linhas de baixo sobem junto, como no Planilhas.
    ["formatos", "fundos", "coresTexto", "validacoes", "notas"].forEach((onde) => {
      const novos = {};
      Object.keys(this[onde]).forEach((chave) => {
        const [linha, coluna] = chave.split(":").map(Number);
        if (linha < inicio) novos[chave] = this[onde][chave];
        else if (linha >= inicio + n) novos[`${linha - n}:${coluna}`] = this[onde][chave];
      });
      this[onde] = novos;
    });
    this.maxLinhas -= n;
  }
}

/** Monta o ambiente e devolve {global, ...} para os testes mexerem. */
function criarAmbiente(opcoes) {
  opcoes = opcoes || {};
  const raiz = new Pasta("Meu Drive");
  const pastaPlanilha = raiz.createFolder("Relatório");
  const pastaFotos = raiz.createFolder("Fotos");
  const arquivoPlanilha = pastaPlanilha.createFile({ nome: "Lançamentos (teste)", bytes: null, tipo: MIME_PLANILHA });
  const planilha = new Planilha(arquivoPlanilha);
  const abas = planilha.abas;
  const propriedades = {
    PASTA_FOTOS_ID: "PASTA_FOTOS_ID" in opcoes ? opcoes.PASTA_FOTOS_ID : pastaFotos.id,
    URL_GERADOR: "https://gerador.exemplo/",
    CHAVE_GERADOR: "chave-de-teste",
  };
  const propriedadesDocumento = {};
  const ambiente = {
    raiz, pastaPlanilha, pastaFotos, arquivoPlanilha, abas, propriedades, propriedadesDocumento,
    respostasUi: [], telas: [], menus: [], travaLivre: true, pedidosGerador: [],
    // Gerador falso: recebe (url, params) e devolve {status, texto}, ou lança erro (sem resposta).
    gerador: (url, params) => {
      if (!params || !params.method) return { status: 200, texto: JSON.stringify({ ok: true, servico: "relatorio" }) };
      throw new Error("pedido ao gerador sem resposta preparada no teste");
    },
  };

  const todasPastas = () => {
    const lista = [];
    const andar = (p) => { lista.push(p); p.pastas.forEach(andar); };
    andar(raiz);
    return lista;
  };

  const todosArquivos = () => todasPastas().flatMap((p) => p.arquivos);

  const Button = { OK: "OK", CANCEL: "CANCEL", YES: "YES", NO: "NO" };
  const ui = {
    Button,
    ButtonSet: { OK: "OK", OK_CANCEL: "OK_CANCEL", YES_NO: "YES_NO" },
    prompt(titulo, texto) {
      ambiente.telas.push({ tipo: "prompt", texto });
      const resposta = ambiente.respostasUi.shift();
      if (resposta === undefined) throw new Error(`pergunta sem resposta preparada: ${texto}`);
      return {
        getSelectedButton: () => (resposta === null ? Button.CANCEL : Button.OK),
        getResponseText: () => resposta || "",
      };
    },
    alert(titulo, texto, botoes) {
      ambiente.telas.push({ tipo: "alert", texto });
      if (botoes !== "YES_NO") return Button.OK;
      const resposta = ambiente.respostasUi.shift();
      return resposta === "sim" ? Button.YES : Button.NO;
    },
    showModalDialog(html, titulo) { ambiente.telas.push({ tipo: "dialogo", titulo, texto: html.conteudo, modelo: html.modelo }); },
    createMenu(nome) {
      const menu = { nome, itens: [] };
      ambiente.menus.push(menu);
      return {
        addItem(texto, funcao) { menu.itens.push([texto, funcao]); return this; },
        addSeparator() { menu.itens.push(["---"]); return this; },
        addToUi() {},
      };
    },
  };

  const contexto = {
    console: { log() {}, error() {} },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => planilha,
      // falharNoFlush: função que devolve a mensagem (o Planilhas às vezes só acusa o erro de uma escrita no flush) ou "".
      flush() {
        const falha = ambiente.falharNoFlush ? ambiente.falharNoFlush() : "";
        if (falha) throw new Error(falha);
      },
      getUi: () => ui,
      newDataValidation: () => ({ requireCheckbox() { this.tipo = "caixa"; return this; }, build() { return { tipo: this.tipo }; } }),
      // Como no Planilhas: a planilha nova nasce na raiz do Drive, com uma aba vazia.
      create(nome) {
        const nova = new Planilha(raiz.createFile({ nome, bytes: null, tipo: MIME_PLANILHA }));
        nova.fuso = "Etc/UTC";
        nova.insertSheet("Página1");
        return nova;
      },
      openById(id) {
        const arquivo = todosArquivos().find((a) => a.id === id && a.planilha);
        if (!arquivo) throw new Error("Planilha não encontrada");
        return arquivo.planilha;
      },
    },
    MimeType: { GOOGLE_SHEETS: MIME_PLANILHA },
    DriveApp: {
      getFolderById(id) {
        const pasta = todasPastas().find((p) => p.id === id);
        if (!pasta) throw new Error("Arquivo não encontrado");
        return pasta;
      },
      getFileById(id) {
        const arquivo = todosArquivos().find((a) => a.id === id);
        if (!arquivo) throw new Error("Arquivo não encontrado");
        return arquivo;
      },
      getRootFolder: () => raiz,
    },
    LockService: { getScriptLock: () => ({ tryLock: () => ambiente.travaLivre, releaseLock() {} }) },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (nome) => propriedades[nome] || null }),
      getDocumentProperties: () => ({
        getProperty: (nome) => (nome in propriedadesDocumento ? propriedadesDocumento[nome] : null),
        setProperty(nome, valor) { propriedadesDocumento[nome] = String(valor); return this; },
        deleteProperty(nome) { delete propriedadesDocumento[nome]; return this; },
      }),
    },
    UrlFetchApp: {
      fetch(url, params) {
        ambiente.pedidosGerador.push({ url, params });
        const resposta = ambiente.gerador(url, params);
        return { getResponseCode: () => resposta.status, getContentText: () => resposta.texto };
      },
    },
    ContentService: {
      MimeType: { JSON: "JSON" },
      createTextOutput: (texto) => ({ texto, setMimeType(tipo) { this.tipo = tipo; return this; } }),
    },
    Utilities: {
      base64Decode: (texto) => Buffer.from(texto, "base64"),
      base64Encode: (bytes) => Buffer.from(bytes.map((b) => b & 255)).toString("base64"),
      newBlob: (bytes, tipo, nome) => ({ bytes, tipo, nome }),
      DigestAlgorithm: { SHA_256: "sha256" },
      Charset: { UTF_8: "utf8" },
      // Como no Apps Script: bytes com sinal (-128 a 127).
      computeDigest: (algoritmo, texto, charset) => [...crypto.createHash(algoritmo).update(texto, charset).digest()].map((b) => (b > 127 ? b - 256 : b)),
      formatDate(data, fuso, formato) {
        const partes = {};
        new Intl.DateTimeFormat("en-GB", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
          .formatToParts(data)
          .forEach((parte) => (partes[parte.type] = parte.value));
        return formato.replace("dd", partes.day).replace("MM", partes.month).replace("yyyy", partes.year).replace("HH", partes.hour).replace("mm", partes.minute);
      },
    },
    HtmlService: {
      createHtmlOutput: (conteudo) => ({ conteudo, setWidth() { return this; }, setHeight() { return this; } }),
      // Modelo com "<?!= nome ?>": troca pelo valor que o script pôs no modelo.
      createTemplateFromFile(nome) {
        const modelo = {
          evaluate() {
            const html = fs.readFileSync(path.join(PASTA_SCRIPT, `${nome}.html`), "utf8");
            const conteudo = html.replace(/<\?!=\s*(\w+)\s*\?>/g, (_, chave) => String(modelo[chave]));
            return { conteudo, modelo, setWidth() { return this; }, setHeight() { return this; } };
          },
        };
        return modelo;
      },
    },
  };
  vm.createContext(contexto);
  ARQUIVOS_GS.forEach((nome) => {
    let codigo = fs.readFileSync(path.join(PASTA_SCRIPT, nome), "utf8");
    if (opcoes.campoExtra && nome === "Logica.gs") {
      // Simula alguém acrescentando uma linha à lista de campos.
      const fimDaLista = codigo.indexOf("];", codigo.indexOf("const CAMPOS = ["));
      codigo = codigo.slice(0, fimDaLista) + `  ${opcoes.campoExtra},\n` + codigo.slice(fimDaLista);
    }
    vm.runInContext(codigo, contexto, { filename: nome });
  });
  ambiente.global = contexto;
  ambiente.post = (corpo) => {
    const saida = contexto.doPost({ postData: { contents: typeof corpo === "string" ? corpo : JSON.stringify(corpo) } });
    assertJson(saida);
    return JSON.parse(saida.texto);
  };
  ambiente.aba = () => planilha.getSheetByName("Lançamentos");
  ambiente.planilha = planilha;
  ambiente.selecionar = (aba, intervalos) => (planilha.selecao = { aba, intervalos });
  // Planilha "Lançamentos Antigos" ao lado da principal (null se ainda não existe).
  ambiente.antigos = () => {
    const arquivo = pastaPlanilha.arquivos.find((a) => a.nome === "Lançamentos Antigos" && a.planilha);
    return arquivo ? arquivo.planilha : null;
  };
  return ambiente;
}

function assertJson(saida) {
  if (saida.tipo !== "JSON") throw new Error("a resposta não foi marcada como JSON");
}

module.exports = { criarAmbiente };
