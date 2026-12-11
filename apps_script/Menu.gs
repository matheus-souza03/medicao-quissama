// Menu "Relatório":
//   Fechar mês: janela que chama o gerador na nuvem, salva o .docx numa pasta própria dentro de
//     "Relatórios" (com o nome digitado) e, se a pessoa confirmar, passa as linhas usadas no relatório
//     para a planilha "Lançamentos Antigos" e cria, na pasta do relatório, a planilha "<nome> - lançamentos"
//     só com as linhas que entraram nele.
//   Marcar linhas selecionadas como reaproveitadas: para lançamentos antigos colados de novo na aba.
// Cada linha fica num lugar só: as usadas vão para o fim da planilha "Lançamentos Antigos" (ao lado
// desta, criada no primeiro fechamento); as que sobram ficam só aqui e sobem para o começo da aba,
// porque o gerador sempre começa pela linha 2. As registradas à noite ("Carimbo de data/hora" fora das
// 5:45–18:15; o gerador diz quais) não entram no relatório e vão direto para lá, de qualquer linha,
// com a célula das fotos em preto.
// Linhas reaproveitadas (caixa "Reaproveitado" marcada, ou já presentes em "Lançamentos Antigos")
// também saem da aba, mas não são acrescentadas lá de novo.
// Configuração (Propriedades do script): URL_GERADOR e CHAVE_GERADOR. Veja o LEIA-ME.

const PROPRIEDADE_URL_GERADOR = "URL_GERADOR";
const PROPRIEDADE_CHAVE_GERADOR = "CHAVE_GERADOR";
const PROPRIEDADE_PENDENTE = "FECHAMENTO_PENDENTE"; // Propriedades do documento: relatório gerado, à espera do "Fechar o mês"
const PROPRIEDADE_ULTIMO = "ULTIMO_FECHAMENTO"; // Propriedades do documento: base das sugestões da janela
const MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
// Célula das fotos dos lançamentos registrados à noite, em "Lançamentos Antigos" (texto branco: o link continua legível).
const FUNDO_FOTO_NOTURNA = "#000000";
const TEXTO_FOTO_NOTURNA = "#ffffff";
const FUNDO_FOTO = "#ffffff";
const TEXTO_FOTO = "#000000";
const NOTA_FOTO_DE_DIA =
  "Marque se o lançamento foi registrado fora das 5:45 às 18:15, mas as fotos têm luz do dia (dias de verão): " +
  'ele entra no relatório. Sem a marca, fica fora e vai para "Lançamentos Antigos".';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Relatório")
    .addItem("Fechar mês", "abrirFechamento")
    .addItem("Marcar linhas selecionadas como reaproveitadas", "marcarLinhasReaproveitadas")
    .addToUi();
  try {
    const aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOME_ABA);
    if (aba) garantirCaixas(aba);
  } catch (erro) {
    console.error(erro && erro.stack ? erro.stack : erro); // o menu aparece mesmo assim
  }
}

// ---------- Lançamentos reaproveitados ----------

/**
 * Menu "Marcar linhas selecionadas como reaproveitadas": para lançamentos trazidos de "Lançamentos
 * Antigos" ou da planilha antiga do Forms. Marca a caixa "Reaproveitado" das linhas selecionadas.
 */
function marcarLinhasReaproveitadas() {
  const ui = SpreadsheetApp.getUi();
  const titulo = "Lançamentos reaproveitados";
  const planilha = SpreadsheetApp.getActiveSpreadsheet();
  const aba = planilha.getSheetByName(NOME_ABA);
  if (!aba || planilha.getActiveSheet().getName() !== NOME_ABA) {
    ui.alert(titulo, `Selecione as linhas na aba "${NOME_ABA}" e use o menu de novo.`, ui.ButtonSet.OK);
    return;
  }
  const coluna = garantirCaixas(aba).reaproveitado;
  const ultima = aba.getLastRow();
  const linhas = [];
  planilha
    .getActiveRangeList()
    .getRanges()
    .forEach((intervalo) => {
      for (let linha = Math.max(PRIMEIRA_LINHA_DADOS, intervalo.getRow()); linha <= Math.min(intervalo.getLastRow(), ultima); linha++) {
        if (linhas.indexOf(linha) < 0) linhas.push(linha);
      }
    });
  if (linhas.length === 0) {
    ui.alert(titulo, "Selecione uma ou mais linhas com lançamentos (a partir da linha 2) e use o menu de novo.", ui.ButtonSet.OK);
    return;
  }
  linhas.sort((a, b) => a - b).forEach((linha) => aba.getRange(linha, coluna).setValue(true));
  ui.alert(
    titulo,
    `Marcada(s) como reaproveitada(s): ${descreverLinhas(linhas)}.\n\n` +
      `No "Fechar mês", se entrarem no relatório, elas saem desta aba, mas não são acrescentadas de novo em ` +
      `"${NOME_PLANILHA_ANTIGOS}". Para desmarcar, clique na caixa da coluna "${COLUNAS.reaproveitado}".`,
    ui.ButtonSet.OK
  );
}

