// Lógica pura do recebimento e do "Fechar mês", sem chamadas ao Google.
// No Apps Script todos os arquivos dividem o mesmo escopo; nos testes (Node) é carregado com require.

const VERSAO_CONTRATO = 2; // 2: data do serviço e material usado (30/10/2026)
const NOME_ABA = "Lançamentos";
const PRIMEIRA_LINHA_DADOS = 2; // linha 1 = cabeçalho
// Planilha ao lado desta que recebe, numa aba "Lançamentos", as linhas que já entraram em relatórios.
const NOME_PLANILHA_ANTIGOS = "Lançamentos Antigos";
// Ao lado da planilha. Cada relatório tem uma pasta dentro dela, com o nome digitado na janela:
// o .docx, o arquivo de ocorrências e a planilha "<nome> - lançamentos" (criada ao fechar o mês).
const NOME_PASTA_RELATORIOS = "Relatórios";
const NOME_ABA_CONFIGURACOES = "Configurações";
const MAXIMO_DIAS_NO_PERIODO = 62; // o mesmo limite do gerador (relatorio/config.py)
const MAXIMO_OCORRENCIAS_NA_TELA = 15;
const VALIDADE_GERACAO_MS = 24 * 60 * 60 * 1000; // depois disso, o "Fechar o mês" pede para gerar de novo

// Colunas da aba "Configurações" (uma data por célula, a partir da linha 2).
//   chave: nome no pedido ao gerador | formato: como a data é digitada
const COLUNAS_CONFIGURACOES = [
  { chave: "feriados_municipais", titulo: "Feriados municipais (repetem todo ano)", nome: "Feriados municipais", formato: "DD/MM", exemplo: "12/06" },
  { chave: "outros_dias", titulo: "Outros dias sem expediente", nome: "Outros dias sem expediente", formato: "DD/MM/AAAA", exemplo: "20/11/2026" },
  { chave: "dias_com_expediente", titulo: "Dias com expediente", nome: "Dias com expediente", formato: "DD/MM/AAAA", exemplo: "24/12/2026" },
];

const MENSAGEM_GERADOR_FORA =
  "O gerador não respondeu. Tente de novo em alguns minutos. Se continuar, avise quem mantém o programa.";
const MENSAGEM_CHAVE_ERRADA = "O código secreto do gerador não confere. Confira CHAVE_GERADOR nas Propriedades do script.";

// Campos do formulário, os mesmos do Forms. Para acrescentar um campo novo, basta uma linha aqui
// (e o mesmo campo no app de campo, em campos.js). Veja "Acrescentar um campo" no LEIA-ME.
//   chave: nome do campo no envio do app | coluna: título na planilha
//   nome: como aparece nas mensagens de erro | obrigatorio: true = não pode vir vazio
//   tipo: "texto" (padrão), "numero" (vira número na planilha, dá para somar) ou "data"
//   seVazio: valor gravado quando o campo chega vazio (o app já faz o mesmo)
const CAMPOS = [
  { chave: "logradouro", coluna: "Logradouro", nome: "o logradouro", obrigatorio: true },
  { chave: "bairro", coluna: "Bairro", nome: "o bairro", obrigatorio: true },
  { chave: "numero", coluna: "Nº", nome: "o número", obrigatorio: true, seVazio: "s/n" },
  { chave: "data", coluna: "Data", nome: "a data do serviço", obrigatorio: true, tipo: "data" },
  // Material usado (pode vir vazio)
  { chave: "lampada", coluna: "Lâmpada", nome: "a lâmpada" },
  { chave: "lampada_qtd", coluna: "Lâmpada (QTD)", nome: "a quantidade de lâmpadas", tipo: "numero" },
  { chave: "reator", coluna: "Reator", nome: "o reator" },
  { chave: "reator_qtd", coluna: "Reator (QTD)", nome: "a quantidade de reatores", tipo: "numero" },
  { chave: "cabo", coluna: "Cabo", nome: "o cabo" },
  { chave: "cabo_metros", coluna: "Cabo (metros)", nome: "os metros de cabo", tipo: "numero" },
  { chave: "braco", coluna: "Braço", nome: "o braço" },
  { chave: "braco_qtd", coluna: "Braço (QTD)", nome: "a quantidade de braços", tipo: "numero" },
  { chave: "luminaria", coluna: "Luminária", nome: "a luminária" },
  { chave: "luminaria_qtd", coluna: "Luminária (QTD)", nome: "a quantidade de luminárias", tipo: "numero" },
  { chave: "eletroduto_metros", coluna: 'Eletroduto de pvc 3/4" (metros)', nome: "os metros de eletroduto", tipo: "numero" },
  { chave: "cinta", coluna: "Cinta (par)", nome: "a cinta" },
  { chave: "porca_arruela_qtd", coluna: "Porca/Arruela (QTD)", nome: "a quantidade de porcas/arruelas", tipo: "numero" },
  { chave: "parafuso", coluna: "Parafuso", nome: "o parafuso" },
  { chave: "parafuso_qtd", coluna: "Parafuso (QTD)", nome: "a quantidade de parafusos", tipo: "numero" },
  { chave: "rele_qtd", coluna: "Relé (QTD)", nome: "a quantidade de relés", tipo: "numero" },
  { chave: "base_rele_qtd", coluna: "Base para relé (QTD)", nome: "a quantidade de bases para relé", tipo: "numero" },
  { chave: "chave_contactora", coluna: "Chave contactora", nome: "a chave contactora" },
  { chave: "disjuntor", coluna: "Disjuntor", nome: "o disjuntor" },
  { chave: "receptaculo_qtd", coluna: "Receptáculo (QTD)", nome: "a quantidade de receptáculos", tipo: "numero" },
  { chave: "conector_qtd", coluna: "Conector Perfurante (QTD)", nome: "a quantidade de conectores perfurantes", tipo: "numero" },
];

