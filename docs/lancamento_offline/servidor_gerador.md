# Servidor do gerador (AWS Lambda)

Passo a passo para quem mantém o programa. O servidor roda o mesmo código de `relatorio/` e é chamado
pelo menu **Relatório > Fechar mês** da planilha. Ele lê a planilha direto do Drive como a conta de
serviço do Google, monta o `.docx` e devolve o arquivo ao Apps Script, que salva no Drive. O servidor
**não grava nada no Drive**. Contrato e decisões: [especificacao.md](especificacao.md) (decisões 13, 14,
17 e 18).

Tudo é feito pelo navegador, no **AWS CloudShell** (um terminal da AWS que já tem o `aws`, o Python e
o `git`). Não é preciso instalar nada no computador. O script [aws/publicar_lambda.sh](../../aws/publicar_lambda.sh)
faz a publicação inteira.

O que o script cria na conta da AWS, na região **São Paulo (`sa-east-1`)**:

| Item          | Nome                                      | Para quê                                                                                                                                 |
| ------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Função Lambda | `relatorio-gerador`                       | Roda o gerador (Python 3.12, 2048 MB, limite de 300 s).                                                                                  |
| URL da função | `https://....lambda-url.sa-east-1.on.aws` | Endereço chamado pelo Apps Script (`URL_GERADOR`). Pública, protegida pelo código secreto. Modo streaming, para respostas acima de 6 MB. |
| Papel do IAM  | `relatorio-gerador-lambda`                | Só permite à função gravar os logs no CloudWatch.                                                                                        |

Custo: zero. O Lambda é **sempre gratuito** até 1 milhão de pedidos e 400 mil GB-segundos por mês, e
uma geração usa uns 100 GB-segundos. Os logs ficam dentro da cota gratuita do CloudWatch.

---

## 1. Preparar a conta da AWS (uma vez)