/**
 * Garante as colunas "Reaproveitado" e "Foto de dia", com caixas de marcar só nas linhas com lançamentos
 * (as que chegam do app ganham as caixas em gravarLancamento). As linhas vazias abaixo ficam sem caixa:
 * um clique nelas deixaria FALSO na célula, a linha passaria a contar como preenchida e o próximo envio
 * iria para baixo dela. Devolve o número de cada coluna.
 */
function garantirCaixas(aba) {
  const cabecalho = lerCabecalho(aba); // cria as colunas se faltarem
  const indices = posicoesColunas(cabecalho).indices;
  const colunas = { reaproveitado: indices.reaproveitado + 1, foto_de_dia: indices.foto_de_dia + 1 };
  const ultima = Math.max(aba.getLastRow(), PRIMEIRA_LINHA_DADOS - 1);
  [colunas.reaproveitado, colunas.foto_de_dia].forEach((coluna) => {
    if (ultima >= PRIMEIRA_LINHA_DADOS) {
      aba.getRange(PRIMEIRA_LINHA_DADOS, coluna, ultima - PRIMEIRA_LINHA_DADOS + 1, 1).setDataValidation(caixaDeMarcar());
    }
    if (aba.getMaxRows() > ultima) aba.getRange(ultima + 1, coluna, aba.getMaxRows() - ultima, 1).clearDataValidations();
  });
  aba.getRange(1, colunas.foto_de_dia).setNote(NOTA_FOTO_DE_DIA);
  return colunas;
}

/** Caixa de marcar (validação de dados): não muda os valores das células. */
function caixaDeMarcar() {
  return SpreadsheetApp.newDataValidation().requireCheckbox().build();
}

/** Para cada linha, se é reaproveitada: caixa marcada, ou mesmo ID ou mesmas fotos já em "Lançamentos Antigos". */
function reaproveitadasNasLinhas(planilha, cabecalho, linhas) {
  const arquivados = { ids: [], fotos: [] };
  const antigos = obterPlanilhaAntigos(planilha, false);
  const abaAntigos = antigos && antigos.getSheetByName(NOME_ABA);
  if (abaAntigos && abaAntigos.getLastRow() >= PRIMEIRA_LINHA_DADOS) {
    const todas = abaAntigos.getRange(1, 1, abaAntigos.getLastRow(), abaAntigos.getLastColumn()).getValues();
    const indices = posicoesColunas(todas[0]).indices;
    todas.slice(1).forEach((linha) => {
      if (indices.id !== undefined) arquivados.ids.push(linha[indices.id]);
      if (indices.fotos !== undefined) arquivados.fotos.push(linha[indices.fotos]);
    });
  }
  return marcarReaproveitadas(linhas, posicoesColunas(cabecalho).indices, arquivados);
}

function contarVerdadeiros(lista) {
  return lista.filter(Boolean).length;
}

// ---------- Fechar mês com o gerador (janela) ----------

function abrirFechamento() {
  const aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOME_ABA);
  if (aba) garantirCaixas(aba);
  const modelo = HtmlService.createTemplateFromFile("Janela");
  modelo.dados = jsonParaScript(dadosDaJanela());
  modelo.codigo = scriptDaJanela().replace(/<\/script/gi, "<\\/script");
  SpreadsheetApp.getUi().showModalDialog(modelo.evaluate().setWidth(600).setHeight(720), "Fechar mês");
}

/** O que a janela precisa para abrir: sugestões, a aba "Configurações" e o que falta configurar. */
function dadosDaJanela() {
  const planilha = SpreadsheetApp.getActiveSpreadsheet();
  const configuracoes = lerAbaConfiguracoes(planilha);
  const gerador = lerConfiguracaoGerador();
  return {
    sugestao: sugestoes(lerPropriedadeJson(PROPRIEDADE_ULTIMO)),
    configuracoes: configuracoes.valor || null,
    erroConfiguracoes: configuracoes.erro || "",
    faltaConfigurar: gerador.erro || "",
  };
}

