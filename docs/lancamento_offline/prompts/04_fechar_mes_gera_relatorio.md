# Prompt 4: "Fechar mês" gera o relatório

Leia antes de começar:
- `docs/lancamento_offline/especificacao.md` inteiro, principalmente as decisões 13, 17 e 18 e as
  seções "Drive", "Aba Configurações" e "Geração do relatório";
- `apps_script/` inteiro, inclusive `LEIA-ME.md` e `tests/`;
- `relatorio/servidor.py` e `docs/lancamento_offline/servidor_gerador.md` (feitos no prompt 3);
- `LEIAME.md`.

A especificação é a fonte da verdade. Se algo aqui conflitar com ela, pare e pergunte.

Não mexa no recebimento dos lançamentos (`doPost`, `CAMPOS`, gravação de fotos).

## Como fica para o usuário

1. **Relatório > Fechar mês** abre uma janela com:
   - data inicial;
   - data final;
   - nome do arquivo;
   - um resumo da aba "Configurações", por exemplo: "Feriados municipais: 12/06. Outros dias sem
     expediente no período: nenhum. Dias com expediente no período: nenhum. Para mudar, edite a aba
     Configurações."

   Botão **Gerar relatório**.
2. Enquanto gera, a janela mostra "Gerando o relatório... pode levar alguns minutos. Não feche esta
   janela.", com o tempo passando.
3. Pronto, a janela mostra:
   - **"Relatório pronto: RFM57.docx"**, com os botões **Baixar** e **Abrir no Drive**;
   - as ocorrências (até 15 na tela, "e mais N no arquivo de ocorrências");
   - o resumo do corte: quais linhas entraram e saem da aba, quais ficam para o próximo relatório,
     o nome da cópia que será guardada e o lembrete "Confira se o celular do técnico mostra a fila
     vazia antes de continuar."

   Botões **Fechar o mês** (o principal) e **Agora não**.
4. **Fechar o mês**: guarda a cópia, apaga as linhas e mostra a conclusão com o link da cópia, como
   o `mostrarConclusao` atual.

   **Agora não**: fecha a janela sem apagar nada. O relatório continua salvo no Drive.
5. **Relatório > Fechar mês sem gerar relatório**: o fechamento manual de hoje (pede as datas e a
   linha), sem mudança de comportamento. Serve para quando o gerador na nuvem estiver fora do ar.

## Tarefa

1. **Propriedades do script**: `URL_GERADOR` (aceitar com ou sem `/` no fim) e `CHAVE_GERADOR`.
   Se faltar alguma, a janela explica o que preencher.

2. **Aba "Configurações"** (especificação, seção "Aba Configurações"):
   - criar se não existir:
     - cabeçalho na linha 1, congelada;
     - colunas formatadas como texto (`@`), para "12/06" não virar data;
     - largura que mostre os títulos;
     - uma nota curta no cabeçalho explicando o formato;
   - ler e validar numa função pura em `Logica.gs`:
     - aceita texto e também datas que o Planilhas converteu (o `Codigo`/`Menu` formata as `Date`
       com o fuso da planilha antes de passar para a função pura);
     - erro diz a coluna e a linha: "Configurações, coluna Feriados municipais, linha 4: use DD/MM".

3. **Sugestões na janela**, guardadas nas Propriedades do documento a cada mês fechado:
   - data inicial: o dia seguinte à data final do último fechamento;
   - data final: a inicial + 1 mês − 1 dia;
   - nome: o último com o número final + 1 (`RFM57` → `RFM58`, `RFM 9` → `RFM 10`; sem número,
     repete o nome).

   Tudo editável. Na primeira vez, campos vazios.

4. **Validação**, a mesma no navegador e no Apps Script (reaproveite `lerDataDigitada` e
   `lerDataFinal`): datas válidas, final não antes da inicial, até 62 dias, nome obrigatório.

