# App de campo "Manutenção"

Página que o técnico instala no celular Android para lançar os serviços: foto do antes, foto do
depois, logradouro, bairro, número, data do serviço e o material usado (os mesmos campos do
Google Forms). Funciona **sem internet**. O lançamento fica guardado no
celular e é enviado sozinho para a planilha quando a internet volta.

A planilha recebe os dados pelo Apps Script (pasta `apps_script/`). Configure e publique o Apps
Script primeiro, porque você vai precisar da URL dele.

## 1. Antes de publicar

1. Abra `config.js` e troque `COLE_AQUI_A_URL_DO_APPS_SCRIPT` pela URL do app da Web do Apps
   Script (termina em `/exec`). Mantenha as aspas.
2. Abra `sw.js` e aumente o número em `const VERSAO = "1";` (por exemplo, para `"2"`).
   **Faça isso a cada mudança em qualquer arquivo.** É assim que os celulares percebem que há
   uma versão nova.

## 2. Publicar no GitHub Pages

O repositório precisa ser **público** e ter só o app. Nenhum arquivo do app tem senha ou dado
secreto. A URL do Apps Script fica visível, como já acontece com o link do Forms.

1. No GitHub, crie um repositório público, por exemplo `manutencao`.
2. Clique em **Add file > Upload files** e arraste estes arquivos e a pasta `icones`:
   `index.html`, `estilo.css`, `app.js`, `campos.js`, `config.js`, `envio.js`, `fila.js`,
   `fotos.js`, `regras.js`, `sw.js`, `manifest.webmanifest`, `icones/`.
   **Não envie a pasta `tests/`** nem este LEIA-ME.
3. Clique em **Commit changes**.
4. Em **Settings > Pages**, em "Build and deployment", escolha **Deploy from a branch**, branch
   **main**, pasta **/ (root)**, e salve.
5. Em um ou dois minutos o endereço aparece no topo dessa página, algo como
   `https://seu-usuario.github.io/manutencao/`.

O app usa só caminhos relativos. Para levá-lo a outro servidor no futuro, basta copiar os mesmos
arquivos para qualquer endereço com `https`.

## 3. Instalar no Android do técnico

1. No celular, abra o endereço no **Chrome**, com internet.
2. Toque no menu **⋮** > **Adicionar à tela inicial** (ou **Instalar app**). Confirme.
3. Abra o app pelo ícone **Manutenção** uma vez, ainda com internet. Na primeira abertura ele
   guarda tudo o que precisa para funcionar sem internet.
4. Faça um lançamento de teste e veja se aparece "Enviado".

## 4. Trocar de planilha (do teste para a oficial)

1. **Confira se a fila do celular está vazia** ("Tudo enviado" no topo). O que estiver na fila
   na hora da troca vai para a planilha nova.
2. Troque a URL em `config.js` e aumente `VERSAO` em `sw.js`.
3. Envie os dois arquivos para o GitHub (**Add file > Upload files** substitui os antigos).
4. Ao abrir o app com internet, o técnico vê **"Nova versão disponível. Toque para atualizar."**
   e toca no aviso.

Qualquer outra mudança no app segue os passos 2 a 4.

## 5. Marca e ícones

Os arquivos da pasta `icones/` vêm dos originais da SENCO que também estão lá:
`icone_azul.png`, `icone_amarelo.png` e `logo.png`.

- `marca.png` (120×120): o símbolo azul, mostrado com 32 px ao lado de "Manutenção" no topo.
  O logo completo não é usado no app: sobre o topo amarelo as partes amarelas dele somem, e
  "engenharia" fica pequeno demais para ler.
- `icone-192.png` e `icone-512.png`: o símbolo azul sobre fundo amarelo, para a tela inicial.
- `icone-maskable-512.png`: o mesmo, com o símbolo um pouco menor, porque o Android recorta as
  bordas (círculo, gota etc.).

Para trocar, substitua esses arquivos mantendo nomes e tamanhos, aumente `VERSAO` em `sw.js` e
publique. Para o ícone mudar num celular onde o app já está instalado, pode ser preciso remover o
app e instalar de novo. Os originais grandes (`icone_azul.png`, `icone_amarelo.png`, `logo.png`)
podem ir para o GitHub junto com a pasta, mas o app não os usa.

