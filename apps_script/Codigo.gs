// Recebe os lançamentos do app de campo: grava as fotos no Drive e uma linha na aba "Lançamentos".
// Configuração (Propriedades do script): PASTA_FOTOS_ID = código ou link da pasta das fotos.
// A lógica sem chamadas ao Google fica em Logica.gs.

const PROPRIEDADE_PASTA_FOTOS = "PASTA_FOTOS_ID";
const ESPERA_TRAVA_MS = 30 * 1000;

/** Teste de vida: abrir a URL do app da Web no navegador mostra {"ok": true, ...}. */
function doGet() {
  return responderJson({ ok: true, servico: "lancamentos" });
}

function doPost(e) {
  return responderJson(receberLancamento(e));
}

/**
 * Erros de dados (campo vazio, foto com defeito) voltam com temporario: false: o técnico corrige.
 * Falhas do Google ou da configuração voltam com temporario: true: o app tenta de novo sozinho.
 */
function receberLancamento(e) {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(ESPERA_TRAVA_MS)) {
    return respostaErro("A planilha está ocupada com outro envio. O app vai tentar de novo sozinho.", true);
  }
  try {
    const dados = lerCorpo(e);
    if (dados === null) {
      return respostaErro("O envio chegou incompleto. O app vai tentar de novo sozinho.", true);
    }
    if (!autorizado(dados)) {
      return respostaErro("Envio não autorizado. Avise o escritório.", false);
    }
    if (dados && typeof dados === "object" && dados.versao !== VERSAO_CONTRATO) {
      // Resolve-se atualizando o app ou o script, não corrigindo o lançamento: o app tenta de novo sozinho.
      return respostaErro(mensagemVersao(dados.versao), true);
    }
    const validacao = validarEnvio(dados);
    if (validacao.erros.length > 0) {
      return respostaErro(validacao.erros.join(" "), false);
    }
    return gravarLancamento(validacao.envio);
  } catch (erro) {
    console.error(erro && erro.stack ? erro.stack : erro);
    return respostaErro(`Não foi possível gravar agora: ${mensagemDe(erro)} O app vai tentar de novo sozinho.`, true);
  } finally {
    trava.releaseLock();
  }
}

/**
 * Ponto para uma checagem de acesso no futuro (por exemplo, comparar dados.codigo com uma
 * propriedade CODIGO_ENVIO). Hoje qualquer pessoa com o link envia, como no Forms.
 */
function autorizado(dados) {
  return true;
}

function gravarLancamento(envio) {
  const aba = obterAbaLancamentos();
  const cabecalho = lerCabecalho(aba);
  const posicoes = posicoesColunas(cabecalho);

  const existente = procurarId(aba, posicoes.indices.id + 1, envio.id);
  if (existente) {
    return { ok: true, id: envio.id, linha: existente, duplicado: true };
  }

  const subpasta = obterSubpasta(obterPastaFotos(), nomeSubpasta(envio.registradoEm));
  const idAntes = gravarFoto(subpasta, nomeArquivoFoto(envio.registradoEm, envio.id, "antes"), envio.fotoAntes);
  const idDepois = gravarFoto(subpasta, nomeArquivoFoto(envio.registradoEm, envio.id, "depois"), envio.fotoDepois);

  const numeroLinha = aba.getLastRow() + 1;
  garantirTamanho(aba, numeroLinha, cabecalho.length);
  Object.keys(posicoes.indices).forEach((chave) => {
    if (FORMATOS[chave]) aba.getRange(numeroLinha, posicoes.indices[chave] + 1).setNumberFormat(FORMATOS[chave]);
  });
  const linha = montarLinha(cabecalho, envio, idAntes, idDepois, new Date());
  aba.getRange(numeroLinha, 1, 1, linha.length).setValues([linha]);
  // As caixas "Reaproveitado" e "Foto de dia" da linha nova (as linhas vazias não têm: veja garantirCaixas).
  [posicoes.indices.reaproveitado, posicoes.indices.foto_de_dia].forEach((indice) =>
    aba.getRange(numeroLinha, indice + 1).setDataValidation(caixaDeMarcar())
  );
  SpreadsheetApp.flush();
  return { ok: true, id: envio.id, linha: numeroLinha, duplicado: false };
}

/** Devolve a aba "Lançamentos", criando-a com o cabeçalho se ainda não existir. */
function obterAbaLancamentos() {
  const planilha = SpreadsheetApp.getActiveSpreadsheet();
  const aba = planilha.getSheetByName(NOME_ABA) || planilha.insertSheet(NOME_ABA);
  if (aba.getLastRow() === 0) {
    garantirTamanho(aba, 1, CABECALHO.length);
    aba.getRange(1, 1, 1, CABECALHO.length).setValues([CABECALHO]).setFontWeight("bold");
    aba.setFrozenRows(1);
  }
  return aba;
}

/**
 * Cabeçalho da aba. Enquanto a aba não tem lançamentos, ele é refeito na ordem do código.
 * Depois, colunas que faltam (por exemplo, um campo novo) são criadas no fim.
 */
function lerCabecalho(aba) {
  const cabecalho = aba.getRange(1, 1, 1, Math.max(1, aba.getLastColumn())).getValues()[0]; // aba vazia: 0 colunas
  if (aba.getLastRow() < PRIMEIRA_LINHA_DADOS) {
    const arrumado = cabecalhoArrumado(cabecalho);
    if (arrumado.join("\n") === cabecalho.join("\n")) return cabecalho;
    const largura = Math.max(arrumado.length, cabecalho.length);
    const linha = arrumado.concat(new Array(largura - arrumado.length).fill(""));
    garantirTamanho(aba, 1, largura);
    aba.getRange(1, 1, 1, largura).setValues([linha]).setFontWeight("bold");
    aba.setFrozenRows(1);
    return arrumado;
  }
  const faltando = posicoesColunas(cabecalho).faltando;
  if (faltando.length === 0) return cabecalho;
  garantirTamanho(aba, 1, cabecalho.length + faltando.length);
  aba.getRange(1, cabecalho.length + 1, 1, faltando.length).setValues([faltando]).setFontWeight("bold");
  return cabecalho.concat(faltando);
}