const FORMATO_DATA_HORA = "dd/MM/yyyy HH:mm:ss";
const FORMATO_DATA = "dd/MM/yyyy";
const FORMATO_TEXTO = "@"; // texto puro: preserva "s/n", "03" e não vira fórmula
// Número fica no formato automático (null = não mexe), para dar para somar na planilha.
const FORMATO_POR_TIPO = { texto: FORMATO_TEXTO, numero: null, data: FORMATO_DATA };

// Colunas da aba, na ordem do cabeçalho: carimbo, campos obrigatórios, fotos, campos opcionais,
// ID, recebido, "Reaproveitado" e "Foto de dia". Títulos iguais aos que relatorio/planilha.py reconhece
// (ele ignora os outros).
const COLUNAS = {};
const FORMATOS = {};
const colunaDoCampo = (campo) => [campo.chave, campo.coluna, FORMATO_POR_TIPO[campo.tipo || "texto"]];
[["carimbo", "Carimbo de data/hora", FORMATO_DATA_HORA]]
  .concat(CAMPOS.filter((campo) => campo.obrigatorio).map(colunaDoCampo))
  .concat([
    ["fotos", "Fotos (antes e depois)", FORMATO_TEXTO],
  ])
  .concat(CAMPOS.filter((campo) => !campo.obrigatorio).map(colunaDoCampo))
  .concat([
    ["id", "ID", FORMATO_TEXTO],
    ["recebido", "Recebido em", FORMATO_DATA_HORA],
    // Caixa que o escritório marca nos lançamentos trazidos de "Lançamentos Antigos" ou da planilha antiga
    // do Forms: no fechamento eles saem da aba, mas não são acrescentados de novo em "Lançamentos Antigos".
    ["reaproveitado", "Reaproveitado", null],
    // Caixa que o escritório marca quando o lançamento foi registrado fora das 5:45–18:15, mas as fotos
    // têm luz do dia (dias de verão): o gerador põe o lançamento no relatório mesmo assim.
    ["foto_de_dia", "Foto de dia", null],
  ])
  .forEach(([chave, coluna, formato]) => {
    COLUNAS[chave] = coluna;
    FORMATOS[chave] = formato;
  });
const CABECALHO = Object.keys(COLUNAS).map((chave) => COLUNAS[chave]);

const TAMANHO_MAXIMO_TEXTO = 300;
const TAMANHO_MAXIMO_FOTO_BYTES = 10 * 1024 * 1024;

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RE_DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const RE_BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const RE_PREFIXO_DATA_URL = /^data:[^,]*;base64,/;
const PREFIXO_JPEG_BASE64 = "/9j/"; // bytes FF D8 FF
const RE_DATA_BR = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const RE_DIA_MES = /^(\d{1,2})\/(\d{1,2})$/;
const RE_DATA_SERVICO = /^(\d{4})-(\d{2})-(\d{2})$/; // como o app envia: "2026-10-30"
const RE_NUMERO = /^\d+([.,]\d+)?$/; // "6", "06", "1,5" ou "1.5"

// ---------- Recebimento ----------

/** Confere o corpo do envio. Retorna {erros: [...]} ou {erros: [], envio: {...}} já limpo. */
function validarEnvio(dados) {
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) {
    return { erros: ["O envio chegou vazio ou com defeito."] };
  }
  const erros = [];
  if (dados.versao !== VERSAO_CONTRATO) erros.push(mensagemVersao(dados.versao));

  const id = typeof dados.id === "string" ? dados.id.trim().toLowerCase() : "";
  if (!RE_UUID.test(id)) {
    erros.push("O lançamento está sem identificação válida. Apague e lance de novo.");
  }

  const registradoEm = typeof dados.registrado_em === "string" ? dados.registrado_em.trim() : "";
  const dataRegistro = lerDataIso(registradoEm);
  if (!dataRegistro) {
    erros.push("A data e hora do registro estão com defeito. Apague e lance de novo.");
  }

  const valores = {};
  CAMPOS.forEach((campo) => {
    const lido = lerCampo(campo, dados[campo.chave]);
    if (lido.erro) erros.push(lido.erro);
    else valores[campo.chave] = lido.valor;
  });

  const antes = lerFoto(dados.foto_antes, "a foto do antes");
  const depois = lerFoto(dados.foto_depois, "a foto do depois");
  [antes, depois].forEach((foto) => foto.erro && erros.push(foto.erro));

  if (erros.length > 0) return { erros: erros };
  return {
    erros: [],
    envio: {
      id: id,
      registradoEm: registradoEm,
      dataRegistro: dataRegistro,
      valores: valores,
      fotoAntes: antes.base64,
      fotoDepois: depois.base64,
    },
  };
}

function mensagemVersao(versaoDoApp) {
  return (
    `O app e a planilha estão em versões diferentes (app: ${versaoDoApp}, planilha: ${VERSAO_CONTRATO}). ` +
    "Abra o app com internet para atualizar ou avise o escritório."
  );
}

/** Valor de um campo já no formato da planilha ({valor}) ou {erro}. Campo vazio vira "". */
function lerCampo(campo, bruto) {
  const texto = limparTexto(bruto) || campo.seVazio || "";
  if (!texto) return campo.obrigatorio ? { erro: `Falta ${campo.nome}.` } : { valor: "" };
  if (texto.length > TAMANHO_MAXIMO_TEXTO) {
    return { erro: `${maiuscula(campo.nome)} passou de ${TAMANHO_MAXIMO_TEXTO} letras.` };
  }
  if (campo.tipo === "numero") {
    if (!RE_NUMERO.test(texto)) return { erro: `${maiuscula(campo.nome)} precisa ser um número (veio "${texto}").` };
    return { valor: Number(texto.replace(",", ".")) };
  }
  if (campo.tipo === "data") {
    const data = lerDataServico(texto);
    return data ? { valor: data } : { erro: `${maiuscula(campo.nome)} está com defeito (veio "${texto}"). Corrija a data.` };
  }
  return { valor: texto };
}