5. **Geração** (`gerarRelatorio(dados)`, chamada por `google.script.run`):
   1. Validar os dados e ler a aba "Configurações".
   2. Ler os valores da aba "Lançamentos" da linha 2 até a última (`ate_linha` = `getLastRow()`).
      Se não houver lançamentos, avisar e parar.
   3. POST para `URL_GERADOR/gerar`:
      - cabeçalho `X-Chave`;
      - `muteHttpExceptions: true`;
      - `timeoutSeconds: 300`;
      - corpo conforme a especificação.

      O tempo total precisa caber nos 6 minutos do Apps Script.
   4. Tratar a resposta com mensagens em pt-BR prontas para mostrar:
      - `ok: false`: mostrar `erro`;
      - 403: "O código secreto do gerador não confere. Confira CHAVE_GERADOR nas Propriedades do
        script.";
      - sem resposta, demora ou resposta que não é JSON: "O gerador não respondeu. Tente de novo em
        alguns minutos. Se continuar, gere no computador e use 'Fechar mês sem gerar relatório'."
   5. Sucesso:
      - salvar o `.docx` e, se houver ocorrências, o `<nome> - ocorrencias.txt` na pasta
        "Relatórios", ao lado da planilha;
      - nunca sobrescrever: `RFM57 (2).docx` etc.;
      - o `.txt` usa o mesmo cabeçalho do `_salvar_ocorrencias` do Python.
   6. Calcular um hash (`Utilities.computeDigest`, SHA-256) dos valores das linhas 2 até
      `ultima_linha_usada`, usando os valores lidos no passo 2. As `Date` entram de forma estável,
      por exemplo ISO.
   7. Guardar o fechamento pendente nas Propriedades do documento: `ultima_linha_usada`, hash,
      datas, nome, ID do `.docx` e quando foi gerado. Uma geração nova substitui a pendente.
   8. Devolver à janela:
      - os links: baixar `https://drive.google.com/uc?export=download&id=<ID>` e abrir no Drive;
      - as ocorrências, a sobra e o período;
      - o plano do corte, com `planoFechamento(ultima_linha_usada, aba.getLastRow())`. Lançamentos
        que chegaram durante a geração aparecem como linhas que ficam.

6. **Confirmação** (`confirmarFechamento()`):
   1. Ler o fechamento pendente. Se não houver, ou se tiver mais de 24 h: "Gere o relatório de
      novo."
   2. Pegar a mesma trava do recebimento.
   3. Recalcular o hash das linhas 2 até `ultima_linha_usada`. Se mudou, recusar com "A planilha
      mudou desde que o relatório foi gerado. Gere de novo." e não apagar nada.
   4. Fazer a cópia e o corte como hoje. Extraia do `fecharMes` atual uma função comum, usada pelos
      dois menus.
   5. Guardar data final e nome como "último fechamento", para as sugestões, e apagar o pendente.

7. **Janela** em `apps_script/Janela.html` (`HtmlService`, modal):
   - siga o estilo do app de campo (`docs/lancamento_offline/design_app_campo.md`): Midnight Blue
     no botão principal, letra do sistema, um botão principal por tela;
   - sem bibliotecas externas;
   - desabilitar os botões enquanto algo roda, para não gerar ou fechar duas vezes.

8. **`testarConfiguracao`**: conferir também `URL_GERADOR` e `CHAVE_GERADOR` preenchidas, o
   `GET /` do gerador respondendo, e criar a aba "Configurações" se faltar.

9. **Permissões**: o `UrlFetchApp` pede uma permissão nova ("conectar a um serviço externo").
   Mantenha a detecção automática de escopos. Se precisar declarar `oauthScopes` no
   `appsscript.json`, liste todos os escopos usados.

10. **Documentação**:
    - `apps_script/LEIA-ME.md`:
      - colar o `Janela.html` (**+** > **HTML**);
      - as propriedades novas, apontando para `servidor_gerador.md`;
      - a aba "Configurações", com os feriados municipais que estão hoje no `configuracao.ini`;
      - reautorizar depois de colar o código novo;
      - publicar uma nova versão;
      - a seção "Fechar mês" reescrita com o fluxo novo e a alternativa manual.
    - `LEIAME.md`:
      - o "Uso mensal" passa a ser pela planilha (Relatório > Fechar mês);
      - o fluxo do computador vira "Alternativa: gerar no computador", com os passos atuais e o
        "Fechar mês sem gerar relatório" no fim;
      - em "Problemas comuns": gerador não respondeu, código secreto não confere, planilha não
        compartilhada com a conta de serviço.

## Testes

Em `apps_script/tests/`, com `node --test`:
- **Lógica pura**:
  - leitura da aba "Configurações": texto, datas formatadas, células vazias e erro com coluna e
    linha;
  - sugestões de datas e nome;
  - validação da janela;
  - montagem do pedido ao gerador;
  - interpretação da resposta: ok, `ok: false`, 403, 500, resposta que não é JSON;
  - hash estável (mesmos valores → mesmo hash; qualquer edição → outro);
  - nome livre na pasta.
- **Fluxo** (`fluxo.test.js`, estendendo `google_falso.js` com `UrlFetchApp`, Propriedades do
  documento e `HtmlService`):
  - gerar e confirmar apaga as linhas certas e guarda a cópia;
  - lançamento que chega durante a geração fica na aba;
  - linha editada entre gerar e confirmar faz recusar sem apagar;
  - "Agora não" não apaga nada;
  - o menu manual continua funcionando como antes.

Os testes atuais devem continuar passando. Rode e mostre o resultado.

Se der, rode o servidor do prompt 3 localmente com exportação e fotos falsas e aponte o
`UrlFetchApp` falso para ele num teste de ponta a ponta. Isso é opcional: diga se fez.

Textos para o usuário em pt-BR simples, sem termos técnicos ("servidor" só no LEIA-ME; na janela,
"gerador").
