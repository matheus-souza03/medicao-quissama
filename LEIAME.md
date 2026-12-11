# Relatório Fotográfico — gerador automático

Monta o relatório fotográfico mensal da Prefeitura de Quissamã a partir da planilha do formulário:
Equipes de campo que trabalham em Quissamã preenche um forms toda vez que um serviço é concluido, o que causa
baixa as fotos de antes e depois do Google Drive, preenche datas, equipes e endereços e entrega um
`.docx` pronto, no mesmo formato do relatório feito à mão, já com as horas da mão de obra e dos veículos.

---

## Uso mensal

O relatório é gerado pela própria planilha de lançamentos, no Google Planilhas.

1. **Confira o celular do técnico:** a fila do app deve estar vazia (tudo enviado).
2. Na planilha, abra **Relatório > Fechar mês**.
3. Confira na janela:
   - a **data inicial**, a **data final** e o **nome do arquivo**. Eles já vêm sugeridos a partir do
     mês anterior, mas você pode mudar;
   - o resumo dos dias sem expediente. Para mudar, edite a aba **Configurações** (veja abaixo).
4. Clique em **Gerar relatório** e espere, sem fechar a janela. Leva menos de um minuto.
5. Quando aparecer **"Relatório pronto"**:
   - clique em **Baixar** ou **Abrir no Drive**. O arquivo fica numa pasta com o nome do relatório,
     dentro da pasta **Relatórios** (ao lado da planilha): `Relatórios/RFM57/RFM57.docx`. Ele nunca
     substitui um anterior: gerado de novo com o mesmo nome, vira `RFM57 (2).docx` na mesma pasta;
   - leia as **ocorrências**: fotos que deram problema, lançamentos que não couberam no período,
     lançamentos registrados à noite (ficam fora do relatório) e dias sem registros. Elas também ficam em `<nome> - ocorrencias.txt`, na mesma pasta.
6. Clique em **Fechar o mês**. As linhas que entraram no relatório vão para o fim da planilha
   **Lançamentos Antigos** (na mesma pasta, criada no primeiro fechamento) e saem da aba. As que não
   couberam ficam só na aba, no começo, e abrem o próximo relatório.

   Na pasta do relatório aparece a planilha **`RFM57 - lançamentos`**, só com os lançamentos que
   entraram nesse relatório, nas mesmas colunas de Lançamentos Antigos. Os reaproveitados entram nela; os
   registrados à noite, que ficaram fora do relatório, não.

   Se você copiou lançamentos antigos para a aba (de **Lançamentos Antigos** ou da planilha antiga do
   Forms), marque-os antes de fechar: selecione as linhas e use **Relatório > Marcar linhas
   selecionadas como reaproveitadas**. Eles saem da aba, mas não voltam repetidos para
   **Lançamentos Antigos**.

   Se preferir conferir o relatório antes, clique em **Agora não**: nada é apagado. Para fechar o mês
   depois, abra **Relatório > Fechar mês** e gere de novo.
7. **Abra o relatório no Word.** Procure por `ERRO` (Ctrl+F / Cmd+F) para achar as fotos que não puderam
   ser inseridas e complete à mão. As horas já vêm preenchidas.

### Aba "Configurações"

A planilha cria essa aba sozinha. Coloque **uma data por célula**, a partir da linha 2:

| Coluna | Formato | Exemplo |
|--------|---------|---------|
| Feriados municipais (repetem todo ano) | DD/MM | `12/06` |
| Outros dias sem expediente | DD/MM/AAAA | `20/11/2026` (ponto facultativo decretado) |
| Dias com expediente | DD/MM/AAAA | `24/12/2026` (dia que seria folga, mas houve trabalho) |

Feriados nacionais, estaduais (RJ) e os pontos facultativos de sempre já são considerados
automaticamente. Datas fora do período do relatório não têm efeito, então podem ficar na aba de um mês
para o outro.

---

## Como o relatório é montado

- **6 atividades por dia com expediente, na ordem da planilha:** as 3 primeiras linhas vão para a
  **Equipe 1** (Bruno e Anderson) e as 3 seguintes para a **Equipe 2** (Cláudio e Oracy); o dia seguinte
  continua da próxima linha.
- **Cada dia tem 3 páginas:** Equipe 1, Equipe 2 e a página de carga horária (mão de obra e veículos),
  com a data e as horas preenchidas.
- **Horas da página de carga horária**, só nos dias com expediente (nos outros, em branco):
  - mão de obra: as mesmas todo dia (Amilto 8, Renato 4, Victor 2, Anderson 8 e Oracy 8);
  - veículos e equipamentos: o total do mês da medição (233, 57, 128, 32, 233, 57, 128, 32, 120 e 40 h,
    na ordem da tabela) dividido pelos dias com expediente do período. Todos os dias recebem o mesmo
    valor, arredondado ao centésimo, e o último dia acerta a diferença para a soma bater: com 20 dias,
    11,65 h por dia; com 21, 11,10 h e 11,00 h no último.

  Para mudar esses números, edite `relatorio/carga_horaria.py` (e publique o gerador de novo).
