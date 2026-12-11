# Prompt 3: Gerador na nuvem (Cloud Run)

> Executado em 03/11/2026. Na mesma data o servidor foi levado do Cloud Run para o **AWS Lambda**,
> porque o Google Cloud exigiu pré-pagamento para o faturamento. Valem a decisão 18 da especificação,
> `aws/` e `docs/lancamento_offline/servidor_gerador.md`; as partes de Cloud Run abaixo ficam só como
> registro.

Leia antes de começar:
- `docs/lancamento_offline/especificacao.md` inteiro, principalmente as decisões 13, 14, 17 e 18 e a
  seção "Geração do relatório (Apps Script → servidor)";
- `relatorio/` inteiro, `tests/`, `LEIAME.md` e `requirements*.txt`.

A especificação é a fonte da verdade. Se algo aqui conflitar com ela, pare e pergunte.

## Objetivo

O mesmo código do gerador passa a rodar num servidor no Google Cloud Run. Quem chama o servidor é
o menu "Relatório > Fechar mês" da planilha, que será feito no prompt 4. O servidor:
- lê a planilha direto do Drive;
- monta o `.docx`;
- devolve o arquivo, as linhas usadas e as ocorrências.

**O uso no computador não muda.** `gerar_relatorio.py`, os atalhos, o `configuracao.ini` e a pasta
`entrada/` continuam funcionando igual, como alternativa. Os testes atuais devem passar sem
alteração no que verificam. Não altere a lógica de distribuição, calendário ou documento.

## Tarefa

1. **`relatorio/principal.py`**: separe a montagem do relatório da leitura e gravação de arquivos.
   - Crie uma função que recebe a configuração, os registros e um jeito de obter as fotos, e devolve
     um resultado com:
     - o `.docx` (em bytes ou pronto para salvar);
     - as ocorrências;
     - os registros usados e a sobra;
     - o texto do período.
   - `gerar()` passa a usar essa função e mantém as mensagens no terminal e os arquivos em `saida/`.
   - O servidor usa a mesma função, sem `print` e sem gravar em `saida/`.

2. **`relatorio/config.py`**: exponha uma função que monta a `Configuracao` a partir de valores
   soltos:
   - datas e nome como texto;
   - as três listas de dias como listas de texto.

   Ela usa as mesmas validações e mensagens de `carregar()`, inclusive o limite de 62 dias e a
   limpeza do nome do arquivo. `carregar()` passa a usá-la.

3. **`relatorio/planilha.py`**:
   - se existir a aba "Lançamentos", use-a. Senão, mantenha a regra atual (primeira aba com cabeçalho);
   - aceite um `ate_linha` opcional em `ler_registros`. Linhas abaixo dele são ignoradas, como se
     não existissem;
   - as colunas `ID`, `Recebido em`, `Data` e as de material devem continuar ignoradas sem aviso.
     Confira com uma planilha no formato da especificação.