/** Chamada pela janela (google.script.run). Sempre devolve {ok: true, ...} ou {ok: false, erro}. */
function gerarRelatorio(dados) {
  try {
    return gerarRelatorioOuErro(dados);
  } catch (erro) {
    console.error(erro && erro.stack ? erro.stack : erro);
    return { ok: false, erro: `Não foi possível gerar o relatório: ${mensagemDe(erro)}` };
  }
}

function gerarRelatorioOuErro(dados) {
  const janela = validarJanela(dados);
  if (janela.erro) return { ok: false, erro: janela.erro, campo: janela.campo };
  const planilha = SpreadsheetApp.getActiveSpreadsheet();
  const configuracoes = lerAbaConfiguracoes(planilha);
  if (configuracoes.erro) return { ok: false, erro: configuracoes.erro };
  const gerador = lerConfiguracaoGerador();
  if (gerador.erro) return { ok: false, erro: gerador.erro };

  const aba = planilha.getSheetByName(NOME_ABA);
  if (!aba || aba.getLastRow() < PRIMEIRA_LINHA_DADOS) {
    return { ok: false, erro: `A aba "${NOME_ABA}" não tem lançamentos. Não há o que colocar no relatório.` };
  }
  // Fotografia da aba antes de gerar: a mesma faixa que o gerador lê (até ate_linha) e que o hash protege.
  const ateLinha = aba.getLastRow();
  const valores = lerLinhas(aba, ateLinha);
  const cabecalho = lerLinhaDoCabecalho(aba);

  const pedido = montarPedidoGerador(planilha.getId(), ateLinha, janela.valor, configuracoes.valor);
  const resposta = chamarGerador(gerador, pedido, ateLinha);
  if (!resposta.ok) return resposta;
  const resultado = resposta.resultado;

  const pasta = pastaDoRelatorio(planilha, resultado.nome_arquivo);
  const base = nomeLivre(resultado.nome_arquivo, nomesNaPasta(pasta));
  const docx = pasta.createFile(Utilities.newBlob(Utilities.base64Decode(resultado.docx_base64), MIME_DOCX, `${base}.docx`));
  if (resultado.ocorrencias.length > 0) {
    const geradoEm = Utilities.formatDate(new Date(), planilha.getSpreadsheetTimeZone(), "dd/MM/yyyy HH:mm");
    const texto = textoOcorrencias(docx.getName(), planilha.getName(), geradoEm, resultado.ocorrencias);
    pasta.createFile(Utilities.newBlob(texto, "text/plain", nomeOcorrencias(base)));
  }

  const ultimaUsada = resultado.ultima_linha_usada;
  // Lançamentos que chegaram durante a geração ficam; os registrados à noite saem, de qualquer linha.
  const plano = planoFechamento(ultimaUsada, aba.getLastRow(), resultado.fora_do_horario);

  const saem = plano.saem.map((linha) => valores[linha - PRIMEIRA_LINHA_DADOS]);
  const marcas = reaproveitadasNasLinhas(planilha, cabecalho, saem);
  const reaproveitadas = contarVerdadeiros(marcas);
  // Registradas à noite e reaproveitadas: só saem da aba (não vão de novo para "Lançamentos Antigos").
  const noturnasReaproveitadas = plano.saem.filter((linha, i) => marcas[i] && plano.noturnas.indexOf(linha) >= 0);
  if (plano.apagadas > 0) {
    salvarPropriedadeJson(PROPRIEDADE_PENDENTE, {
      ultima_linha_usada: ultimaUsada,
      noturnas: plano.noturnas,
      hash: calcularHash(saem, cabecalho),
      data_inicial: formatarData(janela.valor.inicio, "/"),
      data_final: formatarData(janela.valor.fim, "/"),
      nome: base,
      docx_id: docx.getId(),
      pasta_id: pasta.getId(),
      pasta_nome: pasta.getName(),
      gerado_em: Date.now(),
    });
  } else {
    PropertiesService.getDocumentProperties().deleteProperty(PROPRIEDADE_PENDENTE);
  }

  const tela = telaPronta(resultado, docx.getName(), plano, aba.getLastRow() - ateLinha, reaproveitadas, noturnasReaproveitadas);
  tela.pasta = `${NOME_PASTA_RELATORIOS}/${pasta.getName()}`;
  return {
    ok: true,
    tela: tela,
    baixar: `https://drive.google.com/uc?export=download&id=${docx.getId()}`,
    abrir: docx.getUrl(),
  };
}

