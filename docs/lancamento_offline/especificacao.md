# Lançamento offline de serviços (app de campo + fila local)

Especificação fechada em 30/10/2026, a partir de uma sessão de perguntas com o responsável pelo projeto.
Revista em 03/11/2026: o "Fechar mês" passou a gerar o relatório, com o gerador num servidor na nuvem
(decisões 13, 14, 17 e 18). No mesmo dia, o servidor saiu do Google Cloud Run para o AWS Lambda: o Google
Cloud passou a exigir um pré-pagamento para ativar o faturamento.
Os prompts de implementação estão em `prompts/`, na ordem em que devem ser executados. Os prompts 1, 2 e 3
já foram executados; o código de `apps_script/`, `app_campo/`, `relatorio/` e `aws/` e os LEIA-ME e guias
deles valem sobre os prompts.

## Problema

Hoje o técnico de campo registra cada serviço concluído num Google Forms: logradouro, bairro, número,
foto de antes e foto de depois. O Forms só envia com internet. Sem internet, o técnico manda as
informações por WhatsApp para o escritório, que muitas vezes esquece de passá-las para a planilha.
Resultado: serviços faltando no relatório fotográfico mensal.

## Objetivo

Um app no celular do técnico que **sempre aceita o lançamento**, mesmo sem internet, guarda numa
**fila de saída local** e envia sozinho quando a conexão volta, gravando na planilha do Google e
no Drive no mesmo formato que o Forms usa hoje. Se o teste for aprovado, o app **substitui o Forms**.

## Decisões

