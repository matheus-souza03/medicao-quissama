# Apps Script da planilha de lançamentos

Este código fica "dentro" da planilha do Google. Ele faz duas coisas:

1. **Recebe os lançamentos do app do técnico.** Grava as fotos numa pasta do Drive e acrescenta
   uma linha na aba **Lançamentos**, com os mesmos campos do Google Forms: endereço, data do
   serviço, fotos e o material usado.
2. **Cria o menu Relatório > Fechar mês**, que chama o gerador do relatório na nuvem, salva o
   `.docx` no Drive e, se você confirmar, passa as linhas que entraram no relatório para a planilha
   **Lançamentos Antigos**. O menu **Relatório > Marcar linhas selecionadas como reaproveitadas** serve
   para lançamentos antigos colados de novo na aba.

Faça tudo com a conta do Google que é **dona da planilha**. As fotos e as linhas serão gravadas
em nome dela.

## 1. Preparar a planilha e a pasta das fotos

1. Crie (ou abra) a planilha no Google Planilhas. Para o teste, use uma planilha separada da oficial.
2. Confira o fuso: **Arquivo > Configurações > Fuso horário** deve ser **(GMT-03:00) São Paulo**.
3. No Google Drive, crie a pasta onde as fotos vão ficar, por exemplo "Fotos dos lançamentos".
   Abra a pasta e copie o endereço da barra do navegador. Ele termina com o código da pasta:
   `https://drive.google.com/drive/folders/`**`1AbC...xyz`**
4. Compartilhe **a planilha e a pasta das fotos** como **Leitor** com o e-mail da conta de
   serviço do gerador do relatório. O e-mail está no campo `"client_email"` do arquivo `.json`
   da pasta `credenciais/` do gerador. Abra esse arquivo no seu computador e copie só o e-mail.
   Não envie o arquivo para ninguém.

Não precisa criar a aba "Lançamentos". O script cria a aba e o cabeçalho no primeiro envio.
Enquanto a aba não tiver nenhum lançamento, o script refaz o cabeçalho na ordem certa sempre que
o código muda. Colunas que você acrescentar à mão continuam lá, no fim.

## 2. Colar o código

1. Na planilha, abra **Extensões > Apps Script**. Abre um editor com um arquivo `Código.gs`.
2. Apague tudo o que estiver em `Código.gs` e cole o conteúdo de [Codigo.gs](Codigo.gs).
3. Clique no **+** ao lado de "Arquivos" > **Script** e dê o nome `Logica` (o editor põe o `.gs`).
   Cole o conteúdo de [Logica.gs](Logica.gs).
4. Faça o mesmo para `Menu`, colando [Menu.gs](Menu.gs).
5. Clique no **+** ao lado de "Arquivos" > **HTML** e dê o nome `Janela` (o editor põe o `.html`).
   Apague o que vier dentro e cole o conteúdo de [Janela.html](Janela.html).
6. Clique na engrenagem (**Configurações do projeto**) e marque
   **"Mostrar arquivo de manifesto 'appsscript.json' no editor"**. Volte ao editor (ícone `< >`),
   abra `appsscript.json`, apague tudo e cole o conteúdo de [appsscript.json](appsscript.json).
7. Clique em **Salvar** (ícone de disquete).

Não copie a pasta `tests/` nem este arquivo. Eles servem só para conferir o código no computador.

## 3. Propriedades do script: pasta das fotos e gerador

Na engrenagem (**Configurações do projeto**), desça até **Propriedades do script** e clique em
**Adicionar propriedade do script** para cada uma:

| Propriedade | Valor |
|-------------|-------|
| `PASTA_FOTOS_ID` | O código da pasta das fotos (pode colar o link inteiro). |
| `URL_GERADOR` | O endereço do gerador do relatório, por exemplo `https://xxxx.lambda-url.sa-east-1.on.aws` (com ou sem `/` no fim). Aparece no fim da publicação do servidor. |
| `CHAVE_GERADOR` | O código secreto do gerador, o mesmo configurado no servidor. |