/**
 * O Planilhas não deixa escrever fora da grade (aba nova: 1000 linhas, colunas A a Z).
 * Acrescenta as colunas do cabeçalho e as linhas que o "Fechar mês" apagou.
 */
function garantirTamanho(aba, linhas, colunas) {
  if (aba.getMaxRows() < linhas) aba.insertRowsAfter(aba.getMaxRows(), linhas - aba.getMaxRows());
  if (aba.getMaxColumns() < colunas) aba.insertColumnsAfter(aba.getMaxColumns(), colunas - aba.getMaxColumns());
}

/** Número da linha que já tem esse ID, ou 0. */
function procurarId(aba, coluna, id) {
  const ultima = aba.getLastRow();
  if (ultima < PRIMEIRA_LINHA_DADOS) return 0;
  const achado = aba
    .getRange(PRIMEIRA_LINHA_DADOS, coluna, ultima - PRIMEIRA_LINHA_DADOS + 1, 1)
    .createTextFinder(id)
    .matchEntireCell(true)
    .findNext();
  return achado ? achado.getRow() : 0;
}

function obterPastaFotos() {
  const configurado = PropertiesService.getScriptProperties().getProperty(PROPRIEDADE_PASTA_FOTOS);
  const id = extrairIdDrive(configurado);
  if (!id) {
    throw new Error(`falta configurar a pasta das fotos (${PROPRIEDADE_PASTA_FOTOS} nas Propriedades do script). Avise o escritório.`);
  }
  let pasta;
  try {
    pasta = DriveApp.getFolderById(id);
    pasta.getName(); // confirma o acesso
  } catch (erro) {
    throw new Error(`a pasta das fotos (${PROPRIEDADE_PASTA_FOTOS}) não foi encontrada ou o dono do script não tem acesso a ela. Avise o escritório.`);
  }
  if (pasta.isTrashed()) {
    throw new Error("a pasta das fotos está na lixeira do Drive. Avise o escritório.");
  }
  return pasta;
}

function obterSubpasta(pai, nome) {
  const encontradas = pai.getFoldersByName(nome);
  while (encontradas.hasNext()) {
    const pasta = encontradas.next();
    if (!pasta.isTrashed()) return pasta;
  }
  return pai.createFolder(nome);
}

/** Grava a foto e devolve o ID do arquivo. Se um envio anterior já gravou, reaproveita. */
function gravarFoto(pasta, nome, base64) {
  const encontrados = pasta.getFilesByName(nome);
  while (encontrados.hasNext()) {
    const arquivo = encontrados.next();
    if (!arquivo.isTrashed()) return arquivo.getId();
  }
  const blob = Utilities.newBlob(Utilities.base64Decode(base64), "image/jpeg", nome);
  return pasta.createFile(blob).getId();
}

function lerCorpo(e) {
  if (!e || !e.postData || typeof e.postData.contents !== "string") return null;
  try {
    return JSON.parse(e.postData.contents);
  } catch (erro) {
    return null;
  }
}

function responderJson(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}

function mensagemDe(erro) {
  const texto = erro && erro.message ? erro.message : String(erro);
  return /[.!?]$/.test(texto) ? texto : texto + ".";
}

/**
 * Rode pelo editor (Executar > testarConfiguracao) depois de colar o código: pede as permissões
 * do Google e confere a pasta das fotos, as abas e o gerador. O resultado aparece no "Registro de execução".
 */
function testarConfiguracao() {
  const pasta = obterPastaFotos();
  const aba = obterAbaLancamentos();
  garantirCaixas(aba); // também confere o cabeçalho
  const configuracoes = lerAbaConfiguracoes(SpreadsheetApp.getActiveSpreadsheet()); // cria a aba se faltar
  if (configuracoes.erro) throw new Error(configuracoes.erro);
  const gerador = lerConfiguracaoGerador();
  if (gerador.erro) throw new Error(gerador.erro);
  testarGerador(gerador.url);
  console.log(
    `Tudo certo. Pasta das fotos: "${pasta.getName()}". Aba "${NOME_ABA}" com ${aba.getLastRow() - 1} lançamento(s). ` +
      `Aba "${NOME_ABA_CONFIGURACOES}": ${resumoConfiguracoes(configuracoes.valor, null, null)} Gerador respondendo.`
  );
}

/** Teste de vida do gerador (GET /, sem código secreto). */
function testarGerador(url) {
  let resposta;
  try {
    resposta = UrlFetchApp.fetch(urlGerador(url, ""), { muteHttpExceptions: true });
  } catch (erro) {
    throw new Error(`o gerador (${PROPRIEDADE_URL_GERADOR}) não respondeu: ${mensagemDe(erro)}`);
  }
  let corpo = null;
  try {
    corpo = JSON.parse(resposta.getContentText());
  } catch (erro) {
    corpo = null;
  }
  if (resposta.getResponseCode() !== 200 || !corpo || corpo.servico !== "relatorio") {
    throw new Error(
      `o endereço em ${PROPRIEDADE_URL_GERADOR} não é o do gerador (respondeu ${resposta.getResponseCode()}). ` +
        "Confira a URL em docs/lancamento_offline/servidor_gerador.md."
    );
  }
}