| # | Tema | Decisão |
|---|------|---------|
| 1 | Quem usa | Só o técnico de campo, no celular **Android** dele. Uma pessoa só envia. |
| 2 | Tipo de app | Página web instalável (PWA), funciona offline. Sem loja de apps. |
| 3 | Relação com o Forms | O app não envia ao Forms. Ele grava direto na planilha e no Drive. Aprovado o teste, o Forms é desativado. Não há período com os dois gravando na mesma planilha. |
| 4 | Recebimento dos dados | **Google Apps Script** vinculado à planilha (sem servidor próprio, sem custo). Publicado como app da Web, "executar como: eu", "quem tem acesso: qualquer pessoa". |
| 5 | Acesso | Qualquer pessoa com o link envia, como no Forms hoje. Sem código secreto por enquanto; o código deve ficar fácil de receber uma checagem de código no futuro. |
| 6 | Hospedagem da página | **GitHub Pages**, num repositório **público** só com o app de campo (a página não tem nenhum segredo). Deve ser fácil migrar para VPS/outro serviço depois: arquivos estáticos, sem caminhos absolutos fixos. O Apps Script **não** pode servir a página, porque nele o service worker (offline) não funciona. |
| 7 | Campos | Os mesmos do Forms. Obrigatórios: logradouro, bairro, número, data do serviço (já vem com o dia de hoje, pode mudar; não pode ser depois de hoje), foto do antes, foto do depois. Opcionais, na seção "Material usado": lâmpada e quantidade, reator e quantidade, cabo e metros, braço e quantidade, luminária e quantidade, eletroduto (metros), cinta, porca/arruela, parafuso e quantidade, relé, base para relé, chave contactora, disjuntor, receptáculo, conector perfurante. Quantidades vão para a planilha como número. Data e hora do registro preenchidas sozinhas no celular. Sem campo de equipe. Só 2 fotos (o Forms aceitava até 5; o relatório usa 2). (Revisto em 30/10/2026: um colaborador pediu todos os campos do Forms.) |
| 8 | Fotos | Câmera ou galeria. Reduzidas no celular antes de entrar na fila (lado maior 1600 px, JPEG ~0,8). Gravadas numa pasta do Drive; a planilha guarda só os links, como hoje. A cópia local é apagada após envio confirmado. |
| 9 | Fila | Envio em ordem de registro (FIFO), automático quando há internet. Cada lançamento tem um ID único (UUID); o Apps Script ignora um ID já gravado (sem duplicar se a resposta se perder). |
| 10 | Erros | Itens com erro ficam visíveis para o técnico, com a mensagem. Só o técnico apaga. |
| 11 | Edição | Pode editar ou apagar um item enquanto está pendente ou com erro. Depois de enviado, correção só na planilha, pelo escritório. |
| 12 | Ordem na planilha | Não reordenar. Como tudo passa pela fila na ordem de registro, a ordem das linhas se mantém. |
| 13 | Fechamento do mês | Menu **Relatório > Fechar mês** na planilha **gera o relatório e fecha o mês** numa janela só. A data do registro não decide em que relatório o serviço entra: o gerador usa as linhas em ordem, 6 por dia útil, a partir da linha 2, e avisa as que sobram. A janela pede data inicial, data final e nome do arquivo (com sugestões a partir do último fechamento); os dias sem expediente vêm da aba "Configurações". O Apps Script chama o gerador na nuvem, salva o `.docx` no Drive e mostra o link para baixar, as ocorrências e o resumo do corte. **Só depois de o usuário clicar em "Fechar o mês"** ele **passa** as linhas 2 até a última que entrou no relatório (calculada pelo gerador, não digitada) para o fim da aba "Lançamentos" da planilha **"Lançamentos Antigos"** (ao lado da planilha, criada no primeiro fechamento, com as mesmas colunas) e só então as apaga da aba. Cada linha fica num lugar só: as usadas, só na planilha antiga; as sobras e as que chegaram durante a geração, só na aba, onde sobem para o começo e abrem o próximo relatório. (Revisto em 04/11/2026: antes era uma cópia exata da planilha inteira por mês, numa pasta "Lançamentos Antigos", o que repetia as sobras nas duas.) Linhas **reaproveitadas** (caixa "Reaproveitado" marcada, ou mesmo ID ou mesmas fotos de uma linha que já está em "Lançamentos Antigos") também saem da aba, mas não são acrescentadas lá de novo; a coluna "Reaproveitado" não vai para a planilha antiga e não conta na conferência das linhas (marcar depois de gerar não obriga a gerar de novo). Com "Agora não", nada é apagado. Não há fechamento sem o gerador: o menu manual "Fechar mês sem gerar relatório" foi retirado em 04/11/2026. Com o gerador fora do ar, gera-se no computador e fecha-se o mês pela janela quando ele voltar. (Revisto em 30/10/2026, na execução do prompt 1, e em 03/11/2026: o fechamento passou a gerar o relatório.) (Revisto em 25/11/2026: cada relatório vai para uma pasta própria dentro de "Relatórios", com o nome digitado na janela, junto com o arquivo de ocorrências; ao fechar o mês, a mesma pasta recebe a planilha "<nome> - lançamentos" só com as linhas que entraram no relatório, nas colunas de "Lançamentos Antigos": as reaproveitadas entram, as registradas à noite não.) |
| 14 | Gerador (Python) | O mesmo código do gerador roda num **servidor no AWS Lambda**, chamado pelo Apps Script. Ele lê a planilha direto do Drive (exportação `.xlsx` pela conta de serviço, que já é Leitora da planilha e da pasta das fotos), monta o `.docx` e devolve ao Apps Script. O uso no computador (`configuracao.ini` + `.xlsx` em `entrada/`) continua funcionando sem mudança, como alternativa. (Revisto em 03/11/2026.) |
| 15 | Teste | Planilha de teste separada, com sua própria pasta de fotos. O Forms segue normal na planilha oficial durante o teste. Aprovado, cria-se a planilha oficial nova e o app passa a apontar para ela (troca de uma URL na configuração do app). |
| 16 | Código | Tudo neste repositório: `app_campo/` (PWA), `apps_script/` (Apps Script) e o servidor do gerador (reaproveita `relatorio/`; publicação em `aws/`). O repositório público do GitHub Pages recebe só o conteúdo de `app_campo/`. |
| 17 | Dias sem expediente | Feriados nacionais e estaduais (RJ) e pontos facultativos continuam fixos no código (`relatorio/calendario.py`), sem o usuário mexer. Feriados municipais, outros dias sem expediente e dias com expediente ficam na aba **"Configurações"** da planilha, que o Apps Script cria se não existir. (03/11/2026.) |
| 18 | Servidor do gerador | **AWS Lambda** (região São Paulo, `sa-east-1`), com a URL da função pública em modo streaming, publicado pelo script `aws/publicar_lambda.sh` no AWS CloudShell. Sem faturamento no Google Cloud. O Lambda é sempre gratuito dentro da cota (1 milhão de pedidos e 400 mil GB-s por mês); contas da AWS no "Free plan" precisam passar para o plano pago antes de 6 meses, sem custo, senão a conta é fechada. Lê o Drive como a **conta de serviço do Google** que o gerador no computador já usa: o `.json` dela fica numa variável da função (`GOOGLE_CREDENCIAIS_JSON`), nunca no repositório nem no pacote. Aceito sem login, mas só responde a quem manda o **código secreto** (`CHAVE_GERADOR`), guardado nas Propriedades do script e na configuração da função. O servidor **não grava no Drive**: a conta de serviço não tem espaço próprio no Drive; quem salva o `.docx` é o Apps Script, como a conta dona da planilha. (03/11/2026; antes, Google Cloud Run.) (Revisto em 13/11/2026: o CloudShell baixa só o que o gerador usa, `relatorio/`, o modelo, `aws/` e os `requirements`; o resto do projeto fica só no GitHub.) |
| 19 | Horário das fotos | A prefeitura de Quissamã não aceita fotos tiradas à noite: no relatório só entram lançamentos com o **Carimbo de data/hora** (a hora do registro no celular) **das 5:45 às 18:15** (inclusive, até o minuto). Só o Carimbo é conferido: nada de ler a hora dentro da foto, nem colunas de horário na planilha, nem aviso. Sem Carimbo (ou só com a data, sem a hora), o lançamento entra. No gerador, um lançamento registrado fora da faixa **fica fora do relatório**: não ocupa vaga e aparece nas ocorrências. No "Fechar o mês" ele **vai direto para "Lançamentos Antigos"**, de qualquer linha (antes ou depois do corte), com a **célula das fotos em preto** (texto branco); se for reaproveitado (decisão 13), só sai da aba. Exceção: a caixa **"Foto de dia"** marcada na linha (dias de verão, com luz depois das 18:15) faz o lançamento entrar normalmente. O app de campo não muda. (09/11/2026; revisto em 13/11/2026: antes havia as colunas "Horário da foto antes/depois" e depois a hora lida da própria foto.) |
| 20 | Carga horária e material | A página de carga horária de cada dia sai **preenchida** nos dias com expediente (nos outros, em branco). Mão de obra: horas fixas por dia (Amilto 8, Renato 4, Victor 2, Anderson 8, Oracy 8). Veículos e equipamentos: a medição tem o **mesmo total de horas todo mês** (233, 57, 128, 32, 233, 57, 128, 32, 120 e 40 h, na ordem da tabela do modelo), dividido pelos dias com expediente do período: o mesmo valor em todos, arredondado ao centésimo, e o **último dia acerta a diferença** para a soma bater (20 dias: 11,65 h; 21 dias: 11,10 h e 11,00 h no último). Os números ficam em `relatorio/carga_horaria.py`; o modelo tem os campos `{{HORAS_MAO_DE_OBRA_n}}` e `{{HORAS_EQUIPAMENTO_n}}`. No app de campo, a quantidade de lâmpada, reator e parafuso e os metros de cabo ficam bloqueados (e vazios) enquanto o material está em "Não usou". (13/11/2026) (Revisto em 18/11/2026: vale também para braço e luminária; com o material escolhido, a quantidade, ou os metros, é obrigatória e maior que zero. A tecla "Próximo" do teclado vai para o campo seguinte e não salva o lançamento.) |