- **Dias sem expediente** têm as páginas com a data e o texto `SEM EXPEDIENTE`, sem fotos; as atividades
  passam para o próximo dia útil. São eles:
  - sábados e domingos;
  - feriados nacionais e estaduais (RJ);
  - os pontos facultativos de Carnaval (segunda e terça), Quarta-feira de Cinzas, Corpus Christi e as
    vésperas de Natal e de Ano-Novo;
  - os feriados municipais da aba "Configurações": hoje, 12/06.

  O Dia do Servidor (28/10) é dia normal. Para exceções, use as colunas "Outros dias sem expediente" e
  "Dias com expediente" da aba "Configurações".

- **Só lançamentos registrados das 5:45 às 18:15** (a prefeitura não aceita fotos tiradas à noite).
  Vale o "Carimbo de data/hora" da linha. Um lançamento registrado fora desse horário fica fora do
  relatório: não ocupa vaga, aparece nas ocorrências e, no fechamento, vai direto para "Lançamentos
  Antigos" com a célula das fotos em preto. Em dias de verão, a caixa "Foto de dia" na linha faz o
  lançamento entrar mesmo assim. Detalhes em `apps_script/LEIA-ME.md`, "Lançamentos registrados à noite".
- **Se os registros acabarem** antes da data final, os dias restantes ficam sem fotos nem endereços; a
  página de carga horária sai com a data e, nos dias com expediente, com as horas, como nos outros dias.
  **Se sobrarem registros**, o relatório para na data final e avisa quais linhas ficaram de fora.
- **Fotos:** o 1º link da coluna "Fotos (antes e depois)" é a foto de ANTES e o 2º é a de DEPOIS.
  - As fotos são ajustadas ao espaço da tabela sem distorcer.
  - A rotação do celular é corrigida automaticamente.
- **Endereço:** logradouro, bairro e nº. O programa:
  - tira espaços sobrando e observações como `obs: ...` ou `( casa rosa )`;
  - escreve `14` em vez de `14.0` e `3` em vez de `03`.
- **Quando uma foto falha** (link ausente, quebrado ou sem permissão), aparece no lugar dela, em vermelho:
  `ERRO – FOTO ANTES`, a linha da planilha, o motivo e "Inserir manualmente".
- **O programa nunca apaga nem substitui um relatório existente:** se gerar de novo, o novo arquivo
  recebe um número no final, por exemplo `RFM57 (2).docx`.

---

## Acesso às fotos e à planilha do Google Drive (conta de serviço)

O gerador na AWS Lambda precisa de uma **conta de serviço do Google** (arquivo `.json` guardado na
variável de ambiente `GOOGLE_CREDENCIAIS_JSON` da função Lambda) para ler a planilha e baixar as fotos
privadas do Google Drive. Uma "chave de API" simples (`AIza...`) **não funciona**.

**Nunca envie esse arquivo `.json` por e-mail, nem cole o conteúdo dele em mensagens ou no repositório.**

1. Acesse <https://console.cloud.google.com/> com uma conta Google da empresa.
2. No seletor de projetos (barra superior), clique em **Novo projeto**, dê o nome `relatorio-fotografico`
   e crie.
3. Menu ☰ > **APIs e serviços** > **Biblioteca**. Procure **Google Drive API** e clique em **Ativar**.
4. Menu ☰ > **IAM e administrador** > **Contas de serviço** > **Criar conta de serviço**. Use o nome
   `relatorio-fotos`, clique em **Criar e continuar** e depois em **Concluir** (não precisa escolher
   papel).
5. Clique na conta criada > aba **Chaves** > **Adicionar chave** > **Criar nova chave** > **JSON** >
   **Criar**. Um arquivo `.json` será baixado.
6. Copie o **e-mail da conta de serviço**, que termina em `@relatorio-fotografico.iam.gserviceaccount.com`.
7. No Google Drive, compartilhe **a planilha de lançamentos** e **a pasta das fotos** com o e-mail do
   passo 6 como **Leitor** (pode desmarcar "Notificar"). As fotos novas herdam o acesso.
8. Configure o `.json` na função Lambda seguindo
   [docs/lancamento_offline/servidor_gerador.md](docs/lancamento_offline/servidor_gerador.md).

---

## Alterar o modelo do relatório

O layout de um dia está em `modelo/modelo_dia.docx`. Ele pode ser editado no Word: número do contrato,
nomes, veículos, logos etc.

Os campos entre chaves duplas precisam ser **mantidos**, porque é neles que o programa coloca os dados:

