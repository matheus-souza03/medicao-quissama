# Prompt 1: Apps Script (recebimento e fechamento do mês)

Leia `docs/lancamento_offline/especificacao.md` inteiro antes de começar. Ele é a fonte da verdade; se algo aqui conflitar com ele, pare e pergunte.

## Tarefa

Crie a pasta `apps_script/` com o código do Google Apps Script **vinculado à planilha** (container-bound), em JavaScript V8:

- `apps_script/Codigo.gs`: `doPost(e)`, `doGet(e)` (responde `{"ok": true, "servico": "lancamentos"}` para teste de vida) e funções internas.
- `apps_script/Menu.gs`: `onOpen()` com o menu **Relatório > Fechar mês** e a função de fechamento.
- `apps_script/appsscript.json`: manifesto (fuso `America/Sao_Paulo`, runtime V8, webapp executando como o dono, acesso "ANYONE_ANONYMOUS").
- `apps_script/LEIA-ME.md`: passo a passo em pt-BR simples para colar o código na planilha (Extensões > Apps Script), preencher as Propriedades do script e publicar como app da Web. Mencione `clasp` só como opção avançada.

## Requisitos do `doPost`

1. Ler o corpo como JSON (`e.postData.contents`); validar `versao`, `id`, os três textos e as duas fotos. Mensagens de erro em pt-BR, prontas para mostrar ao técnico.
2. Usar `LockService.getScriptLock()` em todo o processamento.
3. Se o `id` já existe na coluna `ID`, responder `ok: true, duplicado: true` com a linha existente.
4. Gravar as fotos na pasta do Drive conforme a especificação (subpasta `AAAA-MM` pelo mês de `registrado_em`; reaproveitar arquivo do mesmo ID se já existir).
5. Acrescentar a linha na aba "Lançamentos" com as colunas da especificação (criar a aba e o cabeçalho se não existirem). `Nº` gravado como texto (formato `@`). Fotos no formato exato `https://drive.google.com/open?id=<A>, https://drive.google.com/open?id=<B>`.
6. Responder com `ContentService` em JSON. Erro nos dados: `temporario: false`; falha passageira do Google ou da configuração: `temporario: true` (ver especificação).
7. Deixar um ponto claro e comentado (função `autorizado(dados)` que hoje retorna `true`) onde uma checagem de código secreto entraria no futuro.

Configuração por **Propriedades do script** (não no código): `PASTA_FOTOS_ID`. A planilha é a própria a que o script está vinculado.

## Requisitos do "Fechar mês"

A data do registro não decide o corte (ver decisão 13 da especificação): o gerador usa as linhas em ordem a partir da linha 2.

1. Pedir, com `SpreadsheetApp.getUi().prompt`, a data inicial e a final do relatório (DD/MM/AAAA), validando. Servem só para o nome da cópia.
2. Pedir até qual linha da aba entrou no relatório (em branco = a última), validando.
3. Mostrar um resumo e pedir confirmação: quais linhas saem da aba, quais ficam para o próximo relatório e o lembrete: "Confira se o celular do técnico mostra a fila vazia antes de continuar."
4. Copiar a planilha inteira, sem alterar (`DriveApp.getFileById(...).makeCopy`), para a subpasta "Lançamentos Antigos" (criar se não existir, ao lado da planilha) com o nome `Lançamentos DD-MM-AAAA a DD-MM-AAAA`.
5. Na planilha atual, apagar as linhas 2 até a informada e manter o cabeçalho e as linhas seguintes.
6. Mostrar mensagem final com o link da cópia.

## Testes

Apps Script não roda no pytest. Isole a lógica pura (validação do corpo, montagem da linha, nome dos arquivos, separação de linhas no fechamento) em funções sem chamadas ao Google e escreva testes com `node --test` em `apps_script/tests/` carregando essas funções (ex.: um `Logica.gs` que também exporta via `module.exports` quando `typeof module !== "undefined"`). Rode e mostre o resultado.

Textos para o usuário em pt-BR simples. Siga o estilo do código Python do repositório (nomes em português, comentários curtos).