## Arquitetura

```
 Celular Android (PWA, GitHub Pages)          Google (conta dona da planilha)
 ┌───────────────────────────────┐            ┌───────────────────────────────────┐
 │ Formulário → fila (IndexedDB) │── POST ──▶ │ Apps Script (doPost)              │
 │ Service worker (offline)      │  JSON      │  ├─ grava fotos na pasta do Drive │
 │ Envio automático ao ter rede  │ ◀── ok ─── │  └─ acrescenta linha na planilha  │
 └───────────────────────────────┘            │ Menu "Relatório > Fechar mês"     │
                                              │  ├─ pede datas e nome             │
                                              │  ├─ salva o .docx no Drive        │
                                              │  └─ move as linhas usadas para a  │
                                              │     planilha Lançamentos Antigos  │
                                              └──────┬─────────────────▲──────────┘
                                       POST JSON +   │                 │ .docx + linhas usadas
                                       código secreto│                 │ + ocorrências
                                              ┌──────▼─────────────────┴──────────┐
                                              │ Gerador Python (AWS Lambda)       │
                                              │ como a conta de serviço: exporta  │
                                              │ a planilha como .xlsx e baixa as  │
                                              │ fotos pelos links                 │
                                              └───────────────────────────────────┘

 Alternativa (servidor fora do ar): gerador no computador com .xlsx em entrada/; o mês é
 fechado pela janela quando o servidor voltar.
```