/** "2026-10-30" vira a data 30/10/2026 (meia-noite no fuso do script). */
function lerDataServico(texto) {
  const partes = RE_DATA_SERVICO.exec(texto);
  if (!partes) return null;
  const ano = Number(partes[1]);
  const mes = Number(partes[2]);
  const dia = Number(partes[3]);
  const data = new Date(ano, mes - 1, dia);
  if (data.getFullYear() !== ano || data.getMonth() !== mes - 1 || data.getDate() !== dia) return null;
  return data;
}

/** Lê "2026-10-30T14:05:00-03:00". Exige o fuso, para a hora não depender do servidor. */
function lerDataIso(texto) {
  if (!RE_DATA_ISO.test(texto)) return null;
  const data = new Date(texto);
  return isNaN(data.getTime()) ? null : data;
}

/** Retorna {base64} ou {erro}. Aceita também o formato "data:image/jpeg;base64,...". */
function lerFoto(foto, nome) {
  if (!foto || typeof foto !== "object" || typeof foto.base64 !== "string" || !foto.base64) {
    return { erro: `Falta ${nome}.` };
  }
  if (foto.tipo !== "image/jpeg") {
    return { erro: `${maiuscula(nome)} não está em JPEG. Escolha a foto de novo.` };
  }
  const base64 = foto.base64.replace(RE_PREFIXO_DATA_URL, "").replace(/\s+/g, "");
  if (base64.length % 4 !== 0 || !RE_BASE64.test(base64) || !base64.startsWith(PREFIXO_JPEG_BASE64)) {
    return { erro: `${maiuscula(nome)} está com defeito. Escolha a foto de novo.` };
  }
  const bytes = (base64.length * 3) / 4;
  if (bytes > TAMANHO_MAXIMO_FOTO_BYTES) {
    const mb = (bytes / 1024 / 1024).toFixed(1).replace(".", ",");
    return { erro: `${maiuscula(nome)} é grande demais (${mb} MB; o máximo é 10 MB).` };
  }
  return { base64: base64 };
}

/** Data do registro como aparece no celular: "2026-10-30". */
function dataLocal(registradoEm) {
  const partes = RE_DATA_ISO.exec(registradoEm);
  return `${partes[1]}-${partes[2]}-${partes[3]}`;
}

/** Subpasta do mês do registro: "2026-10". */
function nomeSubpasta(registradoEm) {
  return dataLocal(registradoEm).slice(0, 7);
}

/** "2026-10-30_<id>_antes.jpg" */
function nomeArquivoFoto(registradoEm, id, lado) {
  return `${dataLocal(registradoEm)}_${id}_${lado}.jpg`;
}

function linkDrive(idArquivo) {
  return `https://drive.google.com/open?id=${idArquivo}`;
}

/** Mesmo formato do Forms: 1º link = antes, 2º = depois. */
function textoFotos(idAntes, idDepois) {
  return `${linkDrive(idAntes)}, ${linkDrive(idDepois)}`;
}

/**
 * Posição (base 0) de cada coluna conhecida no cabeçalho e as que faltam.
 * Aceita diferenças de maiúsculas, espaços e ":" no fim, como os títulos do Forms ("Logradouro:").
 */
function posicoesColunas(cabecalho) {
  const nomes = cabecalho.map(normalizarColuna);
  const indices = {};
  const faltando = [];
  Object.keys(COLUNAS).forEach((chave) => {
    const indice = nomes.indexOf(normalizarColuna(COLUNAS[chave]));
    if (indice < 0) faltando.push(COLUNAS[chave]);
    else indices[chave] = indice;
  });
  return { indices: indices, faltando: faltando };
}

/**
 * Cabeçalho na ordem do código, para uma aba que ainda não tem lançamentos.
 * Colunas que alguém acrescentou à mão (e que o código não conhece) continuam, no fim.
 */
function cabecalhoArrumado(cabecalho) {
  const conhecidas = CABECALHO.map(normalizarColuna);
  const extras = cabecalho.filter((nome) => {
    const normal = normalizarColuna(nome);
    return normal && conhecidas.indexOf(normal) < 0;
  });
  return CABECALHO.concat(extras);
}

/** Valores da nova linha na ordem do cabeçalho da aba (colunas extras ficam vazias). */
function montarLinha(cabecalho, envio, idAntes, idDepois, recebidoEm) {
  const valores = Object.assign({}, envio.valores, {
    carimbo: envio.dataRegistro,
    fotos: textoFotos(idAntes, idDepois),
    id: envio.id,
    recebido: recebidoEm,
    reaproveitado: "",
    foto_de_dia: "",
  });
  const indices = posicoesColunas(cabecalho).indices;
  const linha = cabecalho.map(() => "");
  Object.keys(indices).forEach((chave) => {
    linha[indices[chave]] = valores[chave];
  });
  return linha;
}

/** Aceita o código da pasta ou o link inteiro (drive.google.com/drive/folders/<código>). */
function extrairIdDrive(texto) {
  const valor = String(texto || "").trim();
  const noLink = /\/folders\/([-\w]+)/.exec(valor) || /[?&]id=([-\w]+)/.exec(valor) || /\/d\/([-\w]+)/.exec(valor);
  if (noLink) return noLink[1];
  return /^[-\w]{10,}$/.test(valor) ? valor : "";
}

function respostaErro(mensagem, temporario) {
  return { ok: false, erro: mensagem, temporario: Boolean(temporario) };
}

// ---------- Fechar mês ----------

/** Lê "DD/MM/AAAA". Retorna {valor: {dia, mes, ano}} ou {erro}. */
function lerDataDigitada(texto) {
  const partes = RE_DATA_BR.exec(String(texto || "").trim());
  const erro = { erro: "Data inválida. Use o formato DD/MM/AAAA, por exemplo 27/09/2026." };
  if (!partes) return erro;
  const dia = Number(partes[1]);
  const mes = Number(partes[2]);
  const ano = Number(partes[3]);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (data.getUTCFullYear() !== ano || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia) return erro;
  return { valor: { dia: dia, mes: mes, ano: ano } };
}