## 6. Como a fila funciona

- Cada lançamento entra na fila do celular e é enviado **um de cada vez, na ordem em que foi
  feito**. Por isso a ordem das linhas na planilha é a ordem dos registros.
- O envio é tentado ao abrir o app, quando a internet volta, a cada 30 segundos com o app aberto
  e, no Chrome do Android, também com o app fechado (envio em segundo plano).
- Se o Android fechar o app no meio de um envio (por exemplo, o técnico trocou de app), a planilha
  pode já ter gravado sem o celular saber. Ao reabrir, o item mostra "Enviando…" por até uns 30
  segundos e depois vira "Enviado". A planilha reconhece o lançamento e não grava de novo.
- **Pendente:** ainda não foi. Se já houve tentativa, o app mostra o motivo.
- **Erro:** a planilha recusou os dados (por exemplo, campo vazio). A fila **para** nesse item até
  o técnico tocar em **Corrigir** ou **Apagar**. Os seguintes esperam, para não mudar a ordem.
- Falhas do Google ou da internet não viram erro. O item fica pendente e o app tenta de novo sozinho.
- **Enviado:** chegou à planilha. As fotos saem do celular, e o item fica na lista por 7 dias, só
  com o texto. Depois de enviado, correção só na planilha, pelo escritório.
- O que está sendo digitado fica guardado como rascunho. Se o Android fechar o app no meio, nada
  se perde.
- Se houver algo sem enviar há mais de 2 dias, aparece um aviso no topo.

## 7. Mudar as opções ou acrescentar um campo

Os campos ficam na lista `CAMPOS`, no arquivo `campos.js`. A tela, a validação e o envio usam
essa lista.

**Pôr ou tirar uma opção** (por exemplo, um tipo de lâmpada): edite a lista no começo de
`campos.js` (`LAMPADAS`, `REATORES`, `CABOS`, `PARAFUSOS`) ou as `opcoes` do campo. Mantenha as
aspas e as vírgulas, como `"LVS 100", "LVS 150"`. O Apps Script não precisa mudar.

**Acrescentar um campo**: uma linha em `CAMPOS` aqui e a mesma `chave` em `CAMPOS` do Apps Script
(veja "Acrescentar um campo" em `apps_script/LEIA-ME.md`). O que cada coisa da linha faz está
explicado no começo de `campos.js`:

- campo de escrever: só `chave`, `rotulo` e `nome`. Para número, `tipo: "numero"` (abre o
  teclado de números);
- escolhas em botões lado a lado: `opcoes: ["1", "2", "3"]`. Bom para até umas 4 opções curtas.
  Tocar de novo no escolhido desmarca;
- escolhas numa lista que abre por cima: `opcoes` e `lista: true`. Bom para listas compridas;
- `junto: true` deixa o campo colado ao de cima, como a quantidade de cada material.
- `material: "cabo"` liga o campo ao material de cima, como a quantidade de cada material e os metros
  de cabo. Com o material em "Não usou", o campo fica bloqueado e vazio. Com o material escolhido, ele
  é obrigatório e não aceita zero.

Em qualquer mudança, aumente `VERSAO` em `sw.js` e publique.

## 8. Para quem desenvolve

Na pasta do projeto, com o [Node.js](https://nodejs.org) 22 ou mais novo:

```
node --test "app_campo/tests/*.test.js"
```

Testa as regras e o envio da fila com uma fila em memória. Também confere se os campos e o
formato do envio batem com o Apps Script.

Roteiro no Chrome de verdade (opcional, precisa do Google Chrome instalado):

```
node app_campo/tests/teste_navegador.mjs /caminho/para/os/prints
```

O roteiro sobe o app e uma planilha falsa que roda o código real do Apps Script. Depois ele lança
sem internet, abre o app com o servidor desligado, volta a internet, força erros, corrige, apaga
e atualiza a versão. Ele salva um print de cada etapa. As decisões de aparência estão em
`docs/lancamento_offline/design_app_campo.md`.