## Contrato de dados

### Planilha (aba "Lançamentos", linha 1 = cabeçalho)

Os nomes de coluna batem com os que `relatorio/planilha.py` já reconhece, para o gerador funcionar sem mudar a leitura:

| Coluna | Conteúdo |
|--------|----------|
| `Carimbo de data/hora` | Data e hora do **registro no celular** (não do envio), como data do Sheets. |
| `Logradouro` | Texto. |
| `Bairro` | Texto. |
| `Nº` | Texto (preservar "s/n", não converter para número). Obrigatório no app: sem número, o técnico escreve "s/n" (04/11/2026). O Apps Script ainda grava "s/n" se chegar vazio, de versões antigas do app. |
| `Data` | Data do serviço informada no app, como data do Sheets. |
| `Fotos (antes e depois)` | `https://drive.google.com/open?id=<ID_ANTES>, https://drive.google.com/open?id=<ID_DEPOIS>` (mesmo formato do Forms; 1º = antes, 2º = depois). |
| Material | `Lâmpada`, `Lâmpada (QTD)`, `Reator`, `Reator (QTD)`, `Cabo`, `Cabo (metros)`, `Braço`, `Braço (QTD)`, `Luminária`, `Luminária (QTD)`, `Eletroduto de pvc 3/4" (metros)`, `Cinta (par)`, `Porca/Arruela (QTD)`, `Parafuso`, `Parafuso (QTD)`, `Relé (QTD)`, `Base para relé (QTD)`, `Chave contactora`, `Disjuntor`, `Receptáculo (QTD)`, `Conector Perfurante (QTD)`. Em branco quando não usado. Quantidades e metros como número. Os títulos seguem o Forms; as cinco colunas "Quantidade" do Forms ganharam o nome do material. |
| `ID` | UUID do lançamento (controle de duplicidade). |
| `Recebido em` | Data e hora em que o Apps Script gravou. |
| `Reaproveitado` | Caixa de marcar, vazia nos lançamentos do app. O escritório marca (na caixa ou pelo menu **Relatório > Marcar linhas selecionadas como reaproveitadas**) as linhas que trouxe de "Lançamentos Antigos" ou da planilha antiga do Forms para entrar de novo num relatório. O gerador ignora a coluna. (04/11/2026) |
| `Foto de dia` | Caixa de marcar, vazia nos lançamentos do app. O escritório marca quando o lançamento foi registrado fora das 5:45–18:15, mas as fotos têm luz do dia (dias de verão): ele entra no relatório (decisão 19). Não vai para "Lançamentos Antigos". Conta na conferência das linhas: marcar depois de gerar obriga a gerar de novo. (12/11/2026) |

### Envio (POST do app para o Apps Script)

`Content-Type: text/plain;charset=utf-8` (evita a requisição prévia de CORS que o Apps Script não atende); corpo JSON:

```json
{
  "versao": 2,
  "id": "uuid",
  "registrado_em": "2026-10-30T14:05:00-03:00",
  "logradouro": "Rua ...",
  "bairro": "...",
  "numero": "123",
  "data": "2026-10-30",
  "lampada": "LVS 150", "lampada_qtd": "2",
  "...": "um campo para cada material, \"\" quando não usado (lista em apps_script/Logica.gs, CAMPOS)",
  "foto_antes":  {"tipo": "image/jpeg", "base64": "..."},
  "foto_depois": {"tipo": "image/jpeg", "base64": "..."}
}
```