/** Como lerDataDigitada, mas a data final não pode ser antes da inicial. */
function lerDataFinal(texto, inicio) {
  const lida = lerDataDigitada(texto);
  if (lida.erro) return lida;
  if (chaveData(lida.valor) < chaveData(inicio)) {
    return { erro: `A data final não pode ser antes da inicial (${formatarData(inicio, "/")}).` };
  }
  return lida;
}

/**
 * Quais linhas saem da aba e quais ficam para o próximo relatório. Saem as linhas 2 até a última usada
 * (o bloco) e, abaixo dele, as registradas à noite (`noturnas`, do gerador): essas não entram em
 * relatório nenhum e vão direto para "Lançamentos Antigos".
 */
function planoFechamento(ultimaUsada, ultimaDaAba, noturnas) {
  noturnas = (noturnas || []).filter((linha) => linha >= PRIMEIRA_LINHA_DADOS && linha <= ultimaDaAba);
  const bloco = Math.max(0, ultimaUsada - PRIMEIRA_LINHA_DADOS + 1);
  const abaixo = noturnas.filter((linha) => linha > ultimaUsada);
  const saem = [];
  const ficam = [];
  for (let linha = PRIMEIRA_LINHA_DADOS; linha <= ultimaDaAba; linha++) {
    (linha <= ultimaUsada || abaixo.indexOf(linha) >= 0 ? saem : ficam).push(linha);
  }
  return {
    apagarDe: PRIMEIRA_LINHA_DADOS,
    apagarAte: ultimaUsada,
    bloco: bloco, // linhas 2 até a última usada
    abaixo: abaixo, // registradas à noite, abaixo do bloco: saem uma a uma
    noturnas: noturnas, // todas as registradas à noite (no bloco e abaixo): célula das fotos em preto
    saem: saem,
    apagadas: saem.length,
    ficam: ficam.length,
    linhasQueFicam: ficam,
  };
}

const LEMBRETE_FILA = "Confira se o celular do técnico mostra a fila vazia antes de continuar.";

/** Frases do corte da aba, mostradas na janela antes de fechar o mês. */
function resumoDoCorte(plano, reaproveitadas) {
  return {
    reaproveitadas: !reaproveitadas
      ? ""
      : (reaproveitadas === 1
          ? "1 dessas linhas é reaproveitada: sai desta aba, mas não vai "
          : `${reaproveitadas} dessas linhas são reaproveitadas: saem desta aba, mas não vão `) +
        `de novo para "${NOME_PLANILHA_ANTIGOS}".`,
    saem:
      `Saem desta aba e vão para o fim da planilha "${NOME_PLANILHA_ANTIGOS}": ${descreverLinhas(plano.saem)} ` +
      `(${contar(plano.apagadas, "linha", "linhas")}).`,
    ficam:
      plano.ficam > 0
        ? `Ficam só nesta aba, para o próximo relatório: ${descreverLinhas(plano.linhasQueFicam)} ` +
          `(${contar(plano.ficam, "linha", "linhas")}). Elas vão subir para o começo da aba.`
        : "Nenhuma linha fica para o próximo relatório: a aba ficará vazia, só com o cabeçalho.",
  };
}

/**
 * Frase da janela sobre os lançamentos registrados à noite ("" se não há nenhum).
 * reaproveitadas: as linhas deles que são reaproveitadas: só saem desta aba, sem ir de novo para
 * "Lançamentos Antigos" (nem ficar com a célula em preto).
 */
function textoNoturnas(noturnas, reaproveitadas) {
  if (!noturnas.length) return "";
  reaproveitadas = (reaproveitadas || []).filter((linha) => noturnas.indexOf(linha) >= 0);
  const um = noturnas.length === 1;
  const outras = noturnas.length - reaproveitadas.length;
  const umaReaproveitada = reaproveitadas.length === 1;
  const destino = !reaproveitadas.length
    ? `${um ? "Ele vai" : "Eles vão"} para "${NOME_PLANILHA_ANTIGOS}" com a célula das fotos em preto.`
    : !outras
      ? `${um ? "Ele é reaproveitado e só sai" : "Eles são reaproveitados e só saem"} desta aba, sem ir de novo para "${NOME_PLANILHA_ANTIGOS}".`
      : `${umaReaproveitada ? "A" : "As"} ${descreverLinhas(reaproveitadas)} ` +
        `${umaReaproveitada ? "é reaproveitada e só sai" : "são reaproveitadas e só saem"} desta aba; ` +
        `${outras === 1 ? "a outra vai" : "as outras vão"} para "${NOME_PLANILHA_ANTIGOS}" com a célula das fotos em preto.`;
  return (
    `${contar(noturnas.length, "lançamento", "lançamentos")} ${um ? "ficou" : "ficaram"} fora do relatório por ` +
    `${um ? "ter sido registrado" : "terem sido registrados"} à noite, fora das 5:45 às 18:15 (${descreverLinhas(noturnas)}; veja as ocorrências). ` +
    `${destino} ` +
    `Se as fotos têm luz do dia (dias de verão), marque a caixa "${COLUNAS.foto_de_dia}" na linha e gere de novo.`
  );
}

/**
 * "3 linha(s) foram para a planilha "Lançamentos Antigos". 2 linha(s) ficaram na aba para o próximo relatório."
 * movidas: o que o fechamento fez (moverParaAntigos): {arquivadas, noturnas, reaproveitadas, ficaram, repetidas}.
 *   arquivadas: quantas linhas estão agora em "Lançamentos Antigos"; noturnas: quantas delas registradas à noite
 *   (célula das fotos em preto); reaproveitadas: quantas saíram da aba sem ir para lá; ficaram: linhas
 *   registradas à noite que não deu para tirar da aba (saem no próximo fechamento); repetidas: dessas, as
 *   que também ficaram em "Lançamentos Antigos".
 */