4. **`relatorio/google_drive.py`**:
   - **Credenciais no servidor**: `google.auth.default(scopes=ESCOPOS)`. No Cloud Run, isso usa a
     conta de serviço do serviço, sem arquivo `.json`. Mantenha `carregar_credenciais` como está,
     para o computador.
   - **Exportar a planilha**: `GET https://www.googleapis.com/drive/v3/files/{id}/export?mimeType=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
     - Reaproveite a sessão autorizada, as novas tentativas e o tratamento de erros que já existem.
       O escopo `drive.readonly` basta.
     - Erro de permissão (403/404): explique que a planilha precisa estar compartilhada como
       **Leitor** com o e-mail da conta de serviço e mostre esse e-mail. No Cloud Run, o e-mail só
       aparece depois de renovar o token.
   - **Fotos no servidor**: cache numa pasta temporária, porque o Cloud Run não guarda arquivos entre
     execuções. O número de downloads simultâneos deve poder ser ajustado por variável de ambiente
     (`DOWNLOADS_SIMULTANEOS`), com o valor atual como padrão.

5. **`relatorio/servidor.py`**: servidor HTTP com Flask, servido por gunicorn.
   - `GET /`: teste de vida, sem código secreto.
   - `POST /gerar`: segue o contrato da especificação.
   - **Código secreto**:
     - compare `X-Chave` com a variável de ambiente `CHAVE_GERADOR` usando `hmac.compare_digest`;
     - código errado ou ausente: HTTP 403 sem detalhes;
     - servidor sem `CHAVE_GERADOR`: recusa tudo e registra o motivo no log.
   - **Validação do corpo**:
     - `planilha_id` no formato de ID do Drive;
     - `ate_linha` inteiro ≥ 2;
     - datas, nome e as três listas pela função do item 2.
   - **Passos da geração**:
     1. exportar a planilha;
     2. ler com `ate_linha`;
     3. montar o relatório;
     4. responder com `docx_base64`, `ultima_linha_usada` (com sobra: `sobra.de - 1`; sem sobra:
        `ate_linha`), `sobra`, `ocorrencias` e os demais campos da especificação.
   - Aba sem nenhum lançamento até `ate_linha`: `ok: false` com mensagem clara.
   - **Erros**:
     - `ErroConfiguracao`, `ErroPlanilha`, `ErroCredenciais` e `ErroModelo` viram `ok: false`, com a
       mensagem em pt-BR e status 4xx;
     - erro inesperado: status 500, `ok: false`, "Erro inesperado no gerador. Avise quem mantém o
       programa.", e o traceback só no log.
   - **Log** (stdout, que vai para o Cloud Logging): o tempo de cada etapa (exportar, baixar fotos,
     montar) e a quantidade de registros e fotos. Nunca registre o código secreto.
   - O servidor **não grava nada no Drive** (decisão 18).

6. **Publicação**:
   - `Dockerfile` na raiz:
     - `python:3.12-slim`;
     - gunicorn com 1 worker e timeout de 330 s;
     - porta pela variável `PORT`.
   - `requirements-servidor.txt`: o `requirements.txt` mais `flask` e `gunicorn`.
   - `.gcloudignore` e `.dockerignore`:
     - deixam de fora `credenciais/`, `entrada/`, `saida/`, `tests/`, `app_campo/`, `apps_script/`,
       `docs/`, `.agents/`, `.claude/`, `.git/`, os atalhos `.bat`/`.command` e os caches;
     - `modelo/modelo_dia.docx` precisa entrar;
     - **confirme que nenhum `.json` de `credenciais/` vai para a imagem**, por exemplo com
       `gcloud meta list-files-for-upload` ou montando a imagem localmente, e mostre o resultado.
   - `docs/lancamento_offline/servidor_gerador.md`: passo a passo em pt-BR para quem mantém o
     programa. Deve explicar:
     - ativar o faturamento e as APIs (Cloud Run, Cloud Build, Artifact Registry) no projeto que já
       tem a conta de serviço;
     - gerar o código secreto (`python3 -c "import secrets; print(secrets.token_urlsafe(32))"`);
     - publicar pelo **Cloud Shell** (no navegador, sem instalar nada), com o comando
       `gcloud run deploy` completo:
       - região `southamerica-east1`;
       - `--service-account` com o e-mail da conta de serviço;
       - `--allow-unauthenticated`;
       - `--timeout`, `--memory 1Gi`, `--concurrency 1`, `--max-instances` baixo;
       - `--set-env-vars CHAVE_GERADOR=...`;
     - testar com `curl` (vida e geração com a planilha de teste);
     - atualizar o servidor depois de mudar o código;
     - trocar o código secreto;
     - ver os logs.

     Explique como levar o código ao Cloud Shell sem levar `credenciais/`. O repositório está em
     `github.com/matheus-souza03/relatorio-fotografico`; confira se ele é privado e diga o que
     fazer nos dois casos.

7. **`LEIAME.md`**: só a parte "Para quem mantém o programa" (módulo `servidor`, onde fica o passo
   a passo de publicação). O "Uso mensal" muda no prompt 4.

## Testes

Acrescente em `tests/`:
- `config`: montar a configuração a partir de listas (válidas, data inválida, período longo, nome
  com caracteres proibidos);
- `planilha`: aba "Lançamentos" escolhida mesmo não sendo a primeira; aba "Configurações" ignorada;
  `ate_linha` corta as linhas de baixo; colunas extras ignoradas sem aviso;
- `google_drive`: exportação com sessão falsa (sucesso, 403 com o e-mail na mensagem, 404);
- `servidor`, com o cliente de teste do Flask e exportação e fotos falsas:
  - `GET /`;
  - 403 sem código e com código errado;
  - geração com sobra e sem sobra, conferindo `ultima_linha_usada`, `sobra` e se `docx_base64` abre
    como `.docx`;
  - data inválida vira `ok: false` com a mensagem;
  - aba vazia.

Rode `pytest` e mostre o resultado.

Meça o tempo de montagem com um mês realista: uns 126 registros, com fotos falsas de 1600 px como
as do app e o download simulado. Informe esse tempo e o tamanho do `.docx`. Se tiver Docker,
monte a imagem e faça um `GET /` e um `POST /gerar` com dados falsos contra ela. No fim, liste o
que não foi possível verificar sem o Google de verdade, por exemplo a publicação e as credenciais
no Cloud Run.

Textos para o usuário em pt-BR simples. Siga o estilo do código Python do repositório (nomes em
português, comentários curtos).
