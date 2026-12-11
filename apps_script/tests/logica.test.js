// Testes da lógica pura (node --test apps_script/tests/).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../Logica.gs");

const JPEG = "/9j/4AAQSkZJRgABAQ==";
const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

function envioValido(mudancas) {
  return Object.assign(
    {
      versao: 2,
      id: ID,
      registrado_em: "2026-10-30T14:05:00-03:00",
      logradouro: "  Rua  Barão de Vila Franca ",
      bairro: "Centro",
      numero: "s/n",
      data: "2026-10-30",
      foto_antes: { tipo: "image/jpeg", base64: JPEG },
      foto_depois: { tipo: "image/jpeg", base64: JPEG },
    },
    mudancas
  );
}

test("envio válido é limpo e mantém o número como texto", () => {
  const { erros, envio } = L.validarEnvio(envioValido({ numero: "03" }));
  assert.deepEqual(erros, []);
  const { logradouro, bairro, numero, data, lampada, lampada_qtd } = envio.valores;
  assert.deepEqual([logradouro, bairro, numero, lampada, lampada_qtd], ["Rua Barão de Vila Franca", "Centro", "03", "", ""]);
  assert.deepEqual([data.getFullYear(), data.getMonth() + 1, data.getDate()], [2026, 10, 30]);
  assert.deepEqual(Object.keys(envio.valores), L.CAMPOS.map((c) => c.chave));
  assert.equal(envio.dataRegistro.toISOString(), "2026-10-30T17:05:00.000Z");
  assert.equal(envio.fotoAntes, JPEG);
});

test("número digitado como número vira texto", () => {
  assert.equal(L.validarEnvio(envioValido({ numero: 123 })).envio.valores.numero, "123");
});

test("corpo vazio ou que não é objeto", () => {
  for (const dados of [null, undefined, "texto", 5, []]) {
    assert.deepEqual(L.validarEnvio(dados).erros, ["O envio chegou vazio ou com defeito."]);
  }
});

test("junta todos os erros, em pt-BR", () => {
  const { erros, envio } = L.validarEnvio(
    envioValido({ versao: 1, id: "abc", registrado_em: "30/10/2026", logradouro: " ", bairro: undefined, numero: "", foto_antes: null })
  );
  assert.equal(envio, undefined);
  assert.equal(erros.length, 6);
  assert.match(erros[0], /versões diferentes \(app: 1, planilha: 2\)/);
  assert.match(erros[1], /identificação/);
  assert.match(erros[2], /data e hora/);
  assert.deepEqual(erros.slice(3), ["Falta o logradouro.", "Falta o bairro.", "Falta a foto do antes."]);
});

test("Nº vazio ou só com espaços vira s/n", () => {
  assert.equal(L.validarEnvio(envioValido({ numero: "" })).envio.valores.numero, "s/n");
  assert.equal(L.validarEnvio(envioValido({ numero: "   " })).envio.valores.numero, "s/n");
  assert.equal(L.validarEnvio(envioValido({ numero: undefined })).envio.valores.numero, "s/n");
});

test("data do serviço: obrigatória e válida", () => {
  assert.deepEqual(L.validarEnvio(envioValido({ data: "" })).erros, ["Falta a data do serviço."]);
  assert.match(L.validarEnvio(envioValido({ data: "2026-02-30" })).erros[0], /^A data do serviço está com defeito \(veio "2026-02-30"\)/);
  assert.equal(L.lerDataServico("30/10/2026"), null);
  assert.equal(L.lerDataServico("2026-10-30").getDate(), 30);
});

test("quantidades viram número; vazio fica em branco", () => {
  const campo = { chave: "x", nome: "a quantidade de lâmpadas", tipo: "numero" };
  assert.deepEqual(L.lerCampo(campo, "06"), { valor: 6 });
  assert.deepEqual(L.lerCampo(campo, " 1,5 "), { valor: 1.5 });
  assert.deepEqual(L.lerCampo(campo, 2), { valor: 2 });
  assert.deepEqual(L.lerCampo(campo, ""), { valor: "" });
  assert.deepEqual(L.lerCampo(campo, "06 metros"), { erro: 'A quantidade de lâmpadas precisa ser um número (veio "06 metros").' });
});

test("texto longo demais", () => {
  const { erros } = L.validarEnvio(envioValido({ bairro: "x".repeat(L.TAMANHO_MAXIMO_TEXTO + 1) }));
  assert.deepEqual(erros, ["O bairro passou de 300 letras."]);
});

test("data sem fuso é recusada", () => {
  assert.equal(L.lerDataIso("2026-10-30T14:05:00"), null);
  assert.equal(L.lerDataIso("2026-13-40T14:05:00-03:00"), null);
  assert.ok(L.lerDataIso("2026-10-30T14:05:00.123Z"));
});