1. Entre no console da AWS: <https://console.aws.amazon.com/>.
2. **Plano da conta.** Contas criadas a partir de 15/07/2025 começam no **plano gratuito ("Free
   plan")**, que dura **6 meses**. No fim, a AWS **fecha a conta e apaga o servidor**, a não ser que ela
   passe para o plano pago. Veja a data em Menu > **Billing and Cost Management** > **Free Tier**.
   Antes do fim, clique em **Upgrade plan**. No plano pago o Lambda continua grátis dentro dos limites
   acima. Contas mais antigas não têm esse prazo.
3. **Alerta de custo (recomendado).** Billing and Cost Management > **Budgets** > **Create budget** >
   modelo **Zero spend budget**, com o seu e-mail. A AWS avisa se aparecer qualquer cobrança.
4. **Proteja a conta com verificação em duas etapas (MFA).** Canto superior direito > nome da conta >
   **Security credentials** > **Assign MFA device**. A chave da conta de serviço do Google fica
   guardada na função, e quem entra na conta da AWS consegue lê-la.
5. No topo do console, escolha a região **América do Sul (São Paulo) sa-east-1**.
6. Abra o **CloudShell**: ícone `>_` na barra superior (ou pesquise "CloudShell").

## 2. Gerar o código secreto

O código secreto impede que outra pessoa use o servidor. Ele fica em dois lugares: na configuração da
função (`CHAVE_GERADOR`) e nas Propriedades do script da planilha (veja `apps_script/LEIA-ME.md`).

No CloudShell:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Copie o resultado para um lugar seguro (um gerenciador de senhas). **Nunca** coloque o código num
arquivo do repositório, numa mensagem ou num e-mail.

## 3. Levar o código e a credencial ao CloudShell

**Código.** Antes, no computador, confirme que as mudanças foram enviadas ao GitHub (`git push`). O
CloudShell só vê o que está no GitHub.

O repositório `github.com/matheus-souza03/relatorio-fotografico` é **público** (conferido em
03/11/2026). No CloudShell:

```bash
git clone --filter=blob:none --sparse https://github.com/matheus-souza03/relatorio-fotografico.git
cd relatorio-fotografico
git sparse-checkout set --no-cone /relatorio/ /modelo/modelo_dia.docx /aws/ /requirements.txt /requirements-servidor.txt
ls   # deve mostrar só: aws  modelo  relatorio  requirements-servidor.txt  requirements.txt
```

Só vem o que o gerador usa: o código (`relatorio/`), o modelo, os scripts da AWS (`aws/`) e as listas
de bibliotecas. O app de campo, o Apps Script, a documentação e os testes ficam só no GitHub. A pasta
`credenciais/` também não vem, e o `.json` nunca foi para o GitHub (`credenciais/` está no
`.gitignore`). Por ser público, qualquer pessoa vê o código do servidor. Não tem problema, porque o
código secreto e a chave do Google ficam só na configuração da função. Por isso nenhum dos dois pode
ser escrito em arquivo do repositório.

Se o repositório passar a ser privado, use uma destas formas:

- **Token do GitHub (só leitura):** em GitHub > Settings > Developer settings > Personal access tokens >
  **Fine-grained tokens**, crie um token só para este repositório, com **Contents: Read-only** e
  validade curta. Depois rode os comandos acima com este endereço no `git clone`:
  `https://matheus-souza03@github.com/matheus-souza03/relatorio-fotografico.git`. Cole o token quando
  pedir a senha. Apague o token no GitHub depois de publicar.
- **Arquivo .zip:** no computador, dentro da pasta do projeto, rode
  `git archive --format=zip -o gerador.zip HEAD relatorio modelo/modelo_dia.docx aws requirements.txt requirements-servidor.txt`.
  Ele só inclui esses arquivos, como estão no Git, então `credenciais/` fica de fora. **Não** compacte
  a pasta pelo Finder/Explorer, porque isso levaria o `.json`. No CloudShell, use **Actions > Upload
  file** e depois `mkdir relatorio-fotografico && cd relatorio-fotografico && unzip ../gerador.zip`.

**Credencial do Google.** O servidor usa a **mesma conta de serviço** do gerador no computador: o
`.json` da pasta `credenciais/` (só leitura, e só enxerga o que foi compartilhado com ela). No
CloudShell, **Actions > Upload file** > escolha esse `.json`. Ele vai para a pasta inicial
(`~/nome-do-arquivo.json`). O script guarda uma cópia na configuração da função e oferece apagar o
arquivo do CloudShell. Responda **S**.

## 4. Publicar

Ainda na pasta `relatorio-fotografico` do CloudShell:

```bash
bash aws/publicar_lambda.sh
```

Na primeira vez, o script pede:

1. o código secreto (cole e tecle Enter; ele não aparece na tela);
2. o caminho do `.json` enviado, por exemplo `~/central-octane-510419-j6-90a3917e1e74.json`.

Depois ele:

- monta o pacote da função: as bibliotecas, `relatorio/`, o modelo e o `aws/run.sh`, nada mais do
  projeto;
- confere que não há nenhum `.json` nem nada de `credenciais/` no pacote;
- cria o papel e a função;
- libera a URL.

Leva uns 2 minutos. No fim aparece:

```
Pronto. URL do gerador (URL_GERADOR): https://lls46ftzauhuworybzdeawtaoe0jaius.lambda-url.sa-east-1.on.aws
```

Essa URL vai nas Propriedades do script, junto com o código secreto.

O script deixa a função baixando **16 fotos ao mesmo tempo** (`DOWNLOADS_SIMULTANEOS`), porque o Apps
Script espera no máximo ~60 s pela resposta. Para mudar, vá em Lambda > `relatorio-gerador` >
**Configuration** > **Environment variables** > **Edit**. As publicações seguintes mantêm o valor.

## 5. Testar

```bash
URL=$(aws lambda get-function-url-config --region sa-east-1 --function-name relatorio-gerador --query FunctionUrl --output text)
URL=${URL%/}

# Teste de vida (sem código): deve responder {"ok": true, "servico": "relatorio"}
curl -s "$URL/"

# Código errado: deve responder 403
curl -s -o /dev/null -w "%{http_code}\n" -X POST "$URL/gerar" -H "X-Chave: errado"
```

O primeiro pedido depois de um tempo parado leva uns segundos a mais: o Lambda está ligando.

Geração com a **planilha de teste**. O ID da planilha é o trecho entre `/d/` e `/edit` do endereço dela.
Em `ate_linha`, use a última linha preenchida da aba "Lançamentos". Ajuste as datas:

```bash
read -rs CHAVE   # cole o código secreto e tecle Enter

cat > pedido.json <<'FIM'
{
  "planilha_id": "ID_DA_PLANILHA_DE_TESTE",
  "ate_linha": 20,
  "data_inicial": "27/10/2026",
  "data_final": "26/11/2026",
  "nome_arquivo": "TESTE",
  "feriados_municipais": [],
  "outros_dias": [],
  "dias_com_expediente": []
}
FIM

curl -s -X POST "$URL/gerar" -H "X-Chave: $CHAVE" -H "Content-Type: application/json" \
  --data @pedido.json -o resposta.json

python3 - <<'FIM'
import base64, json
r = json.load(open("resposta.json"))
if not r["ok"]:
    raise SystemExit("ERRO: " + r["erro"])
open("TESTE.docx", "wb").write(base64.b64decode(r.pop("docx_base64")))
print(json.dumps(r, ensure_ascii=False, indent=2))
FIM
```

Para baixar o arquivo, use **Actions > Download file** e o caminho `relatorio-fotografico/TESTE.docx`.
Confira `ultima_linha_usada`, `sobra` e as `ocorrencias`, e abra o `.docx`. Depois apague os arquivos
do teste com `rm resposta.json TESTE.docx`.

Se aparecer "O gerador não tem acesso a esta planilha", compartilhe a planilha como **Leitor** com o
e-mail mostrado na mensagem. Fotos com "Foto não encontrada no Google Drive" indicam que a pasta das
fotos não foi compartilhada com esse e-mail.

## 6. Atualizar depois de mudar o código

Se a mudança também mexe no Apps Script (por exemplo, um campo novo na resposta, como
`fora_do_horario`), cole e salve antes o código novo na planilha e rode o `testarConfiguracao`
([apps_script/LEIA-ME.md](../../apps_script/LEIA-ME.md), "Depois de mudar o código"). Só depois
publique o gerador.

Envie as mudanças ao GitHub e, no CloudShell:

```bash
cd ~/relatorio-fotografico && git pull
bash aws/publicar_lambda.sh
```

O `git pull` só traz as mudanças dos arquivos do passo 3; o resto do projeto continua fora do
CloudShell. O código secreto e a credencial continuam os mesmos. A pasta do CloudShell fica guardada
entre uma sessão e outra, mas a AWS apaga pastas sem uso por 120 dias. Se o `cd` falhar, refaça o
`git clone` do passo 3.

**Pasta do CloudShell com o projeto inteiro** (`apps_script/`, `app_campo/`, `docs/`...): é uma
pasta criada antes de 13/11/2026. Rode uma vez, antes do `git pull`:

```bash
cd ~/relatorio-fotografico
git sparse-checkout set --no-cone /relatorio/ /modelo/modelo_dia.docx /aws/ /requirements.txt /requirements-servidor.txt
```

Os outros arquivos saem da pasta e continuam no GitHub. Os próximos `git pull` não trazem mais.

## 7. Trocar o código secreto ou a credencial do Google

Troque o código se ele vazar, ou se alguém que o conhecia sair da equipe. Troque a credencial se
criar uma chave nova para a conta de serviço (e apague a antiga no Google Cloud).

```bash
cd ~/relatorio-fotografico
bash aws/publicar_lambda.sh --configurar
```

Deixe em branco o que não for trocar. Logo em seguida, troque o `CHAVE_GERADOR` nas Propriedades do
script da planilha. Entre uma troca e outra, o "Fechar mês" recebe "acesso negado"; faça as duas
juntas.

## 8. Ver os logs

Console > **CloudWatch** > **Log groups** > `/aws/lambda/relatorio-gerador`. Ou, no CloudShell:

```bash
aws logs tail /aws/lambda/relatorio-gerador --region sa-east-1 --since 1h
```

Cada geração registra:

- o pedido (planilha, até qual linha, nome do arquivo);
- o tempo de cada etapa: `Exportar planilha`, `Baixar fotos` (com a quantidade de fotos e de erros)
  e `Montar documento` (registros usados, sobra, fora do horário, tamanho do `.docx` e tempo total).

As mensagens têm a gravidade no campo `"severity"`. Para ver só os erros: `--filter-pattern ERROR`.
Erros inesperados aparecem com `"severity": "ERROR"` e o detalhe técnico. O usuário vê só "Erro
inesperado no gerador. Avise quem mantém o programa." O código secreto nunca é registrado. Pedidos com
o código errado aparecem como `Pedido recusado: código secreto ausente ou errado`.

## Tempo e tamanho

Medido em 03/11/2026, no mesmo ambiente do Lambda (Amazon Linux, Python 3.12, CPU de uma função de
2048 MB). O teste usou 126 lançamentos, fotos falsas de 1600 px como as do app e download simulado de
0,8 s por foto:

- **16 downloads simultâneos (o que o script configura):** ~15 s no total.
- **6 downloads simultâneos (o padrão do gerador no computador):** ~36 s. A montagem do `.docx` leva
  ~2 s; o resto é download.
- **Tamanho:** as fotos reais já reduzidas a 600 px têm em média 54 KB. Um mês de ~250 fotos dá um
  `.docx` de ~14 MB e uma resposta de ~18 MB (o base64 aumenta 1/3).

Limites que importam:

- A URL da função usa o modo streaming: aceita respostas de até 200 MB. Depois dos primeiros 6 MB, a
  AWS envia a 2 MB/s, o que soma uns 6 s a uma resposta de 18 MB.
- **O Apps Script aceita respostas de até 50 MB.** Isso dá uns 550 a 600 fotos (~45 dias com
  expediente). Um período de 62 dias com quase todos os dias úteis cheios pode passar disso. Nesse
  caso, gere em dois relatórios.
- **O Apps Script desiste de cada chamada em ~60 s** (limite fixo do `UrlFetchApp`). Somando a partida
  do Lambda e o envio da resposta, sobra uns 40 s para o servidor. Se o `Total` nos logs passar de
  ~35 s, aumente `DOWNLOADS_SIMULTANEOS` (passo 4) para 24. Um período de 62 dias cheio chega perto do
  limite.

## Problemas comuns

| Mensagem ou sintoma                                                                      | O que fazer                                                                                                                                           |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sem acesso à AWS` ao rodar o script                                                     | Rode no CloudShell do console, não no computador.                                                                                                     |
| `não foi possível liberar a URL da função` com `--invoked-via-function-url`              | O `aws` do CloudShell está desatualizado. Feche e abra o CloudShell, ou rode **Actions > Restart**.                                                   |
| 403 em **todos** os pedidos, até no teste de vida                                        | A URL está sem as permissões públicas. Rode `bash aws/publicar_lambda.sh` de novo: ele recoloca as duas.                                              |
| Resposta 403 só no `/gerar`, com o código certo                                          | O `CHAVE_GERADOR` da função e o das Propriedades do script estão diferentes. Refaça o passo 7.                                                        |
| "O servidor não tem as credenciais do Google" ou "não é o .json de uma conta de serviço" | Rode `bash aws/publicar_lambda.sh --configurar` e informe o `.json` da pasta `credenciais/`.                                                          |
| "O Google recusou as credenciais do servidor"                                            | A chave da conta de serviço foi apagada ou desativada no Google Cloud. Crie outra chave (LEIAME.md, Opção A) e rode `--configurar`.                   |
| "O gerador não tem acesso a esta planilha"                                               | Compartilhe a planilha como Leitor com o e-mail mostrado.                                                                                             |
| "A Google Drive API não está ativada"                                                    | No Google Cloud do projeto da conta de serviço, ative a Google Drive API (APIs e serviços > Biblioteca).                                              |
| "O gerador não respondeu" na planilha, mas o log mostra a geração terminando          | A geração passou dos ~60 s que o Apps Script espera. Aumente `DOWNLOADS_SIMULTANEOS` (passo 4) ou gere um período menor.                              |
| Conta da AWS fechada ao fim do plano gratuito                                            | Passe para o plano pago antes do fim (passo 1.2). Enquanto isso, gere no computador e feche o mês pela planilha quando o gerador voltar (`apps_script/LEIA-ME.md`, item 7). |

## Rodar no computador (para desenvolver)

```bash
pip install -r requirements-servidor.txt -r requirements-dev.txt
python -m pytest
CHAVE_GERADOR=teste flask --app relatorio.servidor run --port 8080
```

Para testar com o Google de verdade no computador, coloque o conteúdo do `.json` da pasta
`credenciais/` na variável `GOOGLE_CREDENCIAIS_JSON` antes do `flask run`:
`export GOOGLE_CREDENCIAIS_JSON="$(cat credenciais/*.json)"`.

Para só montar o pacote do Lambda e conferir o conteúdo: `bash aws/publicar_lambda.sh --pacote`. O
pacote fica em `build/relatorio-gerador.zip`, que não vai para o Git.