function textoConclusao(plano, movidas) {
  const ficaram = movidas.ficaram || [];
  const repetidas = movidas.repetidas || [];
  const partes = [];
  if (movidas.arquivadas > 0) {
    const noturnas = movidas.noturnas;
    const pretas = noturnas ? ` (${noturnas} ${noturnas === 1 ? "registrada" : "registradas"} à noite, com a célula das fotos em preto)` : "";
    partes.push(`${movidas.arquivadas} linha(s) foram para a planilha "${NOME_PLANILHA_ANTIGOS}"${pretas}.`);
  }
  if (movidas.reaproveitadas > 0) {
    partes.push(`${movidas.reaproveitadas} linha(s) reaproveitada(s) saíram da aba sem ir de novo para "${NOME_PLANILHA_ANTIGOS}".`);
  }
  if (ficaram.length) {
    partes.push(
      ficaram.length === 1
        ? "1 linha registrada à noite não pôde sair da aba agora: sai no próximo fechamento."
        : `${ficaram.length} linhas registradas à noite não puderam sair da aba agora: saem no próximo fechamento.`
    );
  }
  if (repetidas.length) {
    const uma = repetidas.length === 1;
    partes.push(
      `${repetidas.length === ficaram.length ? (uma ? "Ela também ficou" : "Elas também ficaram") : `${repetidas.length} delas também ${uma ? "ficou" : "ficaram"}`} ` +
        `em "${NOME_PLANILHA_ANTIGOS}" e não ${uma ? "será copiada" : "serão copiadas"} de novo.`
    );
  }
  const ficam = plano.ficam + ficaram.length;
  partes.push(ficam > 0 ? `${ficam} linha(s) ficaram na aba para o próximo relatório.` : "A aba ficou vazia, só com o cabeçalho.");
  return partes.join(" ");
}

/**
 * Quais linhas são reaproveitadas: a caixa "Reaproveitado" marcada, ou o mesmo ID ou as mesmas fotos de
 * uma linha que já está em "Lançamentos Antigos" ({ids: [...], fotos: [...]}). Devolve uma lista de true/false.
 * `indices` são as posições da aba principal (posicoesColunas).
 */
function marcarReaproveitadas(linhas, indices, arquivados) {
  const limpo = (valor) => limparTexto(valor).toLowerCase();
  const ids = new Set((arquivados.ids || []).map(limpo).filter(Boolean));
  const fotos = new Set((arquivados.fotos || []).map(limpo).filter(Boolean));
  const valor = (linha, chave) => (indices[chave] === undefined ? "" : linha[indices[chave]]);
  return linhas.map((linha) => {
    const marca = valor(linha, "reaproveitado");
    if (marca === true || /^(true|verdadeiro|sim|x)$/i.test(limparTexto(marca))) return true;
    const id = limpo(valor(linha, "id"));
    const foto = limpo(valor(linha, "fotos"));
    return Boolean((id && ids.has(id)) || (foto && fotos.has(foto)));
  });
}

/**
 * Encaixa as colunas da aba principal nas da planilha "Lançamentos Antigos", pelo título (como em
 * posicoesColunas). Colunas que a planilha antiga ainda não tem (um campo novo, por exemplo) entram no
 * fim do cabeçalho dela. Colunas sem título na aba principal ficam de fora.
 * Retorna {cabecalho: cabeçalho final da planilha antiga, destino: coluna (base 0) de cada coluna da principal ou -1}.
 */
function alinharColunas(cabecalhoAntigos, cabecalhoPrincipal) {
  const cabecalho = cabecalhoAntigos.slice();
  while (cabecalho.length && !normalizarColuna(cabecalho[cabecalho.length - 1])) cabecalho.pop();
  const nomes = cabecalho.map(normalizarColuna);
  const destino = cabecalhoPrincipal.map((titulo) => {
    const nome = normalizarColuna(titulo);
    if (!nome) return -1;
    let indice = nomes.indexOf(nome);
    if (indice < 0) {
      cabecalho.push(titulo);
      nomes.push(nome);
      indice = cabecalho.length - 1;
    }
    return indice;
  });
  return { cabecalho: cabecalho, destino: destino };
}

/** Reorganiza as linhas da aba principal na ordem das colunas da planilha antiga; o resto fica com `vazio`. */
function encaixarLinhas(linhas, destino, largura, vazio) {
  return linhas.map((linha) => {
    const nova = new Array(largura).fill(vazio);
    destino.forEach((coluna, i) => {
      if (coluna >= 0 && i < linha.length) nova[coluna] = linha[i];
    });
    return nova;
  });
}

// ---------- Fechar mês com o gerador ----------

/**
 * Lê as linhas da aba "Configurações" (a partir da linha 2), já como texto: o Codigo.gs formata as
 * datas que o Planilhas converteu sozinho. Retorna {valor: {feriados_municipais: ["12/06"], ...}} ou
 * {erro} com a coluna e a linha.
 */
function lerConfiguracoes(linhas) {
  const valor = {};
  COLUNAS_CONFIGURACOES.forEach((coluna) => (valor[coluna.chave] = []));
  for (let l = 0; l < linhas.length; l++) {
    for (let c = 0; c < COLUNAS_CONFIGURACOES.length; c++) {
      const coluna = COLUNAS_CONFIGURACOES[c];
      const texto = limparTexto((linhas[l] || [])[c]);
      if (!texto) continue;
      const data = coluna.formato === "DD/MM" ? lerDiaMes(texto) : lerDataDigitada(texto).valor;
      if (!data) {
        return {
          erro:
            `${NOME_ABA_CONFIGURACOES}, coluna ${coluna.nome}, linha ${l + PRIMEIRA_LINHA_DADOS}: ` +
            `use ${coluna.formato}, por exemplo ${coluna.exemplo} (está "${texto}").`,
        };
      }
      const formatada = coluna.formato === "DD/MM" ? `${doisDigitos(data.dia)}/${doisDigitos(data.mes)}` : formatarData(data, "/");
      if (valor[coluna.chave].indexOf(formatada) < 0) valor[coluna.chave].push(formatada);
    }
  }
  return { valor: valor };
}