/** POST ao gerador. Sem resposta (fora do ar, ou passou do limite de ~60 s do UrlFetchApp): mensagem pronta. */
function chamarGerador(gerador, pedido, ateLinha) {
  const inicio = Date.now();
  let resposta;
  try {
    resposta = UrlFetchApp.fetch(urlGerador(gerador.url, "gerar"), {
      method: "post",
      contentType: "application/json",
      headers: { "X-Chave": gerador.chave },
      payload: JSON.stringify(pedido),
      muteHttpExceptions: true,
    });
  } catch (erro) {
    console.error(`Gerador sem resposta depois de ${Math.round((Date.now() - inicio) / 1000)} s: ${mensagemDe(erro)}`);
    return { ok: false, erro: MENSAGEM_GERADOR_FORA };
  }
  const interpretada = interpretarResposta(resposta.getResponseCode(), resposta.getContentText(), ateLinha);
  if (!interpretada.ok) console.error(`Gerador respondeu ${resposta.getResponseCode()}: ${interpretada.erro}`);
  return interpretada;
}

/** Chamada pela janela no botão "Fechar o mês". Sempre devolve {ok: true, conclusao} ou {ok: false, erro}. */
function confirmarFechamento() {
  try {
    return confirmarFechamentoOuErro();
  } catch (erro) {
    console.error(erro && erro.stack ? erro.stack : erro);
    return { ok: false, erro: `Não foi possível fechar o mês: ${mensagemDe(erro)} Nada foi apagado.` };
  }
}

function confirmarFechamentoOuErro() {
  const pendente = lerPropriedadeJson(PROPRIEDADE_PENDENTE);
  if (!pendente || !(Date.now() - pendente.gerado_em <= VALIDADE_GERACAO_MS)) {
    return { ok: false, erro: "Gere o relatório de novo.", gerarDeNovo: true };
  }
  const planilha = SpreadsheetApp.getActiveSpreadsheet();
  const aba = planilha.getSheetByName(NOME_ABA);

  const trava = LockService.getScriptLock();
  if (!trava.tryLock(ESPERA_TRAVA_MS)) {
    return { ok: false, erro: "Um envio do celular está sendo gravado agora. Nada foi alterado. Tente de novo em um minuto." };
  }
  let movidas;
  let plano;
  let cabecalho;
  let saem;
  try {
    // Confere se as linhas que vão sair são as mesmas da geração (as do relatório e as registradas à noite).
    const ultimaUsada = pendente.ultima_linha_usada;
    const noturnas = pendente.noturnas || [];
    if (!aba || aba.getLastRow() < Math.max(ultimaUsada, ...noturnas)) return mudouDesdeAGeracao();
    plano = planoFechamento(ultimaUsada, aba.getLastRow(), noturnas);
    cabecalho = lerLinhaDoCabecalho(aba);
    saem = lerLinhasQueSaem(aba, plano);
    if (calcularHash(saem.valores, cabecalho) !== pendente.hash) return mudouDesdeAGeracao();
    movidas = moverParaAntigos(planilha, aba, plano);
  } finally {
    trava.releaseLock();
  }

  // O mês já foi fechado: daqui em diante, um erro não pode virar "Nada foi apagado".
  try {
    salvarPropriedadeJson(PROPRIEDADE_ULTIMO, { data_final: pendente.data_final, nome: pendente.nome });
    PropertiesService.getDocumentProperties().deleteProperty(PROPRIEDADE_PENDENTE);
  } catch (erro) {
    console.error(`Mês fechado, mas não deu para guardar as sugestões da janela: ${mensagemDe(erro)}`);
  }
  // As linhas lidas antes de mudar (as mesmas da geração: o hash confere) vão para a planilha do relatório.
  const relatorio = criarPlanilhaDoRelatorio(planilha, pendente, cabecalho, saem, plano);
  relatorio.texto = textoPlanilhaDoRelatorio(relatorio);
  return {
    ok: true,
    conclusao: {
      planilha: NOME_PLANILHA_ANTIGOS,
      url: movidas.url,
      de: movidas.de,
      ate: movidas.ate,
      texto: textoConclusao(plano, movidas),
      relatorio: relatorio,
    },
  };
}

function mudouDesdeAGeracao() {
  return { ok: false, erro: "A planilha mudou desde que o relatório foi gerado. Gere de novo.", gerarDeNovo: true };
}

// ---------- Mudança das linhas para "Lançamentos Antigos" ----------