Resposta JSON: `{"ok": true, "id": "...", "linha": 42, "duplicado": false}` ou `{"ok": false, "erro": "mensagem em pt-BR", "temporario": false}`.
Um ID já presente na planilha devolve `ok: true, duplicado: true` sem gravar de novo.

`versao` 2 (30/10/2026): acrescentou `data` e o material. Versão diferente entre app e script volta
com `temporario: true`: a fila espera e envia sozinha quando os dois estiverem iguais. Por isso o
script novo é publicado antes do app novo.

`temporario` (acrescentado em 30/10/2026, na execução do prompt 1):
- `false`: erro nos dados (campo vazio, foto com defeito). Só o técnico resolve, editando ou apagando o item.
- `true`: falha passageira (Google fora do ar, planilha ocupada, pasta de fotos mal configurada). O app tenta de novo sozinho, como faz quando falta internet.

### Drive

Pasta raiz configurada no Apps Script; subpastas `AAAA-MM` pelo mês do registro. Arquivos `<AAAA-MM-DD>_<id>_antes.jpg` / `_depois.jpg`.
Se o arquivo daquele ID já existe (envio anterior interrompido), reaproveitar em vez de duplicar.
A pasta raiz deve ser compartilhada como **Leitor** com o e-mail da conta de serviço do gerador.
A planilha também.

Relatórios gerados pelo "Fechar mês": pasta **"Relatórios"**, ao lado da planilha (criada se não existir).
Arquivos `<nome>.docx` e, se houver ocorrências, `<nome> - ocorrencias.txt`. Nunca sobrescrever:
se o nome já existir, `<nome> (2).docx`, `(3)` etc., como o gerador faz na pasta `saida/`.

### Aba "Configurações"

Criada pelo Apps Script (cabeçalho, explicação curta e colunas formatadas como texto) se não existir.
Três colunas, uma data por célula, a partir da linha 2:

| Coluna | Formato | Exemplo |
|--------|---------|---------|
| `Feriados municipais (repetem todo ano)` | DD/MM | `12/06` |
| `Outros dias sem expediente` | DD/MM/AAAA | `20/11/2026` (ponto facultativo decretado) |
| `Dias com expediente` | DD/MM/AAAA | `24/12/2026` (dia que seria folga, mas houve trabalho) |

Células em branco são ignoradas. Datas que o Planilhas converteu sozinho para data (em vez de texto)
também valem. Datas de "outros dias" e "dias com expediente" fora do período do relatório não têm
efeito, então podem ficar na aba de um mês para o outro. Uma célula inválida para a geração com uma
mensagem que diz a coluna e a linha. O gerador lê só a aba "Lançamentos" e ignora esta.

### Geração do relatório (Apps Script → servidor)

`POST <URL_GERADOR>/gerar`, cabeçalho `X-Chave: <CHAVE_GERADOR>`, corpo JSON:

```json
{
  "planilha_id": "id da planilha que chamou",
  "ate_linha": 131,
  "data_inicial": "27/09/2026",
  "data_final": "26/10/2026",
  "nome_arquivo": "RFM57",
  "feriados_municipais": ["12/06"],
  "outros_dias": [],
  "dias_com_expediente": []
}
```

`ate_linha`: a última linha da aba "Lançamentos" que o Apps Script viu ao abrir a geração. O
servidor ignora as linhas abaixo dela. Assim, um lançamento que chegue do celular durante a geração
não entra no relatório nem é apagado no fechamento.

Resposta de sucesso:

```json
{
  "ok": true,
  "nome_arquivo": "RFM57",
  "docx_base64": "...",
  "registros_usados": 120,
  "primeira_linha": 2,
  "ultima_linha_usada": 121,
  "sobra": {"de": 122, "ate": 131, "quantidade": 10},
  "fora_do_horario": [4, 125],
  "ocorrencias": ["27/09/2026 – Equipe 1, Ponto 2, foto ANTES (linha 3): ..."],
  "periodo": "27/09/2026 a 26/10/2026 (30 dias, 21 com expediente = 126 atividades)"
}
```

- `ultima_linha_usada`: até onde o "Fechar o mês" apaga. Com sobra, é a linha anterior à primeira
  que sobrou (`sobra.de - 1`). Sem sobra, é `ate_linha`, e `sobra` é `null`.