Os dois últimos vêm da publicação do servidor: veja
[docs/lancamento_offline/servidor_gerador.md](../docs/lancamento_offline/servidor_gerador.md). O código
secreto fica só aqui e no servidor. Não o escreva em nenhum arquivo nem mensagem.

Clique em **Salvar propriedades do script**.

## 4. Conferir e dar as permissões

1. No editor, abra `Codigo.gs`, escolha **testarConfiguracao** na lista de funções (ao lado de
   "Depurar") e clique em **Executar**.
2. O Google pede permissão. Clique em **Revisar permissões**, escolha a conta dona da planilha e,
   na tela "O Google não verificou este app", clique em **Avançado > Acessar (não seguro)**.
   Isso é normal: o "app" é o seu próprio script. Clique em **Permitir**.
3. No **Registro de execução** deve aparecer `Tudo certo. Pasta das fotos: "..."`, com o resumo da aba
   "Configurações" e `Gerador respondendo`. Se aparecer um erro, a mensagem diz o que corrigir (em
   geral, uma das propriedades do item 3).

O `testarConfiguracao` também cria a aba **Configurações** (item 6), se ela ainda não existir.

**Depois de colar código novo, rode o `testarConfiguracao` de novo.** Se o código novo usa uma
permissão nova, o Google pede autorização outra vez. Por exemplo, o gerador precisa de "Conectar a um
serviço externo". Sem isso, o menu falha com "Você não tem permissão".

## 5. Publicar como app da Web

1. Clique em **Implantar > Nova implantação**. Na engrenagem de "Selecionar tipo", escolha **App da Web**.
2. Preencha:
   - Descrição: `Lançamentos` (qualquer texto);
   - **Executar como: Eu** (a conta dona da planilha);
   - **Quem pode acessar: Qualquer pessoa**.
3. Clique em **Implantar** e copie o **URL do app da Web** (termina em `/exec`). Esse é o
   endereço que vai no `config.js` do app de campo.
4. Teste: abra esse URL numa aba anônima do navegador. Deve aparecer
   `{"ok":true,"servico":"lancamentos"}`.

### Depois de mudar o código

1. Cole o código novo por cima do antigo em cada arquivo que mudou (inclusive o `Janela.html`) e
   clique em **Salvar**. Depois rode o `testarConfiguracao` (item 4) para dar as permissões novas.
2. O menu **Relatório** já usa o código salvo. Mas salvar **não** atualiza o app da Web, que recebe os
   lançamentos do celular e usa o `Logica.gs`. Para publicar a mudança sem trocar o endereço:
   **Implantar > Gerenciar implantações** > lápis (editar) > em "Versão", escolha **Nova versão** >
   **Implantar**. Se você fizer uma _Nova implantação_, o endereço muda e o `config.js` do app
   precisa ser atualizado.
3. Se o app também mudou, publique **primeiro o script** e depois o app. Se o app novo chegar
   antes, a fila do celular espera com a mensagem _"O app e a planilha estão em versões
   diferentes"_ e envia sozinha quando o script novo for publicado.
4. Se o gerador também mudou, atualize **primeiro este script** (itens 1 e 2, com o
   `testarConfiguracao`, que cria as colunas novas, como a caixa **Foto de dia**) e só depois publique
   o gerador ([servidor_gerador.md](../docs/lancamento_offline/servidor_gerador.md), passo 6). O script
   novo funciona com o gerador antigo; o contrário, não. Com o gerador novo e o script antigo, o
   **Fechar o mês** passa as linhas registradas à noite para **Lançamentos Antigos** sem a célula
   preta, deixa na aba as que estão depois do corte, e não há a caixa **Foto de dia**.

## 6. Aba "Configurações"