/**
 * Passa as linhas do plano para o fim da planilha "Lançamentos Antigos" e só então as apaga desta aba:
 * cada linha fica num lugar só. As reaproveitadas só saem desta aba (já estão lá ou vieram do Forms).
 * As registradas à noite ficam lá com a célula das fotos em preto.
 * Quem chama já pegou a trava do recebimento.
 * Até o bloco (linhas 2 até a última usada) sair desta aba, um erro desfaz a cópia e é lançado: nada foi
 * apagado. Depois disso, não lança mais: o que não deu para fazer vai no resultado, para a conclusão.
 * Devolve {url, de, ate, arquivadas, noturnas, reaproveitadas, ficaram, repetidas}: onde estão as linhas
 * copiadas para a planilha antiga (de = 0 se nenhuma) e o que textoConclusao explica.
 */
function moverParaAntigos(planilha, aba, plano) {
  SpreadsheetApp.flush();
  const cabecalho = lerLinhaDoCabecalho(aba);
  const saem = lerLinhasQueSaem(aba, plano);
  const reaproveitadas = reaproveitadasNasLinhas(planilha, cabecalho, saem.valores);
  const arquivar = saem.valores.map((_, i) => i).filter((i) => !reaproveitadas[i]);
  const noturna = (i) => plano.noturnas.indexOf(saem.numeros[i]) >= 0;

  let antigos = obterPlanilhaAntigos(planilha, false);
  let abaAntigos = null;
  let de = 0; // primeira linha copiada para a planilha antiga: o que desfazer se algo falhar
  try {
    if (arquivar.length > 0) {
      antigos = antigos || obterPlanilhaAntigos(planilha, true);
      abaAntigos = obterAbaAntigos(antigos);
      const indices = posicoesColunas(cabecalho).indices;
      const titulos = titulosSemCaixas(cabecalho);
      const atual = abaAntigos.getLastColumn() > 0 ? abaAntigos.getRange(1, 1, 1, abaAntigos.getLastColumn()).getValues()[0] : [];
      const colunas = alinharColunas(atual, titulos);
      const larguraAntigos = colunas.cabecalho.length;
      if (colunas.cabecalho.join("\n") !== atual.slice(0, larguraAntigos).join("\n") || abaAntigos.getLastRow() === 0) {
        garantirTamanho(abaAntigos, 1, larguraAntigos);
        abaAntigos.getRange(1, 1, 1, larguraAntigos).setValues([colunas.cabecalho]).setFontWeight("bold");
        abaAntigos.setFrozenRows(1);
      }
      const inicio = Math.max(abaAntigos.getLastRow(), 1) + 1;
      garantirTamanho(abaAntigos, inicio + arquivar.length - 1, larguraAntigos);
      de = inicio;
      abaAntigos
        .getRange(de, 1, arquivar.length, larguraAntigos)
        .setNumberFormats(encaixarLinhas(arquivar.map((i) => saem.formatos[i]), colunas.destino, larguraAntigos, FORMATO_TEXTO))
        .setValues(encaixarLinhas(arquivar.map((i) => saem.valores[i]), colunas.destino, larguraAntigos, ""));
      const colunaFotos = indices.fotos === undefined ? -1 : colunas.destino[indices.fotos];
      if (colunaFotos >= 0) {
        abaAntigos
          .getRange(de, colunaFotos + 1, arquivar.length, 1)
          .setBackgrounds(arquivar.map((i) => [noturna(i) ? FUNDO_FOTO_NOTURNA : FUNDO_FOTO]))
          .setFontColors(arquivar.map((i) => [noturna(i) ? TEXTO_FOTO_NOTURNA : TEXTO_FOTO]));
      }
      SpreadsheetApp.flush();
    }
    // Apaga desta aba o bloco das linhas 2 até a última usada.
    if (plano.bloco > 0) apagarLinhas(aba, plano.apagarDe, plano.bloco);
    SpreadsheetApp.flush();
  } catch (erro) {
    if (de) apagarLinhas(abaAntigos, de, arquivar.length); // não deixa a mesma linha nas duas planilhas
    SpreadsheetApp.flush();
    throw erro;
  }

  // O bloco já saiu: daqui em diante nada lança. Saem, uma a uma e de baixo para cima, as registradas à
  // noite que estavam entre as que ficam.
  const ficaram = []; // registradas à noite que não deu para tirar desta aba: saem no próximo fechamento
  plano.abaixo
    .slice()
    .sort((a, b) => b - a)
    .forEach((linha) => {
      try {
        apagarLinhas(aba, linha - plano.bloco, 1);
        SpreadsheetApp.flush();
      } catch (erro) {
        console.error(`Não foi possível tirar a linha ${linha} da aba: ${mensagemDe(erro)}`);
        ficaram.push(linha);
      }
    });
  // A cópia das que ficaram sai da planilha antiga (de baixo para cima, para as posições não mudarem). Se
  // nem isso der, a linha fica nos dois lugares: no próximo fechamento ela é reaproveitada (mesmo ID) e só sai daqui.
  const repetidas = [];
  if (ficaram.length && de) {
    arquivar
      .map((i, k) => ({ linha: saem.numeros[i], destino: de + k }))
      .filter((copia) => ficaram.indexOf(copia.linha) >= 0)
      .sort((a, b) => b.destino - a.destino)
      .forEach((copia) => {
        try {
          apagarLinhas(abaAntigos, copia.destino, 1);
          SpreadsheetApp.flush();
        } catch (erro) {
          console.error(`Não foi possível tirar de "${NOME_PLANILHA_ANTIGOS}" a cópia da linha ${copia.linha}: ${mensagemDe(erro)}`);
          repetidas.push(copia.linha);
        }
      });
  }
  const naAntiga = arquivar.filter((i) => ficaram.indexOf(saem.numeros[i]) < 0 || repetidas.indexOf(saem.numeros[i]) >= 0);
  const crescente = (a, b) => a - b;
  return {
    url: antigos ? antigos.getUrl() : "",
    de: naAntiga.length ? de : 0,
    ate: naAntiga.length ? de + naAntiga.length - 1 : 0,
    arquivadas: naAntiga.length,
    noturnas: naAntiga.filter(noturna).length,
    reaproveitadas: saem.numeros.filter((linha, i) => reaproveitadas[i] && ficaram.indexOf(linha) < 0).length,
    ficaram: ficaram.sort(crescente),
    repetidas: repetidas.sort(crescente),
  };
}