/** "12/06" vira {dia: 12, mes: 6}. Aceita 29/02. */
function lerDiaMes(texto) {
  const partes = RE_DIA_MES.exec(String(texto || "").trim());
  if (!partes) return null;
  const dia = Number(partes[1]);
  const mes = Number(partes[2]);
  const data = new Date(Date.UTC(2000, mes - 1, dia)); // 2000 é bissexto
  if (data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia) return null;
  return { dia: dia, mes: mes };
}

/**
 * "Feriados municipais: 12/06. Outros dias sem expediente no período: nenhum. ..." Sem período
 * (datas ainda inválidas na janela), lista todos os dias, sem filtrar.
 */
function resumoConfiguracoes(configuracoes, inicio, fim) {
  const noPeriodo = (texto) => {
    if (!inicio || !fim) return true;
    const data = lerDataDigitada(texto).valor;
    return chaveData(data) >= chaveData(inicio) && chaveData(data) <= chaveData(fim);
  };
  const sufixo = inicio && fim ? " no período" : "";
  const lista = (itens) => (itens.length ? itens.join(", ") : "nenhum");
  return [
    `Feriados municipais: ${lista(configuracoes.feriados_municipais)}.`,
    `Outros dias sem expediente${sufixo}: ${lista(configuracoes.outros_dias.filter(noPeriodo))}.`,
    `Dias com expediente${sufixo}: ${lista(configuracoes.dias_com_expediente.filter(noPeriodo))}.`,
    `Para mudar, edite a aba ${NOME_ABA_CONFIGURACOES}.`,
  ].join(" ");
}

/**
 * Sugestões da janela a partir do último mês fechado ({data_final: "26/10/2026", nome: "RFM57"}):
 * o dia seguinte, um mês menos um dia e o nome com o número seguinte. Sem fechamento: tudo vazio.
 */
function sugestoes(ultimo) {
  if (!ultimo || !lerDataDigitada(ultimo.data_final).valor) return { data_inicial: "", data_final: "", nome_arquivo: "" };
  const fimAnterior = lerDataDigitada(ultimo.data_final).valor;
  const inicio = somarDias(fimAnterior, 1);
  const fim = somarDias(somarUmMes(inicio), -1);
  return {
    data_inicial: formatarData(inicio, "/"),
    data_final: formatarData(fim, "/"),
    nome_arquivo: proximoNome(ultimo.nome || ""),
  };
}

/** "RFM57" vira "RFM58"; "RFM 9" vira "RFM 10"; "RFM09" vira "RFM10". Sem número no fim, repete o nome. */
function proximoNome(nome) {
  const partes = /^(.*?)(\d+)$/.exec(String(nome).trim());
  if (!partes) return String(nome).trim();
  return partes[1] + String(Number(partes[2]) + 1).padStart(partes[2].length, "0");
}

function somarDias(data, dias) {
  const d = new Date(Date.UTC(data.ano, data.mes - 1, data.dia + dias));
  return { dia: d.getUTCDate(), mes: d.getUTCMonth() + 1, ano: d.getUTCFullYear() };
}

/** Mesmo dia no mês seguinte; se ele não existir (31/01), o último dia do mês (28/02). */
function somarUmMes(data) {
  const ano = data.mes === 12 ? data.ano + 1 : data.ano;
  const mes = data.mes === 12 ? 1 : data.mes + 1;
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return { dia: Math.min(data.dia, ultimoDia), mes: mes, ano: ano };
}

function diasNoPeriodo(inicio, fim) {
  return (Date.UTC(fim.ano, fim.mes - 1, fim.dia) - Date.UTC(inicio.ano, inicio.mes - 1, inicio.dia)) / 86400000 + 1;
}

/**
 * Confere a janela (a mesma função roda no navegador e no Apps Script).
 * Retorna {valor: {inicio, fim, nome}} ou {erro, campo}.
 */
function validarJanela(dados) {
  dados = dados || {};
  const inicio = lerDataDigitada(dados.data_inicial);
  if (inicio.erro) return { erro: inicio.erro, campo: "data_inicial" };
  const fim = lerDataFinal(dados.data_final, inicio.valor);
  if (fim.erro) return { erro: fim.erro, campo: "data_final" };
  const dias = diasNoPeriodo(inicio.valor, fim.valor);
  if (dias > MAXIMO_DIAS_NO_PERIODO) {
    return {
      erro: `O período tem ${dias} dias; o máximo é ${MAXIMO_DIAS_NO_PERIODO}. Confira as datas.`,
      campo: "data_final",
    };
  }
  const nome = limparTexto(dados.nome_arquivo);
  if (!nome) return { erro: "Digite o nome do arquivo, por exemplo RFM57.", campo: "nome_arquivo" };
  return { valor: { inicio: inicio.valor, fim: fim.valor, nome: nome } };
}

/** Corpo do pedido ao gerador (contrato em docs/lancamento_offline/especificacao.md). */
function montarPedidoGerador(planilhaId, ateLinha, janela, configuracoes) {
  return {
    planilha_id: planilhaId,
    ate_linha: ateLinha,
    data_inicial: formatarData(janela.inicio, "/"),
    data_final: formatarData(janela.fim, "/"),
    nome_arquivo: janela.nome,
    feriados_municipais: configuracoes.feriados_municipais.slice(),
    outros_dias: configuracoes.outros_dias.slice(),
    dias_com_expediente: configuracoes.dias_com_expediente.slice(),
  };
}

/** Endereço do gerador com ou sem "/" no fim: urlGerador("https://x/", "gerar") = "https://x/gerar". */
function urlGerador(base, caminho) {
  return `${String(base || "").trim().replace(/\/+$/, "")}/${caminho || ""}`;
}