| Campo                                                  | O que entra                                              |
| ------------------------------------------------------ | -------------------------------------------------------- |
| `{{DATA}}`                                             | data do dia, ex.: `29/06/2026 (segunda-feira)`           |
| `{{SEM_EXPEDIENTE}}`                                   | o texto `SEM EXPEDIENTE` nos dias sem expediente         |
| `{{E1_P1_ANTES}}` … `{{E2_P3_DEPOIS}}`                 | fotos (E = equipe 1 ou 2, P = ponto 1 a 3)               |
| `{{E1_P1_ENDERECO}}` … `{{E2_P3_ENDERECO}}`            | endereço do ponto                                        |
| `{{HORAS_MAO_DE_OBRA_1}}` … `{{HORAS_MAO_DE_OBRA_5}}`  | horas de cada pessoa, na ordem da tabela de mão de obra  |
| `{{HORAS_EQUIPAMENTO_1}}` … `{{HORAS_EQUIPAMENTO_10}}` | horas de cada veículo ou equipamento, na ordem da tabela |

O tamanho das fotos acompanha o tamanho das células do modelo. O texto das horas sai com a fonte e a cor
do campo no modelo.

Cada linha das tabelas de horas tem o próprio campo, e o número do campo segue a ordem dos números em
`relatorio/carga_horaria.py`. Para pôr ou tirar uma pessoa ou um veículo, não copie uma linha que já tem
campo, porque o programa recusa campo repetido. Ajuste `HORAS_MAO_DE_OBRA_POR_DIA` ou
`HORAS_EQUIPAMENTOS_NO_MES`, numere os campos de novo na ordem da tabela (1, 2, 3…) e publique o gerador
de novo.

---

## Problemas comuns

| Mensagem ou situação                                                        | O que fazer                                                                                                                           |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `O gerador não respondeu` (na janela do Fechar mês)                          | Tente de novo em alguns minutos. Se continuar, verifique os logs no CloudWatch (`docs/lancamento_offline/servidor_gerador.md`, passo 8). |
| `O código secreto do gerador não confere`                                   | O `CHAVE_GERADOR` das Propriedades do script não é o mesmo do servidor. Quem mantém o programa confere (`docs/lancamento_offline/servidor_gerador.md`, passo 7). |
| `O gerador não tem acesso a esta planilha`                                  | Na planilha, clique em **Compartilhar** e adicione como **Leitor** o e-mail mostrado na mensagem (a conta de serviço). Faça o mesmo com a pasta das fotos. |
| `A planilha mudou desde que o relatório foi gerado`                        | Alguém mexeu nas linhas do relatório entre gerar e fechar. Gere de novo; nada foi apagado.                                            |
| `Configurações, coluna ..., linha ...`                                      | Corrija a data nessa célula da aba "Configurações" (DD/MM ou DD/MM/AAAA) e abra a janela de novo.                                     |
| Todas as fotos com `Foto não encontrada no Google Drive`                    | A pasta das fotos não foi compartilhada com o e-mail da conta de serviço (veja "Acesso às fotos e à planilha", passo 7).              |

---

## Para quem mantém o programa

O projeto roda exclusivamente em três serviços na nuvem:

1. **GitHub Pages (`app_campo/`):** PWA offline usada pelo técnico de campo no celular.
2. **Google Apps Script (`apps_script/`):** lógica da planilha no Drive (recebimento do app e menu **Relatório > Fechar mês**).
3. **AWS Lambda (`relatorio/` e `aws/`):** servidor HTTP que exporta a planilha do Drive, baixa as fotos e monta o `.docx`.

- **Código do gerador:** pasta `relatorio/`, com um módulo para cada etapa:
  - `config`: período, nome e dias sem expediente recebidos no pedido ao servidor;
  - `planilha`: leitura da planilha (aba "Lançamentos", se existir);
  - `calendario`: dias com e sem expediente;
  - `distribuicao`: 6 registros por dia;
  - `google_drive`: credenciais da conta de serviço, exportação da planilha e downloads;
  - `imagens`: preparação das fotos;
  - `carga_horaria`: horas da página de carga horária (mão de obra por dia e total do mês dos veículos);
  - `documento`: montagem do .docx;
  - `principal`: orquestra a montagem do relatório em memória (`montar_relatorio()`);
  - `servidor`: servidor no AWS Lambda, chamado pelo menu **Relatório > Fechar mês** da planilha.
    Lê a planilha direto do Drive e devolve o `.docx` ao Apps Script (`apps_script/`, com o próprio
    `LEIA-ME.md`).
- **Servidor na nuvem:** publicação, testes, troca do código secreto e logs em
  [docs/lancamento_offline/servidor_gerador.md](docs/lancamento_offline/servidor_gerador.md). Arquivos:
  `aws/publicar_lambda.sh` (publica e atualiza, no AWS CloudShell), `aws/run.sh` (início do servidor no
  Lambda) e `requirements-servidor.txt`. O `.json` da conta de serviço fica só na configuração da
  função (`GOOGLE_CREDENCIAIS_JSON`), nunca no pacote nem no repositório.
- **Testes:** `pip install -r requirements-dev.txt` e depois `python -m pytest`.
- **Recriar o modelo** a partir de um relatório feito à mão:
  `python ferramentas/criar_modelo.py documentos_exemplo/RFM54.docx`.