/** Linhas do plano que saem da aba: {numeros, valores, formatos}, na ordem da aba. */
function lerLinhasQueSaem(aba, plano) {
  const largura = Math.max(1, aba.getLastColumn());
  const saem = { numeros: [], valores: [], formatos: [] };
  const juntar = (linha, quantas) => {
    if (quantas < 1) return;
    const faixa = aba.getRange(linha, 1, quantas, largura);
    faixa.getValues().forEach((valores, i) => {
      saem.numeros.push(linha + i);
      saem.valores.push(valores);
    });
    // "01" e "s/n" continuam texto; datas continuam datas
    faixa.getNumberFormats().forEach((formatos) => saem.formatos.push(formatos));
  };
  juntar(plano.apagarDe, plano.bloco);
  plano.abaixo.forEach((linha) => juntar(linha, 1));
  return saem;
}

/** O Planilhas não deixa apagar todas as linhas abaixo do cabeçalho: deixa uma vazia sobrando. */
function apagarLinhas(aba, inicio, quantas) {
  if (aba.getMaxRows() - quantas < PRIMEIRA_LINHA_DADOS) aba.insertRowsAfter(aba.getMaxRows(), 1);
  aba.deleteRows(inicio, quantas);
}

/** A planilha "Lançamentos Antigos" na mesma pasta desta. Com criar = false, devolve null se não existir. */
function obterPlanilhaAntigos(planilha, criar) {
  const pasta = pastaDaPlanilha(planilha);
  const encontrados = pasta.getFilesByName(NOME_PLANILHA_ANTIGOS);
  while (encontrados.hasNext()) {
    const arquivo = encontrados.next();
    if (!arquivo.isTrashed() && arquivo.getMimeType() === MimeType.GOOGLE_SHEETS) return SpreadsheetApp.openById(arquivo.getId());
  }
  if (!criar) return null;
  const nova = SpreadsheetApp.create(NOME_PLANILHA_ANTIGOS);
  nova.setSpreadsheetTimeZone(planilha.getSpreadsheetTimeZone());
  DriveApp.getFileById(nova.getId()).moveTo(pasta);
  return nova;
}

/** Aba "Lançamentos" da planilha antiga. Numa planilha recém-criada, é a aba vazia que já vem nela. */
function obterAbaAntigos(antigos) {
  const existente = antigos.getSheetByName(NOME_ABA);
  if (existente) return existente;
  const abas = antigos.getSheets();
  if (abas.length === 1 && abas[0].getLastRow() === 0) return abas[0].setName(NOME_ABA);
  return antigos.insertSheet(NOME_ABA);
}

function pastaDaPlanilha(planilha) {
  const pais = DriveApp.getFileById(planilha.getId()).getParents();
  return pais.hasNext() ? pais.next() : DriveApp.getRootFolder();
}