/** Transforma a resposta do gerador em {ok: true, resultado} ou {ok: false, erro} pronto para mostrar. */
function interpretarResposta(status, texto, ateLinha) {
  if (status === 403) return { ok: false, erro: MENSAGEM_CHAVE_ERRADA };
  let corpo;
  try {
    corpo = JSON.parse(texto);
  } catch (erro) {
    return { ok: false, erro: MENSAGEM_GERADOR_FORA };
  }
  if (!corpo || typeof corpo !== "object") return { ok: false, erro: MENSAGEM_GERADOR_FORA };
  if (corpo.ok === false) {
    return { ok: false, erro: typeof corpo.erro === "string" && corpo.erro ? corpo.erro : MENSAGEM_GERADOR_FORA };
  }
  const ultima = corpo.ultima_linha_usada;
  // Linhas registradas à noite (gerador de antes de 12/11/2026: não manda o campo).
  const noturnas = corpo.fora_do_horario === undefined ? [] : corpo.fora_do_horario;
  const completo =
    Array.isArray(noturnas) &&
    noturnas.every((linha) => Number.isInteger(linha) && linha >= PRIMEIRA_LINHA_DADOS && linha <= ateLinha) &&
    status === 200 &&
    corpo.ok === true &&
    typeof corpo.docx_base64 === "string" &&
    corpo.docx_base64.length > 0 &&
    typeof corpo.nome_arquivo === "string" &&
    Array.isArray(corpo.ocorrencias) &&
    Number.isInteger(ultima) &&
    ultima >= PRIMEIRA_LINHA_DADOS - 1 &&
    ultima <= ateLinha;
  if (!completo) return { ok: false, erro: MENSAGEM_GERADOR_FORA };
  corpo.fora_do_horario = noturnas.filter((linha, i) => noturnas.indexOf(linha) === i).sort((a, b) => a - b);
  return { ok: true, resultado: corpo };
}

/**
 * Texto estável das linhas, para o resumo (hash) que o "Fechar o mês" confere antes de apagar.
 * Datas entram em ISO; células vazias no fim da linha não contam (uma coluna nova vazia não muda nada).
 */
function textoDasLinhas(linhas, colunaIgnorada) {
  return JSON.stringify(
    linhas.map((linha) => {
      // A caixa "Reaproveitado" não conta: marcar depois de gerar não obriga a gerar de novo.
      const valores = linha.map((v, i) =>
        i === colunaIgnorada ? "" : Object.prototype.toString.call(v) === "[object Date]" ? `data:${v.toISOString()}` : v
      );
      while (valores.length && (valores[valores.length - 1] === "" || valores[valores.length - 1] === null)) valores.pop();
      return valores;
    })
  );
}

/** Nome sem extensão que ainda não existe na pasta: nem o .docx, nem as ocorrências, nem a planilha. */
function nomeLivre(nome, existentes) {
  const ocupado = (base) => [`${base}.docx`, nomeOcorrencias(base), nomePlanilhaDoRelatorio(base)].some((arquivo) => existentes.indexOf(arquivo) >= 0);
  let base = nome;
  for (let numero = 2; ocupado(base); numero++) base = `${nome} (${numero})`;
  return base;
}

/** Planilha com os lançamentos do relatório, na pasta dele: "RFM58 - lançamentos". */
function nomePlanilhaDoRelatorio(base) {
  return `${base} - lançamentos`;
}

/**
 * Linhas da aba que entraram no relatório: o bloco (2 até a última usada), com as reaproveitadas, menos
 * as registradas à noite (essas vão para "Lançamentos Antigos", mas não estão no relatório).
 */
function linhasDoRelatorio(plano) {
  return plano.saem.filter((linha) => linha <= plano.apagarAte && plano.noturnas.indexOf(linha) < 0);
}

/** O que a janela diz da planilha do relatório depois de fechar o mês ({planilha, pasta, linhas} ou {planilha, erro}). */
function textoPlanilhaDoRelatorio(relatorio) {
  if (relatorio.erro) {
    return (
      `Não foi possível criar a planilha "${relatorio.planilha}" na pasta do relatório: ${relatorio.erro} ` +
      `O mês foi fechado e os lançamentos estão em "${NOME_PLANILHA_ANTIGOS}".`
    );
  }
  const onde = `A planilha "${relatorio.planilha}", na pasta "${relatorio.pasta}",`;
  if (relatorio.linhas === 0) return `${onde} ficou só com o cabeçalho: nenhum lançamento entrou no relatório.`;
  return `${onde} tem ${relatorio.linhas === 1 ? "o lançamento" : `os ${relatorio.linhas} lançamentos`} do relatório.`;
}

function nomeOcorrencias(base) {
  return `${base} - ocorrencias.txt`;
}

/** Arquivo de ocorrências com o mesmo cabeçalho do gerador no computador (relatorio/principal.py). */
function textoOcorrencias(nomeRelatorio, nomePlanilha, geradoEm, ocorrencias) {
  const linhas = [
    `Relatório: ${nomeRelatorio}`,
    `Planilha: ${nomePlanilha}`,
    `Gerado em: ${geradoEm}`,
    "",
    'No Word, procure por "ERRO" para encontrar as fotos que precisam ser inseridas à mão.',
    "",
  ].concat(ocorrencias.map((linha) => `- ${linha}`));
  return "\uFEFF" + linhas.join("\n") + "\n"; // com BOM, como o gerador: o Bloco de Notas abre com acentos
}

/**
 * O que a janela mostra quando o relatório fica pronto. reaproveitadas: quantas das linhas que saem são
 * reaproveitadas; noturnasReaproveitadas: as linhas registradas à noite que também são.
 */