- `fora_do_horario` (12/11/2026): as linhas com o Carimbo de data/hora fora das
  5:45–18:15 e sem a caixa "Foto de dia" (decisão 19), em qualquer posição até `ate_linha`. Elas não
  contam em `registros_usados` nem na sobra, e cada uma tem uma linha nas ocorrências. O "Fechar o mês"
  as passa para "Lançamentos Antigos" com a célula das fotos em preto: as que estão depois de
  `ultima_linha_usada` saem uma a uma. O gerador publicado antes não manda o campo: nenhuma.
- Erro: `{"ok": false, "erro": "mensagem em pt-BR, pronta para mostrar ao usuário"}`. Exemplos:
  data inválida, período maior que 62 dias, aba sem lançamentos, planilha não compartilhada com a
  conta de serviço (mostrar o e-mail dela). Código secreto errado: HTTP 403 sem detalhes.
- `GET <URL_GERADOR>/` responde `{"ok": true, "servico": "relatorio"}` (teste de vida, sem código).
- O servidor precisa responder em menos de **~60 s**: é o limite fixo de cada chamada do `UrlFetchApp`
  (não configurável; o Apps Script inteiro tem 6 minutos). Com 16 downloads de fotos simultâneos, um
  mês de ~250 fotos leva ~15 s no servidor, mais uns 6 s para enviar a resposta. O arquivo de ~250
  fotos reduzidas a 600 px fica em torno de 15 MB, abaixo do limite de 50 MB de resposta do Apps
  Script. (Revisto em 03/11/2026, na execução do prompt 4: antes dizia 5 minutos.)

Antes de apagar, o "Fechar o mês" confere se as linhas 2 até `ultima_linha_usada` (e as de
`fora_do_horario` abaixo dela) são as mesmas de quando o relatório foi gerado: compara um resumo (hash) dos valores dessas linhas, guardado na
geração. Se alguém editou, apagou ou inseriu linhas nesse trecho, ele recusa com
"A planilha mudou desde que o relatório foi gerado. Gere de novo." e não apaga nada.

## Fora do escopo agora

- Login ou código secreto no envio (prever o ponto onde entraria).
- Campo de equipe.
- Campos além dos do Forms. Acrescentar um campo depois é uma linha no app (`campos.js`) e uma no Apps Script (`CAMPOS`), e a coluna é criada sozinha na planilha.
- Notificações ao escritório.
- Migração das linhas antigas do Forms para a planilha nova.
- Desativação do Forms (feita à mão depois do teste).

## Riscos conhecidos

- Endereço aberto: alguém com o link pode mandar lixo para a planilha. Aceito por ora (mesmo nível do Forms).
- O Android pode apagar dados do site se o armazenamento estiver cheio. Mitigar com `navigator.storage.persist()` e aviso na tela quando houver pendências antigas.
- Cotas do Apps Script (conta gratuita): folgadas para ~6 lançamentos por dia.
- Tempo da geração: o Apps Script espera no máximo ~60 s pela resposta. Medir com um mês real (o log
  do servidor mostra o tempo de cada etapa); se ficar perto do limite, aumentar os downloads
  simultâneos no servidor (`DOWNLOADS_SIMULTANEOS`) antes de pensar em outra arquitetura (por exemplo,
  geração em segundo plano com consulta do resultado).
- Código secreto vazado: quem tiver o código e a URL do servidor consegue gerar relatórios das
  planilhas compartilhadas com a conta de serviço (só leitura; não altera nada). Trocar o código
  nos dois lugares resolve.
- Chave da conta de serviço na AWS: quem entrar na conta da AWS consegue ler o `.json` e, com ele,
  ver as planilhas e fotos compartilhadas com a conta de serviço (só leitura). Mitigar com
  verificação em duas etapas na conta da AWS; se vazar, apagar a chave no Google Cloud, criar outra
  e trocar no servidor e no computador.
- Servidor fora do ar, ou conta da AWS fechada ao fim do plano gratuito: gerar no computador (decisão
  14) e fechar o mês pela janela quando o servidor voltar. Enquanto isso, as linhas do mês continuam na
  aba.