/** Pasta com esse nome ao lado da planilha. Com criar = false, devolve null se não existir. */
function procurarPastaAoLado(planilha, nome, criar) {
  return subpasta(pastaDaPlanilha(planilha), nome, criar);
}

/** Pasta com esse nome dentro de `pai` (fora da lixeira). Com criar = false, devolve null se não existir. */
function subpasta(pai, nome, criar) {
  const encontradas = pai.getFoldersByName(nome);
  while (encontradas.hasNext()) {
    const pasta = encontradas.next();
    if (!pasta.isTrashed()) return pasta;
  }
  return criar ? pai.createFolder(nome) : null;
}

// ---------- Pasta e planilha de cada relatório ----------

/** Pasta do relatório dentro de "Relatórios", com o nome digitado. Com o mesmo nome, usa a mesma pasta. */
function pastaDoRelatorio(planilha, nome) {
  return subpasta(procurarPastaAoLado(planilha, NOME_PASTA_RELATORIOS, true), nome, true);
}

/** A pasta guardada na geração; null se ela sumiu ou foi para a lixeira (ou se é de antes das pastas). */
function pastaGuardada(id) {
  if (!id) return null;
  try {
    const pasta = DriveApp.getFolderById(id);
    return pasta.isTrashed() ? null : pasta;
  } catch (erro) {
    return null;
  }
}

/** Títulos do cabeçalho com as caixas "Reaproveitado" e "Foto de dia" em branco: elas não são copiadas. */
function titulosSemCaixas(cabecalho) {
  const indices = posicoesColunas(cabecalho).indices;
  const caixas = [indices.reaproveitado, indices.foto_de_dia];
  return cabecalho.map((titulo, i) => (caixas.indexOf(i) >= 0 ? "" : titulo));
}

/**
 * Cria, na pasta do relatório, a planilha "<nome> - lançamentos" com as linhas que entraram nele
 * (linhasDoRelatorio), nas mesmas colunas e formatos de "Lançamentos Antigos".
 * Roda com o mês já fechado: não lança. Devolve {planilha, url, pasta, linhas} ou {planilha, erro}.
 */
function criarPlanilhaDoRelatorio(planilha, pendente, cabecalho, saem, plano) {
  const nome = nomePlanilhaDoRelatorio(pendente.nome);
  const doRelatorio = linhasDoRelatorio(plano);
  const escolhidas = saem.numeros.map((_, i) => i).filter((i) => doRelatorio.indexOf(saem.numeros[i]) >= 0);
  try {
    const pasta = pastaGuardada(pendente.pasta_id) || pastaDoRelatorio(planilha, pendente.pasta_nome || pendente.nome);
    const nova = SpreadsheetApp.create(nome);
    nova.setSpreadsheetTimeZone(planilha.getSpreadsheetTimeZone());
    DriveApp.getFileById(nova.getId()).moveTo(pasta);
    const aba = nova.getSheets()[0].setName(NOME_ABA);
    const colunas = alinharColunas([], titulosSemCaixas(cabecalho));
    const largura = colunas.cabecalho.length;
    garantirTamanho(aba, escolhidas.length + 1, largura);
    aba.getRange(1, 1, 1, largura).setValues([colunas.cabecalho]).setFontWeight("bold");
    aba.setFrozenRows(1);
    if (escolhidas.length > 0) {
      aba
        .getRange(PRIMEIRA_LINHA_DADOS, 1, escolhidas.length, largura)
        .setNumberFormats(encaixarLinhas(escolhidas.map((i) => saem.formatos[i]), colunas.destino, largura, FORMATO_TEXTO))
        .setValues(encaixarLinhas(escolhidas.map((i) => saem.valores[i]), colunas.destino, largura, ""));
    }
    SpreadsheetApp.flush();
    return { planilha: nome, url: nova.getUrl(), pasta: `${NOME_PASTA_RELATORIOS}/${pasta.getName()}`, linhas: escolhidas.length };
  } catch (erro) {
    console.error(`Mês fechado, mas não deu para criar a planilha "${nome}": ${mensagemDe(erro)}`);
    return { planilha: nome, erro: mensagemDe(erro) };
  }
}

function nomesNaPasta(pasta) {
  const nomes = [];
  const arquivos = pasta.getFiles();
  while (arquivos.hasNext()) {
    const arquivo = arquivos.next();
    if (!arquivo.isTrashed()) nomes.push(arquivo.getName());
  }
  return nomes;
}