function telaPronta(resultado, nomeDocx, plano, chegaramDurante, reaproveitadas, noturnasReaproveitadas) {
  const corte = resumoDoCorte(plano, reaproveitadas);
  // Nenhum usado e algum de dia sobrando (sobra): o período não tem vaga. Sem sobra, todos eram da noite.
  const entraram = resultado.registros_usados > 0
    ? `Entraram no relatório: ${contar(resultado.registros_usados, "lançamento", "lançamentos")}, das linhas ` +
      `${PRIMEIRA_LINHA_DADOS} a ${plano.apagarAte}.`
    : resultado.sobra || !plano.noturnas.length
      ? "Nenhum lançamento entrou no relatório: o período não tem dias com expediente."
      : "Nenhum lançamento entrou no relatório.";
  const linhasDoCorte = [entraram];
  if (plano.noturnas.length) linhasDoCorte.push(textoNoturnas(plano.noturnas, noturnasReaproveitadas));
  linhasDoCorte.push(corte.saem);
  if (corte.reaproveitadas) linhasDoCorte.push(corte.reaproveitadas);
  linhasDoCorte.push(corte.ficam);
  if (chegaramDurante > 0) {
    linhasDoCorte.push(
      chegaramDurante === 1
        ? "1 lançamento chegou durante a geração e fica na aba."
        : `${chegaramDurante} lançamentos chegaram durante a geração e ficam na aba.`
    );
  }
  const ocorrencias = resultado.ocorrencias || [];
  return {
    titulo: `Relatório pronto: ${nomeDocx}`,
    periodo: resultado.periodo || "",
    ocorrencias: ocorrencias.slice(0, MAXIMO_OCORRENCIAS_NA_TELA),
    maisOcorrencias: Math.max(0, ocorrencias.length - MAXIMO_OCORRENCIAS_NA_TELA),
    corte: plano.apagadas > 0 ? linhasDoCorte : [entraram, "Não há linhas para tirar da aba."],
    lembrete: LEMBRETE_FILA,
    podeFechar: plano.apagadas > 0,
  };
}

/** Código das funções que a janela usa no navegador: a mesma validação do Apps Script. */
function scriptDaJanela() {
  const constantes = { PRIMEIRA_LINHA_DADOS, MAXIMO_DIAS_NO_PERIODO, NOME_ABA_CONFIGURACOES };
  const expressoes = { RE_DATA_BR, RE_DIA_MES };
  const funcoes = [
    lerDataDigitada, lerDataFinal, validarJanela, diasNoPeriodo, resumoConfiguracoes,
    formatarData, chaveData, doisDigitos, limparTexto, contar,
  ];
  return Object.keys(constantes)
    .map((nome) => `var ${nome} = ${JSON.stringify(constantes[nome])};`)
    .concat(Object.keys(expressoes).map((nome) => `var ${nome} = ${expressoes[nome].toString()};`))
    .concat(funcoes.map((funcao) => funcao.toString()))
    .join("\n");
}

/** JSON que pode ir dentro de um <script> sem fechá-lo antes da hora. */
function jsonParaScript(valor) {
  return JSON.stringify(valor).replace(/</g, "\\u003c");
}

function formatarData(data, separador) {
  return [doisDigitos(data.dia), doisDigitos(data.mes), String(data.ano)].join(separador);
}

function escaparHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// ---------- Auxiliares ----------

function normalizarColuna(valor) {
  const texto = valor === null || valor === undefined ? "" : String(valor);
  return texto.split(/\s+/).filter(Boolean).join(" ").replace(/\s*:$/, "").toLowerCase();
}

function limparTexto(valor) {
  if (typeof valor === "number") valor = String(valor);
  return typeof valor === "string" ? valor.split(/\s+/).filter(Boolean).join(" ") : "";
}

function maiuscula(texto) {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** [5, 6, 7, 9] vira "linhas 5 a 7 e 9"; [4] vira "linha 4". */
function descreverLinhas(numeros) {
  const faixas = [];
  numeros.forEach((n) => {
    const ultima = faixas[faixas.length - 1];
    if (ultima && n === ultima[1] + 1) ultima[1] = n;
    else faixas.push([n, n]);
  });
  const partes = faixas.map(([de, ate]) => (de === ate ? String(de) : `${de} a ${ate}`));
  const texto = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}` : partes[0];
  return `${numeros.length === 1 ? "linha" : "linhas"} ${texto}`;
}

function contar(quantidade, singular, plural) {
  return `${quantidade} ${quantidade === 1 ? singular : plural}`;
}

function chaveData(data) {
  return data.ano * 10000 + data.mes * 100 + data.dia;
}

function doisDigitos(numero) {
  return String(numero).padStart(2, "0");
}

if (typeof module !== "undefined") {
  module.exports = {
    VERSAO_CONTRATO,
    NOME_ABA,
    NOME_PLANILHA_ANTIGOS,
    COLUNAS,
    CABECALHO,
    CAMPOS,
    FORMATOS,
    TAMANHO_MAXIMO_TEXTO,
    validarEnvio,
    lerCampo,
    lerDataServico,
    lerDataIso,
    lerFoto,
    nomeSubpasta,
    nomeArquivoFoto,
    textoFotos,
    posicoesColunas,
    cabecalhoArrumado,
    montarLinha,
    extrairIdDrive,
    respostaErro,
    lerDataDigitada,
    lerDataFinal,
    planoFechamento,
    escaparHtml,
    NOME_PASTA_RELATORIOS,
    NOME_ABA_CONFIGURACOES,
    COLUNAS_CONFIGURACOES,
    MENSAGEM_GERADOR_FORA,
    MENSAGEM_CHAVE_ERRADA,
    resumoDoCorte,
    textoNoturnas,
    textoConclusao,
    alinharColunas,
    marcarReaproveitadas,
    descreverLinhas,
    encaixarLinhas,
    lerConfiguracoes,
    lerDiaMes,
    resumoConfiguracoes,
    sugestoes,
    proximoNome,
    validarJanela,
    montarPedidoGerador,
    urlGerador,
    interpretarResposta,
    textoDasLinhas,
    nomeLivre,
    nomePlanilhaDoRelatorio,
    linhasDoRelatorio,
    textoPlanilhaDoRelatorio,
    textoOcorrencias,
    telaPronta,
    scriptDaJanela,
    jsonParaScript,
  };
}