Os dias sem expediente que o gerador não conhece sozinho ficam na aba **Configurações**. Ela é criada
pelo `testarConfiguracao` ou na primeira vez que a janela do "Fechar mês" abre: tem o cabeçalho, as
colunas em formato de texto (para "12/06" não virar data) e uma nota em cada título.

Uma data por célula, a partir da linha 2:

| Coluna | Formato | O que colocar |
|--------|---------|---------------|
| Feriados municipais (repetem todo ano) | DD/MM | **`12/06`** (o feriado que hoje está no `configuracao.ini` do gerador no computador) |
| Outros dias sem expediente | DD/MM/AAAA | Pontos facultativos decretados, por exemplo `20/11/2026` |
| Dias com expediente | DD/MM/AAAA | Dias que seriam folga, mas em que houve trabalho |

Células em branco são ignoradas. Datas que o Planilhas converteu sozinho para data também valem. Datas
de "outros dias" e "dias com expediente" fora do período não têm efeito, então podem ficar de um mês
para o outro. Uma data inválida impede a geração, com uma mensagem que diz a coluna e a linha.

Feriados nacionais e estaduais (RJ) e os pontos facultativos de sempre já estão no gerador.

## 7. Fechar o mês

Recarregue a planilha. Aparece o menu **Relatório**. Antes, veja se o celular do técnico mostra a fila
vazia.

1. **Relatório > Fechar mês** abre uma janela com a data inicial, a data final e o nome do arquivo.
   - Depois do primeiro fechamento, os campos vêm sugeridos: o dia seguinte ao último fechamento, um
     mês depois e o nome com o número seguinte (`RFM57` → `RFM58`). Tudo pode ser mudado.
   - Embaixo aparece o resumo da aba "Configurações" para o período.
2. **Gerar relatório.** O gerador lê a planilha direto do Drive, usa as linhas em ordem a partir da 2
   (6 por dia com expediente) e devolve o `.docx`. Leva menos de um minuto. Não feche a janela.
   - Os lançamentos que chegarem do celular durante a geração não entram no relatório e ficam na aba.
3. Com o relatório pronto, a janela mostra:
   - **Baixar** e **Abrir no Drive**. O arquivo fica numa pasta com o nome digitado, dentro da pasta
     **Relatórios** (ao lado da planilha): `Relatórios/RFM57/RFM57.docx`. Com o mesmo nome, usa a mesma
     pasta; se o arquivo já existir, vira `RFM57 (2).docx`. Com ocorrências, vai junto o
     `RFM57 - ocorrencias.txt`;
   - as ocorrências (até 15; o resto está no arquivo);
   - o que vai acontecer com a aba: quais linhas saem e quais ficam para o próximo relatório.
4. **Fechar o mês:**
   - acrescenta as linhas que entraram no relatório (calculadas pelo gerador, não digitadas) no fim da
     aba "Lançamentos" da planilha **Lançamentos Antigos**, na mesma pasta desta, junto com as registradas
     à noite (veja abaixo). No primeiro fechamento ela é criada sozinha, com as mesmas colunas,
     menos as caixas **Reaproveitado** e **Foto de dia**;
   - só depois apaga essas linhas daqui. As **reaproveitadas** (veja abaixo) só saem daqui, sem ir de
     novo para lá. Cada linha fica num lugar só: as usadas, só na planilha
     antiga; as que sobraram e as que chegaram durante a geração, só aqui, no começo da aba. Elas abrem
     o próximo relatório.

   - cria, na pasta do relatório, a planilha **`RFM57 - lançamentos`** (aba "Lançamentos") só com as
     linhas que entraram no relatório, nas mesmas colunas e formatos de Lançamentos Antigos. As
     reaproveitadas entram; as registradas à noite (fora do relatório) não. Se ela não puder ser criada,
     o mês continua fechado e a janela avisa; os dados estão em Lançamentos Antigos.

   No final aparecem o link da planilha **Lançamentos Antigos**, em quais linhas dela as linhas ficaram,
   e o link da planilha do relatório.

   **Agora não** fecha a janela sem apagar nada; o relatório continua salvo. Para fechar depois, gere
   de novo.