/** Cabeçalho da aba (linha 1), com todas as colunas. */
function lerLinhaDoCabecalho(aba) {
  return aba.getRange(1, 1, 1, Math.max(1, aba.getLastColumn())).getValues()[0];
}

/** Linhas 2 até a última pedida, com todas as colunas da aba. */
function lerLinhas(aba, ultima) {
  if (ultima < PRIMEIRA_LINHA_DADOS) return [];
  return aba.getRange(PRIMEIRA_LINHA_DADOS, 1, ultima - PRIMEIRA_LINHA_DADOS + 1, Math.max(1, aba.getLastColumn())).getValues();
}

/** Resumo SHA-256 das linhas, para saber se alguém mexeu nelas entre gerar e fechar (a caixa "Reaproveitado" não conta). */
function calcularHash(linhas, cabecalho) {
  const texto = textoDasLinhas(linhas, posicoesColunas(cabecalho).indices.reaproveitado);
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

/** {url, chave} das Propriedades do script, ou {erro} dizendo o que preencher. */
function lerConfiguracaoGerador() {
  const propriedades = PropertiesService.getScriptProperties();
  const url = String(propriedades.getProperty(PROPRIEDADE_URL_GERADOR) || "").trim();
  const chave = String(propriedades.getProperty(PROPRIEDADE_CHAVE_GERADOR) || "").trim();
  const faltando = [];
  // https: o código secreto vai no cabeçalho. http só no próprio computador (testes).
  if (!/^(https:\/\/\S+|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/\S*)?)$/.test(url)) faltando.push(PROPRIEDADE_URL_GERADOR);
  if (!chave) faltando.push(PROPRIEDADE_CHAVE_GERADOR);
  if (faltando.length > 0) {
    return {
      erro:
        `O gerador ainda não foi configurado: falta preencher ${faltando.join(" e ")} nas Propriedades do script ` +
        "(Extensões > Apps Script > Configurações do projeto). Peça a quem mantém o programa.",
    };
  }
  return { url: url, chave: chave };
}

/** Lê a aba "Configurações" (criando-a se não existir). Retorna {valor} ou {erro} com a coluna e a linha. */
function lerAbaConfiguracoes(planilha) {
  const aba = obterAbaConfiguracoes(planilha);
  const ultima = aba.getLastRow();
  if (ultima < PRIMEIRA_LINHA_DADOS) return lerConfiguracoes([]);
  const fuso = planilha.getSpreadsheetTimeZone();
  const linhas = aba
    .getRange(PRIMEIRA_LINHA_DADOS, 1, ultima - PRIMEIRA_LINHA_DADOS + 1, COLUNAS_CONFIGURACOES.length)
    .getValues()
    .map((linha) =>
      linha.map((valor, c) => {
        // Data que o Planilhas converteu sozinho: volta a ser texto no formato da coluna.
        if (Object.prototype.toString.call(valor) !== "[object Date]") return valor;
        return Utilities.formatDate(valor, fuso, COLUNAS_CONFIGURACOES[c].formato === "DD/MM" ? "dd/MM" : "dd/MM/yyyy");
      })
    );
  return lerConfiguracoes(linhas);
}

/** Devolve a aba "Configurações", criando-a com o cabeçalho, as colunas em texto e as notas. */
function obterAbaConfiguracoes(planilha) {
  const existente = planilha.getSheetByName(NOME_ABA_CONFIGURACOES);
  if (existente) return existente;
  const aba = planilha.insertSheet(NOME_ABA_CONFIGURACOES);
  const colunas = COLUNAS_CONFIGURACOES.length;
  aba.getRange(1, 1, aba.getMaxRows(), colunas).setNumberFormat(FORMATO_TEXTO); // "12/06" não vira data
  aba.getRange(1, 1, 1, colunas).setValues([COLUNAS_CONFIGURACOES.map((c) => c.titulo)]).setFontWeight("bold");
  COLUNAS_CONFIGURACOES.forEach((coluna, i) => {
    aba.getRange(1, i + 1).setNote(`Uma data por célula, no formato ${coluna.formato}. Exemplo: ${coluna.exemplo}. Células em branco são ignoradas.`);
    aba.setColumnWidth(i + 1, 300);
  });
  aba.setFrozenRows(1);
  return aba;
}

function lerPropriedadeJson(nome) {
  const texto = PropertiesService.getDocumentProperties().getProperty(nome);
  if (!texto) return null;
  try {
    return JSON.parse(texto);
  } catch (erro) {
    return null;
  }
}

function salvarPropriedadeJson(nome, valor) {
  PropertiesService.getDocumentProperties().setProperty(nome, JSON.stringify(valor));
}