test("fotos: tipo, defeito, prefixo data: e tamanho", () => {
  assert.match(L.lerFoto({ tipo: "image/png", base64: JPEG }, "a foto do antes").erro, /^A foto do antes não está em JPEG/);
  assert.match(L.lerFoto({ tipo: "image/jpeg", base64: "iVBORw0KGgo=" }, "a foto do antes").erro, /com defeito/);
  assert.match(L.lerFoto({ tipo: "image/jpeg", base64: "/9j/!!!!" }, "a foto do antes").erro, /com defeito/);
  assert.equal(L.lerFoto({ tipo: "image/jpeg", base64: "data:image/jpeg;base64," + JPEG }, "x").base64, JPEG);
  const grande = "/9j/" + "A".repeat(14 * 1024 * 1024);
  assert.match(L.lerFoto({ tipo: "image/jpeg", base64: grande }, "a foto do depois").erro, /grande demais \(10,5 MB/);
});

test("nomes de pasta e de arquivo usam a data do celular", () => {
  // 23h no celular (-03:00) já é dia 31 em UTC; vale a data do celular.
  const quando = "2026-10-31T23:30:00-03:00";
  assert.equal(L.nomeSubpasta(quando), "2026-10");
  assert.equal(L.nomeArquivoFoto(quando, ID, "antes"), `2026-10-31_${ID}_antes.jpg`);
});

test("links no formato do Forms", () => {
  assert.equal(
    L.textoFotos("A1", "B2"),
    "https://drive.google.com/open?id=A1, https://drive.google.com/open?id=B2"
  );
});

test("linha segue o cabeçalho da aba, mesmo com colunas extras ou fora de ordem", () => {
  const { envio } = L.validarEnvio(envioValido());
  const recebido = new Date("2026-10-30T18:00:00Z");
  const completa = L.montarLinha(L.CABECALHO, envio, "A", "B", recebido);
  assert.equal(completa.length, L.CABECALHO.length);
  assert.deepEqual(completa.slice(0, 4), [envio.dataRegistro, "Rua Barão de Vila Franca", "Centro", "s/n"]);
  assert.equal(completa[4], envio.valores.data);
  assert.equal(completa[5], "https://drive.google.com/open?id=A, https://drive.google.com/open?id=B");
  assert.deepEqual(completa.slice(6, -4), new Array(L.CABECALHO.length - 10).fill("")); // material não usado
  assert.deepEqual(completa.slice(-4), [ID, recebido, "", ""]); // "Reaproveitado" e "Foto de dia" desmarcadas
  const cabecalho = ["ID", "Observação", "Nº", "Logradouro", "Bairro", "Fotos (antes e depois)", "Carimbo de data/hora", "Recebido em"];
  const linha = L.montarLinha(cabecalho, envio, "A", "B", recebido);
  assert.equal(linha[0], ID);
  assert.equal(linha[1], "");
  assert.equal(linha[2], "s/n");
});

test("títulos do Forms, com \":\" e maiúsculas diferentes, são reconhecidos", () => {
  const { indices, faltando } = L.posicoesColunas([
    "carimbo de data/hora", "Logradouro:", " BAIRRO : ", "Nº", "Fotos (antes e depois)", "ID", "Recebido em",
  ]);
  assert.equal(faltando.indexOf("Logradouro"), -1);
  assert.equal(faltando.indexOf("Bairro"), -1);
  assert.equal(indices.logradouro, 1);
  assert.equal(indices.bairro, 2);
});

test("colunas que faltam no cabeçalho", () => {
  const { faltando } = L.posicoesColunas(["Logradouro", " Bairro ", null]);
  assert.deepEqual(faltando.slice(0, 4), ["Carimbo de data/hora", "Nº", "Data", "Fotos (antes e depois)"]);
  assert.deepEqual(faltando.slice(-4), ["ID", "Recebido em", "Reaproveitado", "Foto de dia"]);
  assert.equal(faltando.length, L.CABECALHO.length - 2);
});

test("cabeçalho arrumado: ordem do código e colunas extras no fim", () => {
  assert.deepEqual(L.cabecalhoArrumado(["ID", "Obs", "Logradouro:", "", "Nº"]), L.CABECALHO.concat(["Obs"]));
  assert.deepEqual(L.cabecalhoArrumado(L.CABECALHO), L.CABECALHO);
});

test("código da pasta a partir do link ou do código", () => {
  const codigo = "1AbCdEfGhIjKlMnOpQrStUvWxYz";
  assert.equal(L.extrairIdDrive(codigo), codigo);
  assert.equal(L.extrairIdDrive(` https://drive.google.com/drive/folders/${codigo}?usp=sharing `), codigo);
  assert.equal(L.extrairIdDrive(`https://drive.google.com/drive/u/0/folders/${codigo}`), codigo);
  assert.equal(L.extrairIdDrive(`https://drive.google.com/open?id=${codigo}`), codigo);
  assert.equal(L.extrairIdDrive(""), "");
  assert.equal(L.extrairIdDrive(null), "");
  assert.equal(L.extrairIdDrive("pasta das fotos"), "");
});

test("resposta de erro sempre diz se é temporário", () => {
  assert.deepEqual(L.respostaErro("x"), { ok: false, erro: "x", temporario: false });
  assert.deepEqual(L.respostaErro("x", true), { ok: false, erro: "x", temporario: true });
});

test("datas digitadas no Fechar mês", () => {
  assert.deepEqual(L.lerDataDigitada(" 27/09/2026 ").valor, { dia: 27, mes: 9, ano: 2026 });
  assert.deepEqual(L.lerDataDigitada("1/2/2026").valor, { dia: 1, mes: 2, ano: 2026 });
  for (const texto of ["31/02/2026", "2026-09-27", "27/9/26", "", null]) {
    assert.match(L.lerDataDigitada(texto).erro, /DD\/MM\/AAAA/);
  }
  const inicio = { dia: 27, mes: 9, ano: 2026 };
  assert.match(L.lerDataFinal("26/09/2026", inicio).erro, /antes da inicial \(27\/09\/2026\)/);
  assert.deepEqual(L.lerDataFinal("27/09/2026", inicio).valor, inicio);
  assert.deepEqual(L.lerDataFinal("26/10/2026", inicio).valor, { dia: 26, mes: 10, ano: 2026 });
});

test("plano do fechamento com sobra e sem sobra", () => {
  const plano = L.planoFechamento(121, 131);
  assert.deepEqual([plano.apagarDe, plano.apagarAte, plano.bloco, plano.apagadas, plano.ficam], [2, 121, 120, 120, 10]);
  assert.deepEqual(plano.linhasQueFicam, [122, 123, 124, 125, 126, 127, 128, 129, 130, 131]);
  assert.deepEqual([plano.abaixo, plano.noturnas], [[], []]);
  const semSobra = L.planoFechamento(131, 131);
  assert.equal(semSobra.apagadas, 130);
  assert.equal(semSobra.ficam, 0);
});

test("plano do fechamento: as registradas à noite saem de qualquer linha", () => {
  const plano = L.planoFechamento(4, 8, [3, 6, 8]);
  assert.deepEqual(plano.saem, [2, 3, 4, 6, 8]);
  assert.deepEqual([plano.bloco, plano.abaixo, plano.noturnas, plano.apagadas], [3, [6, 8], [3, 6, 8], 5]);
  assert.deepEqual([plano.linhasQueFicam, plano.ficam], [[5, 7], 2]);
  const nenhumaUsada = L.planoFechamento(1, 4, [3]); // nada entrou no relatório
  assert.deepEqual([nenhumaUsada.bloco, nenhumaUsada.saem, nenhumaUsada.linhasQueFicam], [0, [3], [2, 4]]);
});

test("frases do corte da aba", () => {
  const corte = L.resumoDoCorte(L.planoFechamento(121, 131), 0);
  assert.equal(corte.saem, 'Saem desta aba e vão para o fim da planilha "Lançamentos Antigos": linhas 2 a 121 (120 linhas).');
  assert.equal(corte.ficam, "Ficam só nesta aba, para o próximo relatório: linhas 122 a 131 (10 linhas). Elas vão subir para o começo da aba.");
  assert.equal(corte.reaproveitadas, "");
  const vazio = L.resumoDoCorte(L.planoFechamento(2, 2), 0);
  assert.equal(vazio.saem, 'Saem desta aba e vão para o fim da planilha "Lançamentos Antigos": linha 2 (1 linha).');
  assert.match(vazio.ficam, /a aba ficará vazia/);
  const comNoturnas = L.resumoDoCorte(L.planoFechamento(4, 8, [3, 6, 8]), 0);
  assert.equal(comNoturnas.saem, 'Saem desta aba e vão para o fim da planilha "Lançamentos Antigos": linhas 2 a 4, 6 e 8 (5 linhas).');
  assert.equal(comNoturnas.ficam, "Ficam só nesta aba, para o próximo relatório: linhas 5 e 7 (2 linhas). Elas vão subir para o começo da aba.");
});

test("colunas da planilha Lançamentos Antigos: pelo título, novas no fim", () => {
  // Planilha antiga ainda vazia: fica com o cabeçalho da principal (sem as colunas sem título).
  assert.deepEqual(L.alinharColunas([], ["Carimbo", "Logradouro", "", "Nº"]), {
    cabecalho: ["Carimbo", "Logradouro", "Nº"],
    destino: [0, 1, -1, 2],
  });
  // Mesmo cabeçalho: nada muda.
  assert.deepEqual(L.alinharColunas(["A", "B", "", ""], ["A", "B"]), { cabecalho: ["A", "B"], destino: [0, 1] });
  // Coluna nova na principal (um campo novo) e ordem diferente; títulos do Forms ("Bairro:") batem.
  assert.deepEqual(L.alinharColunas(["Logradouro", "Bairro:", "ID"], ["ID", "Logradouro", "Bairro", "Material"]), {
    cabecalho: ["Logradouro", "Bairro:", "ID", "Material"],
    destino: [2, 0, 1, 3],
  });
  assert.deepEqual(L.encaixarLinhas([["id1", "Rua 1", "Centro", "LED"], ["id2", "Rua 2"]], [2, 0, 1, 3], 5, ""), [
    ["Rua 1", "Centro", "id1", "LED", ""],
    ["Rua 2", "", "id2", "", ""],
  ]);
});

test("escapar HTML", () => {
  assert.equal(L.escaparHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
});

// ---------- Fechar mês com o gerador ----------

const vm = require("node:vm");

test("aba Configurações: texto, datas que o Planilhas converteu e células vazias", () => {
  const lido = L.lerConfiguracoes([
    ["12/06", "20/11/2026", ""],
    ["", "", "24/12/2026"], // datas convertidas chegam já formatadas pelo Codigo.gs
    [" 1/1 ", null, undefined],
    ["12/06", "", ""], // repetida
    ["29/02", "", ""],
  ]);
  assert.deepEqual(lido.valor, {
    feriados_municipais: ["12/06", "01/01", "29/02"],
    outros_dias: ["20/11/2026"],
    dias_com_expediente: ["24/12/2026"],
  });
  assert.deepEqual(L.lerConfiguracoes([]).valor, { feriados_municipais: [], outros_dias: [], dias_com_expediente: [] });
});

test("aba Configurações: erro diz a coluna e a linha", () => {
  assert.equal(
    L.lerConfiguracoes([["12/06"], [""], ["12/6/2026"]]).erro,
    'Configurações, coluna Feriados municipais, linha 4: use DD/MM, por exemplo 12/06 (está "12/6/2026").'
  );
  assert.match(L.lerConfiguracoes([["", "31/11/2026"]]).erro, /^Configurações, coluna Outros dias sem expediente, linha 2: use DD\/MM\/AAAA/);
  assert.match(L.lerConfiguracoes([["", "", "24/12"]]).erro, /coluna Dias com expediente, linha 2/);
  assert.match(L.lerConfiguracoes([["30/02"]]).erro, /linha 2: use DD\/MM/);
});

test("resumo da aba Configurações na janela", () => {
  const config = { feriados_municipais: ["12/06"], outros_dias: ["20/11/2026", "05/01/2027"], dias_com_expediente: [] };
  const inicio = { dia: 27, mes: 10, ano: 2026 };
  const fim = { dia: 26, mes: 11, ano: 2026 };
  assert.equal(
    L.resumoConfiguracoes(config, inicio, fim),
    "Feriados municipais: 12/06. Outros dias sem expediente no período: 20/11/2026. " +
      "Dias com expediente no período: nenhum. Para mudar, edite a aba Configurações."
  );
  assert.match(L.resumoConfiguracoes(config, null, null), /Outros dias sem expediente: 20\/11\/2026, 05\/01\/2027\./);
});

test("sugestões a partir do último fechamento", () => {
  assert.deepEqual(L.sugestoes({ data_final: "26/10/2026", nome: "RFM57" }), {
    data_inicial: "27/10/2026",
    data_final: "26/11/2026",
    nome_arquivo: "RFM58",
  });
  assert.deepEqual(L.sugestoes({ data_final: "31/12/2026", nome: "RFM 9" }), {
    data_inicial: "01/01/2027",
    data_final: "31/01/2027",
    nome_arquivo: "RFM 10",
  });
  assert.equal(L.sugestoes({ data_final: "30/01/2027", nome: "" }).data_final, "27/02/2027"); // 31/01 + 1 mês = 28/02
  assert.deepEqual(L.sugestoes(null), { data_inicial: "", data_final: "", nome_arquivo: "" });
  assert.equal(L.proximoNome("RFM09"), "RFM10");
  assert.equal(L.proximoNome("Relatório de outubro"), "Relatório de outubro");
});

test("validação da janela", () => {
  const ok = L.validarJanela({ data_inicial: "27/09/2026", data_final: "26/10/2026", nome_arquivo: " RFM57 " });
  assert.deepEqual(ok.valor, { inicio: { dia: 27, mes: 9, ano: 2026 }, fim: { dia: 26, mes: 10, ano: 2026 }, nome: "RFM57" });
  const casos = [
    [{ data_inicial: "2026-09-27", data_final: "26/10/2026", nome_arquivo: "x" }, "data_inicial", /DD\/MM\/AAAA/],
    [{ data_inicial: "27/09/2026", data_final: "26/09/2026", nome_arquivo: "x" }, "data_final", /antes da inicial/],
    [{ data_inicial: "01/01/2026", data_final: "04/03/2026", nome_arquivo: "x" }, "data_final", /tem 63 dias; o máximo é 62/],
    [{ data_inicial: "27/09/2026", data_final: "26/10/2026", nome_arquivo: "  " }, "nome_arquivo", /nome do arquivo/],
  ];
  for (const [dados, campo, mensagem] of casos) {
    const erro = L.validarJanela(dados);
    assert.equal(erro.campo, campo);
    assert.match(erro.erro, mensagem);
  }
  assert.ok(L.validarJanela({ data_inicial: "01/01/2026", data_final: "03/03/2026", nome_arquivo: "x" }).valor); // 62 dias
});

test("a janela roda a mesma validação no navegador", () => {
  const navegador = vm.createContext({});
  vm.runInContext(L.scriptDaJanela(), navegador);
  const dados = { data_inicial: "27/09/2026", data_final: "26/09/2026", nome_arquivo: "RFM57" };
  const noNavegador = (codigo) => JSON.parse(vm.runInContext(`JSON.stringify(${codigo})`, navegador));
  assert.deepEqual(noNavegador(`validarJanela(${JSON.stringify(dados)})`), L.validarJanela(dados));
  const certo = { data_inicial: "27/09/2026", data_final: "26/10/2026", nome_arquivo: "RFM57" };
  assert.deepEqual(noNavegador(`validarJanela(${JSON.stringify(certo)})`), L.validarJanela(certo));
  const config = { feriados_municipais: ["12/06"], outros_dias: [], dias_com_expediente: [] };
  assert.equal(vm.runInContext(`resumoConfiguracoes(${JSON.stringify(config)}, null, null)`, navegador), L.resumoConfiguracoes(config, null, null));
  assert.equal(L.jsonParaScript({ texto: "</script>" }), '{"texto":"\\u003c/script>"}');
});

test("pedido ao gerador e endereço com ou sem barra no fim", () => {
  const janela = L.validarJanela({ data_inicial: "27/09/2026", data_final: "26/10/2026", nome_arquivo: "RFM57" }).valor;
  const config = { feriados_municipais: ["12/06"], outros_dias: [], dias_com_expediente: ["24/12/2026"] };
  assert.deepEqual(L.montarPedidoGerador("ID_PLANILHA", 131, janela, config), {
    planilha_id: "ID_PLANILHA",
    ate_linha: 131,
    data_inicial: "27/09/2026",
    data_final: "26/10/2026",
    nome_arquivo: "RFM57",
    feriados_municipais: ["12/06"],
    outros_dias: [],
    dias_com_expediente: ["24/12/2026"],
  });
  assert.equal(L.urlGerador("https://x.on.aws/", "gerar"), "https://x.on.aws/gerar");
  assert.equal(L.urlGerador(" https://x.on.aws ", "gerar"), "https://x.on.aws/gerar");
  assert.equal(L.urlGerador("https://x.on.aws//", ""), "https://x.on.aws/");
});

test("resposta do gerador: ok, ok false, 403, 500 e o que não é JSON", () => {
  const sucesso = { ok: true, nome_arquivo: "RFM57", docx_base64: "UEs=", registros_usados: 120, ultima_linha_usada: 121, sobra: null, ocorrencias: [] };
  // Gerador de antes, sem "fora_do_horario": nenhuma linha registrada à noite.
  assert.deepEqual(L.interpretarResposta(200, JSON.stringify(sucesso), 131), { ok: true, resultado: Object.assign({ fora_do_horario: [] }, sucesso) });
  const comNoturnas = L.interpretarResposta(200, JSON.stringify(Object.assign({}, sucesso, { fora_do_horario: [125, 4, 4] })), 131);
  assert.deepEqual(comNoturnas.resultado.fora_do_horario, [4, 125]);
  for (const errado of [2, [1], [132], [4.5], ["4"], null]) {
    const texto = JSON.stringify(Object.assign({}, sucesso, { fora_do_horario: errado }));
    assert.deepEqual(L.interpretarResposta(200, texto, 131), { ok: false, erro: L.MENSAGEM_GERADOR_FORA }, JSON.stringify(errado));
  }
  assert.deepEqual(L.interpretarResposta(400, '{"ok": false, "erro": "Data inválida."}', 131), { ok: false, erro: "Data inválida." });
  assert.deepEqual(L.interpretarResposta(403, '{"ok": false, "erro": "Acesso negado."}', 131), { ok: false, erro: L.MENSAGEM_CHAVE_ERRADA });
  assert.equal(
    L.interpretarResposta(500, '{"ok": false, "erro": "Erro inesperado no gerador. Avise quem mantém o programa."}', 131).erro,
    "Erro inesperado no gerador. Avise quem mantém o programa."
  );
  for (const [status, texto] of [[500, "Internal Server Error"], [502, '{"Message": "Internal server error"}'], [200, "<html>"], [200, "null"]]) {
    assert.deepEqual(L.interpretarResposta(status, texto, 131), { ok: false, erro: L.MENSAGEM_GERADOR_FORA });
  }
  // Resposta "ok" com a linha fora da faixa pedida não serve para apagar nada.
  assert.equal(L.interpretarResposta(200, JSON.stringify(Object.assign({}, sucesso, { ultima_linha_usada: 140 })), 131).ok, false);
});

test("resumo das linhas (hash) é estável e muda com qualquer edição", () => {
  const data = new Date("2026-10-30T17:05:00Z");
  const linhas = [[data, "Rua 1", "Centro", "01", 2, ""], [new Date(data), "Rua 2", "", "s/n", "", ""]];
  const texto = L.textoDasLinhas(linhas);
  assert.equal(L.textoDasLinhas(JSON.parse(JSON.stringify(linhas)).map((l, i) => [new Date(linhas[i][0])].concat(l.slice(1)))), texto);
  assert.equal(L.textoDasLinhas(linhas.map((l) => l.concat(["", ""]))), texto); // coluna nova vazia não muda nada
  for (const mudanca of [[0, 1, "Rua 1 "], [1, 3, "S/N"], [0, 4, "2"], [1, 0, new Date("2026-10-30T17:05:01Z")]]) {
    const editadas = linhas.map((l) => l.slice());
    editadas[mudanca[0]][mudanca[1]] = mudanca[2];
    assert.notEqual(L.textoDasLinhas(editadas), texto);
  }
  assert.notEqual(L.textoDasLinhas(linhas.slice(1)), texto);
});

test("nome livre na pasta dos relatórios", () => {
  assert.equal(L.nomeLivre("RFM57", []), "RFM57");
  assert.equal(L.nomeLivre("RFM57", ["RFM57.docx", "RFM57 (2).docx"]), "RFM57 (3)");
  assert.equal(L.nomeLivre("RFM57", ["RFM57 - ocorrencias.txt"]), "RFM57 (2)");
  assert.equal(L.nomeLivre("RFM57", ["RFM58.docx", "RFM57.pdf"]), "RFM57");
  assert.equal(L.nomeLivre("RFM57", ["RFM57 - lançamentos"]), "RFM57 (2)"); // a planilha do relatório também conta
  assert.equal(L.nomePlanilhaDoRelatorio("RFM57 (2)"), "RFM57 (2) - lançamentos");
});

test("planilha do relatório: só as linhas que entraram nele, e o texto da janela", () => {
  // Bloco 2 a 6, registradas à noite 3 e 8 (a 8 fica abaixo do corte): entram 2, 4, 5 e 6.
  assert.deepEqual(L.linhasDoRelatorio(L.planoFechamento(6, 9, [3, 8])), [2, 4, 5, 6]);
  assert.deepEqual(L.linhasDoRelatorio(L.planoFechamento(1, 5, [4])), []); // nenhum lançamento usado
  const pasta = { planilha: "RFM58 - lançamentos", pasta: "Relatórios/RFM58" };
  assert.equal(
    L.textoPlanilhaDoRelatorio(Object.assign({ linhas: 1 }, pasta)),
    'A planilha "RFM58 - lançamentos", na pasta "Relatórios/RFM58", tem o lançamento do relatório.'
  );
  assert.equal(
    L.textoPlanilhaDoRelatorio(Object.assign({ linhas: 0 }, pasta)),
    'A planilha "RFM58 - lançamentos", na pasta "Relatórios/RFM58", ficou só com o cabeçalho: nenhum lançamento entrou no relatório.'
  );
  assert.equal(
    L.textoPlanilhaDoRelatorio({ planilha: "RFM58 - lançamentos", erro: "Sem espaço no Drive." }),
    'Não foi possível criar a planilha "RFM58 - lançamentos" na pasta do relatório: Sem espaço no Drive. ' +
      'O mês foi fechado e os lançamentos estão em "Lançamentos Antigos".'
  );
});

test("arquivo de ocorrências com o cabeçalho do gerador", () => {
  const texto = L.textoOcorrencias("RFM57.docx", "Lançamentos", "26/10/2026 17:30", ["linha 3: foto ANTES", "sobra"]);
  assert.equal(
    texto,
    "\uFEFFRelatório: RFM57.docx\nPlanilha: Lançamentos\nGerado em: 26/10/2026 17:30\n\n" +
      'No Word, procure por "ERRO" para encontrar as fotos que precisam ser inseridas à mão.\n\n' +
      "- linha 3: foto ANTES\n- sobra\n"
  );
});

test("tela de relatório pronto", () => {
  const ocorrencias = Array.from({ length: 18 }, (_, i) => `ocorrência ${i + 1}`);
  const resultado = { registros_usados: 120, ocorrencias, periodo: "27/09/2026 a 26/10/2026 (30 dias, 20 com expediente = 120 atividades)" };
  const tela = L.telaPronta(resultado, "RFM57.docx", L.planoFechamento(121, 133), 2);
  assert.equal(tela.titulo, "Relatório pronto: RFM57.docx");
  assert.equal(tela.ocorrencias.length, 15);
  assert.equal(tela.maisOcorrencias, 3);
  assert.deepEqual(tela.corte, [
    "Entraram no relatório: 120 lançamentos, das linhas 2 a 121.",
    'Saem desta aba e vão para o fim da planilha "Lançamentos Antigos": linhas 2 a 121 (120 linhas).',
    "Ficam só nesta aba, para o próximo relatório: linhas 122 a 133 (12 linhas). Elas vão subir para o começo da aba.",
    "2 lançamentos chegaram durante a geração e ficam na aba.",
  ]);
  assert.equal(tela.lembrete, "Confira se o celular do técnico mostra a fila vazia antes de continuar.");
  assert.equal(tela.podeFechar, true);

  const nada = L.telaPronta({ registros_usados: 0, ocorrencias: [] }, "X.docx", L.planoFechamento(1, 5), 0);
  assert.equal(nada.podeFechar, false);
  assert.equal(nada.corte[0], "Nenhum lançamento entrou no relatório: o período não tem dias com expediente.");
});

test("conclusão do fechamento", () => {
  assert.equal(
    L.textoConclusao(L.planoFechamento(4, 6), { arquivadas: 3 }),
    '3 linha(s) foram para a planilha "Lançamentos Antigos". 2 linha(s) ficaram na aba para o próximo relatório.'
  );
  assert.equal(
    L.textoConclusao(L.planoFechamento(6, 6), { arquivadas: 5 }),
    '5 linha(s) foram para a planilha "Lançamentos Antigos". A aba ficou vazia, só com o cabeçalho.'
  );
  const plano = L.planoFechamento(4, 8, [3, 6]);
  assert.equal(
    L.textoConclusao(plano, { arquivadas: 4, noturnas: 2 }),
    '4 linha(s) foram para a planilha "Lançamentos Antigos" (2 registradas à noite, com a célula das fotos em preto). ' +
      "3 linha(s) ficaram na aba para o próximo relatório."
  );
  assert.equal(
    L.textoConclusao(plano, { arquivadas: 3, noturnas: 1, ficaram: [6] }),
    '3 linha(s) foram para a planilha "Lançamentos Antigos" (1 registrada à noite, com a célula das fotos em preto). ' +
      "1 linha registrada à noite não pôde sair da aba agora: sai no próximo fechamento. 4 linha(s) ficaram na aba para o próximo relatório."
  );
  // Nem a cópia deu para tirar de Lançamentos Antigos: fica nos dois lugares até o próximo fechamento.
  assert.equal(
    L.textoConclusao(plano, { arquivadas: 4, noturnas: 2, ficaram: [6], repetidas: [6] }),
    '4 linha(s) foram para a planilha "Lançamentos Antigos" (2 registradas à noite, com a célula das fotos em preto). ' +
      '1 linha registrada à noite não pôde sair da aba agora: sai no próximo fechamento. Ela também ficou em "Lançamentos Antigos" ' +
      "e não será copiada de novo. 4 linha(s) ficaram na aba para o próximo relatório."
  );
  assert.match(
    L.textoConclusao(L.planoFechamento(1, 8, [3, 6]), { arquivadas: 1, noturnas: 1, ficaram: [3, 6], repetidas: [6] }),
    /2 linhas registradas à noite não puderam sair da aba agora: saem no próximo fechamento\. 1 delas também ficou em "Lançamentos Antigos" e não será copiada de novo\./
  );
});

// ---------- Lançamentos reaproveitados ----------

test("reaproveitadas: caixa marcada, ou mesmo ID ou mesmas fotos de Lançamentos Antigos", () => {
  const indices = L.posicoesColunas(L.CABECALHO).indices;
  const linha = (mudancas) => {
    const valores = L.CABECALHO.map(() => "");
    Object.keys(mudancas).forEach((chave) => (valores[indices[chave]] = mudancas[chave]));
    return valores;
  };
  const arquivados = { ids: [" 0F8FAD5B-D9CB-469F-A165-70867728950E "], fotos: ["https://drive.google.com/open?id=A,  https://drive.google.com/open?id=B"] };
  const linhas = [
    linha({ reaproveitado: true }),
    linha({ reaproveitado: "TRUE" }),
    linha({ reaproveitado: false, id: ID }), // mesmo ID (maiúsculas e espaços não importam)
    linha({ fotos: "https://drive.google.com/open?id=A, https://drive.google.com/open?id=B" }), // do Forms, sem ID
    linha({ id: "outro", fotos: "https://drive.google.com/open?id=C" }),
    linha({}), // sem ID nem fotos: não confunde com nada
  ];
  assert.deepEqual(L.marcarReaproveitadas(linhas, indices, arquivados), [true, true, true, true, false, false]);
  assert.deepEqual(L.marcarReaproveitadas([["x"]], {}, { ids: [], fotos: [] }), [false]); // aba sem as colunas
});

test("reaproveitadas no corte, na tela e na conclusão", () => {
  const plano = L.planoFechamento(6, 8);
  assert.equal(L.resumoDoCorte(plano, 2).reaproveitadas, '2 dessas linhas são reaproveitadas: saem desta aba, mas não vão de novo para "Lançamentos Antigos".');
  assert.match(L.resumoDoCorte(plano, 1).reaproveitadas, /^1 dessas linhas é reaproveitada: sai desta aba, mas não vai de novo/);
  assert.equal(L.resumoDoCorte(plano, 0).reaproveitadas, "");
  assert.ok(L.telaPronta({ registros_usados: 5, ocorrencias: [] }, "X.docx", plano, 0, 2).corte.some((t) => /2 dessas linhas são reaproveitadas/.test(t)));
  assert.equal(
    L.textoConclusao(plano, { arquivadas: 3, reaproveitadas: 2 }),
    '3 linha(s) foram para a planilha "Lançamentos Antigos". 2 linha(s) reaproveitada(s) saíram da aba sem ir de novo para ' +
      '"Lançamentos Antigos". 2 linha(s) ficaram na aba para o próximo relatório.'
  );
  assert.match(L.textoConclusao(L.planoFechamento(3, 3), { arquivadas: 0, reaproveitadas: 2 }), /^2 linha\(s\) reaproveitada\(s\) saíram da aba/); // nenhuma foi
});

test("a caixa Reaproveitado não conta no resumo das linhas (hash)", () => {
  const linhas = [["Rua 1", "01", false], ["Rua 2", "02", ""]];
  const marcadas = [["Rua 1", "01", true], ["Rua 2", "02", true]];
  assert.equal(L.textoDasLinhas(marcadas, 2), L.textoDasLinhas(linhas, 2));
  assert.notEqual(L.textoDasLinhas(marcadas), L.textoDasLinhas(linhas));
});

test("descrever linhas selecionadas", () => {
  assert.equal(L.descreverLinhas([4]), "linha 4");
  assert.equal(L.descreverLinhas([3, 4, 6]), "linhas 3 a 4 e 6");
  assert.equal(L.descreverLinhas([2, 3, 4, 8, 10, 11]), "linhas 2 a 4, 8 e 10 a 11");
});


// ---------- Lançamentos registrados à noite ----------

test("caixa Foto de dia: coluna do escritório, vazia nos lançamentos do app", () => {
  assert.equal(L.COLUNAS.foto_de_dia, "Foto de dia");
  assert.equal(L.FORMATOS.foto_de_dia, null);
  assert.ok(!L.CABECALHO.some((titulo) => /hor[aá]rio/i.test(titulo))); // vale o "Carimbo de data/hora": sem colunas a mais
  const { envio } = L.validarEnvio(envioValido());
  const linha = L.montarLinha(L.CABECALHO, envio, "A", "B", new Date());
  assert.equal(linha[L.CABECALHO.indexOf("Foto de dia")], "");
  assert.equal(linha.length, L.CABECALHO.length);
});

test("janela avisa quais ficaram fora por terem sido registrados à noite", () => {
  const plano = L.planoFechamento(14, 17, [4, 16]);
  const tela = L.telaPronta({ registros_usados: 12, ocorrencias: [], fora_do_horario: [4, 16] }, "X.docx", plano, 0, 0);
  assert.equal(
    tela.corte[1],
    "2 lançamentos ficaram fora do relatório por terem sido registrados à noite, fora das 5:45 às 18:15 (linhas 4 e 16; veja as ocorrências). " +
      'Eles vão para "Lançamentos Antigos" com a célula das fotos em preto. ' +
      'Se as fotos têm luz do dia (dias de verão), marque a caixa "Foto de dia" na linha e gere de novo.'
  );
  assert.equal(tela.corte[2], 'Saem desta aba e vão para o fim da planilha "Lançamentos Antigos": linhas 2 a 14 e 16 (14 linhas).');
  assert.match(L.textoNoturnas([4]), /^1 lançamento ficou fora do relatório por ter sido registrado à noite, .*\(linha 4; .*Ele vai para/);
  const nenhum = L.telaPronta({ registros_usados: 12, ocorrencias: [] }, "X.docx", L.planoFechamento(14, 15), 0, 0);
  assert.doesNotMatch(nenhum.corte.join(" "), /noite/);
  const todos = L.telaPronta({ registros_usados: 0, ocorrencias: [], sobra: null }, "X.docx", L.planoFechamento(3, 3, [2, 3]), 0, 0);
  assert.equal(todos.corte[0], "Nenhum lançamento entrou no relatório."); // não é falta de dias com expediente
  assert.equal(todos.podeFechar, true);
  // Período sem dias com expediente e uma linha da noite: o motivo continua aparecendo.
  const semExpediente = { registros_usados: 0, ocorrencias: [], sobra: { de: 2, ate: 5, quantidade: 3 }, fora_do_horario: [3] };
  assert.equal(
    L.telaPronta(semExpediente, "X.docx", L.planoFechamento(1, 5, [3]), 0, 0).corte[0],
    "Nenhum lançamento entrou no relatório: o período não tem dias com expediente."
  );
});

test("janela: registrado à noite e reaproveitado só sai da aba, sem ir para Lançamentos Antigos", () => {
  const destino = (noturnas, reaproveitadas) => {
    const texto = L.textoNoturnas(noturnas, reaproveitadas);
    return texto.slice(texto.indexOf("ocorrências). ") + "ocorrências). ".length, texto.indexOf(" Se as fotos"));
  };
  assert.equal(destino([4], []), 'Ele vai para "Lançamentos Antigos" com a célula das fotos em preto.');
  assert.equal(destino([4], [4]), 'Ele é reaproveitado e só sai desta aba, sem ir de novo para "Lançamentos Antigos".');
  assert.equal(destino([3, 6], [3, 6]), 'Eles são reaproveitados e só saem desta aba, sem ir de novo para "Lançamentos Antigos".');
  assert.equal(
    destino([3, 6], [6]),
    'A linha 6 é reaproveitada e só sai desta aba; a outra vai para "Lançamentos Antigos" com a célula das fotos em preto.'
  );
  assert.equal(
    destino([3, 4, 6, 9], [3, 4]),
    'As linhas 3 a 4 são reaproveitadas e só saem desta aba; as outras vão para "Lançamentos Antigos" com a célula das fotos em preto.'
  );
  assert.equal(destino([4], [7]), 'Ele vai para "Lançamentos Antigos" com a célula das fotos em preto.'); // 7 não é da noite
  const plano = L.planoFechamento(14, 17, [4, 16]);
  const tela = L.telaPronta({ registros_usados: 12, ocorrencias: [] }, "X.docx", plano, 0, 1, [16]);
  assert.match(tela.corte[1], /A linha 16 é reaproveitada e só sai desta aba; a outra vai para/);
});