Antes de apagar, o script confere se as linhas do relatório continuam iguais às da geração. Se alguém
editou, apagou ou inseriu linhas nesse trecho, ele recusa com _"A planilha mudou desde que o relatório
foi gerado. Gere de novo."_ e não apaga nada. O mesmo vale se passarem mais de 24 horas entre gerar e
fechar.

Se a janela disser _"O gerador não respondeu"_, gere o relatório no computador (`LEIAME.md` do projeto,
"Alternativa: gerar no computador"). Quando o gerador voltar, abra **Relatório > Fechar mês** com as mesmas datas e o mesmo nome, gere e
clique em **Fechar o mês**: é isso que passa as linhas usadas para **Lançamentos Antigos** e as tira da
aba. O relatório gerado de novo é o mesmo (mesmas linhas); pode apagá-lo da pasta dele, dentro de
**Relatórios**.

### Lançamentos registrados à noite

A prefeitura só aceita fotos tiradas **das 5:45 às 18:15**. O gerador confere o **Carimbo de data/hora**
de cada lançamento (a hora em que o técnico salvou no celular, mesmo sem internet); o script só tira da
aba as linhas que o gerador indicar. Sem Carimbo (ou só com a data, sem a hora), o lançamento entra.
No relatório:

- um lançamento registrado fora desse horário **não entra** e não ocupa vaga. Ele aparece nas
  ocorrências (com a hora) e a janela diz quais linhas ficaram fora;
- no **Fechar o mês**, ele vai **direto para Lançamentos Antigos**, esteja onde estiver na aba (até
  entre as sobras), com a **célula das fotos em preto**, para achar fácil. Se for reaproveitado (veja
  abaixo), só sai da aba, sem ir de novo para lá.

**Dias de verão:** se o lançamento foi registrado depois das 18:15, mas as fotos têm luz do dia, marque
a caixa **Foto de dia** na linha e gere o relatório de novo: o lançamento entra normalmente. Marque
antes de clicar em **Fechar o mês**; marcar depois de gerar faz o fechamento pedir para gerar de novo.
A caixa não vai para **Lançamentos Antigos**.

### Lançamentos reaproveitados

Às vezes o relatório precisa de lançamentos antigos: você copia linhas da planilha **Lançamentos
Antigos** ou da planilha antiga do Forms e cola na aba **Lançamentos**. Para elas não voltarem
repetidas para **Lançamentos Antigos**:

1. Selecione as linhas coladas (pode selecionar várias faixas com Ctrl/Cmd).
2. **Relatório > Marcar linhas selecionadas como reaproveitadas.** A caixa da coluna **Reaproveitado**
   fica marcada. Também dá para clicar direto na caixa.

No fechamento, as reaproveitadas que entraram no relatório saem da aba (para não entrar de novo no
próximo), mas não são acrescentadas em **Lançamentos Antigos**. O resumo e a conclusão dizem quantas.

Mesmo sem marcar, o script não acrescenta de novo uma linha que já está em **Lançamentos Antigos** com
o mesmo **ID** ou com as mesmas **fotos**. As linhas da planilha antiga do Forms não têm ID nem estão
em **Lançamentos Antigos**: para elas, marque a caixa.

Ao colar linhas da planilha antiga do Forms, confira as colunas: a ordem lá é outra. Cole coluna por
coluna (logradouro, bairro, nº, fotos) no lugar certo, senão o gerador lê os dados trocados.

### A planilha Lançamentos Antigos

A planilha **Lançamentos Antigos** guarda todos os meses numa aba só, com as mesmas colunas desta.
Colunas novas (um campo novo no app) entram no fim do cabeçalho dela. Não renomeie nem mude de pasta:
o script a procura pelo nome, na mesma pasta desta planilha, e cria outra se não achar.

A pasta "Lançamentos Antigos" com as cópias mensais, usada até 03/11/2026, não é mais usada. O script
não mexe nela; apague ou guarde como preferir.

## O que o app recebe como resposta

Para quem for mexer no app de campo:

| Situação                                                                      | Resposta                                                     | O que o app faz                           |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------- |
| Gravou                                                                        | `{"ok": true, "id": "...", "linha": 42, "duplicado": false}` | Marca como enviado                        |
| Esse ID já estava na planilha                                                 | `{"ok": true, ..., "duplicado": true}`                       | Marca como enviado (não grava de novo)    |
| Erro nos dados (campo vazio, foto com defeito)                                | `{"ok": false, "erro": "...", "temporario": false}`          | Mostra o erro; o técnico corrige ou apaga |
| Falha passageira (Google fora do ar, pasta mal configurada, planilha ocupada) | `{"ok": false, "erro": "...", "temporario": true}`           | Mostra a mensagem e tenta de novo sozinho |
| App e script em versões diferentes                                            | `{"ok": false, "erro": "...", "temporario": true}`           | Espera e tenta de novo sozinho            |

## Acrescentar um campo

Os campos ficam na lista `CAMPOS`, em `Logica.gs`. Para acrescentar um:

1. Acrescente uma linha na lista, por exemplo:
   `{ chave: "fita_isolante", coluna: "Fita isolante (QTD)", nome: "a quantidade de fita isolante", tipo: "numero" },`
   - `chave`: nome do campo no envio do app (sem acento nem espaço);
   - `coluna`: título da coluna na planilha;
   - `nome`: como o campo aparece nas mensagens de erro ("Falta a quantidade de...");
   - `obrigatorio: true` recusa o envio sem esse campo. Sem isso, aceita vazio;
   - `tipo`: `"texto"` (o padrão, pode omitir), `"numero"` (vira número na planilha, dá para
     somar; aceita "1,5") ou `"data"`.
2. Publique a nova versão do script (item 5, "Depois de mudar o código").
3. Acrescente o mesmo campo no app de campo (`campos.js`) e publique o app.

Não precisa mexer na planilha: a coluna é criada sozinha no fim do cabeçalho no próximo envio.
O gerador do relatório ignora colunas que não usa. Prefira campo opcional (sem `obrigatorio`)
enquanto houver celular com a versão antiga do app, que não manda o campo novo.

As opções das listas (tipos de lâmpada, reator etc.) ficam só no app, em `campos.js`. Mudar uma
opção não precisa mexer no script.

O script também aceita títulos de coluna com ":" no fim e maiúsculas diferentes, como os do Forms
("Logradouro:", "Bairro:").

Para exigir um código secreto no envio no futuro, a checagem entra na função `autorizado(dados)`,
em `Codigo.gs`.

## Conferir o código no computador

Com o [Node.js](https://nodejs.org) 18 ou mais novo, na pasta do projeto:

```
node --test "apps_script/tests/*.test.js"
```

Os testes usam uma imitação dos serviços do Google. Não mexem na planilha de verdade.

O teste `ponta_a_ponta.test.js` liga o script imitado ao gerador de verdade (`relatorio/servidor.py`),
rodando no próprio computador, com fotos falsas. Ele só roda se você indicar um Python com as
dependências do gerador (`pip install -r requirements-servidor.txt`):

```
PYTHON_GERADOR=.venv/bin/python node --test "apps_script/tests/*.test.js"
```

## Opção avançada: clasp

Quem já usa o [clasp](https://github.com/google/clasp) pode enviar os arquivos pela linha de
comando em vez de copiar e colar. Crie `apps_script/.clasp.json` com
`{"scriptId": "<ID do script>", "rootDir": "."}` (o ID está na engrenagem do editor) e rode
`clasp push` dentro de `apps_script/`. O `.claspignore` já deixa de fora os testes e este arquivo,
e o `.clasp.json` não vai para o git. Depois, publique a nova versão como no item 5.
