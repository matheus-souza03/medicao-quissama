# Prompt 2: App de campo (PWA offline com fila)

Leia `docs/lancamento_offline/especificacao.md` inteiro e o código de `apps_script/` (feito no prompt 1) antes de começar. O contrato de envio está na especificação.

## Tarefa

Crie `app_campo/`, uma PWA em **HTML, CSS e JavaScript puros, sem etapa de build** (será publicada copiando os arquivos para o GitHub Pages). Só caminhos relativos, para funcionar em qualquer subcaminho ou em outro servidor no futuro.

Arquivos esperados (ajuste se precisar):
- `index.html`, `estilo.css`, `app.js`, `fila.js` (IndexedDB), `fotos.js` (redução), `envio.js`, `sw.js` (service worker), `manifest.webmanifest`, ícones em `icones/`.
- `config.js`: só `URL_APPS_SCRIPT = "..."`. Trocar essa URL é a forma de passar da planilha de teste para a oficial.
- `LEIA-ME.md`: como publicar no GitHub Pages (repositório público só com esta pasta), como instalar no Android (Chrome > "Adicionar à tela inicial") e como trocar a URL.

## Telas

1. **Novo lançamento**: logradouro, bairro, número (teclado de texto, aceita "s/n"), foto do antes, foto do depois (`<input type="file" accept="image/*">`, que no Android oferece câmera ou galeria), com miniatura. Todos obrigatórios. Botão "Salvar". Ao salvar, o item entra na fila e o formulário é limpo, com a mensagem "Salvo. Será enviado quando houver internet." (ou "Enviado", se sair na hora).
2. **Fila**: lista com endereço, data/hora do registro e situação: *Pendente*, *Enviando*, *Erro* (com a mensagem do servidor) ou *Enviado*. Itens pendentes ou com erro podem ser **editados** ou **apagados** (com confirmação). Os enviados ficam visíveis por 7 dias, só com o texto, sem as fotos. Botão "Enviar agora".
3. Indicador sempre visível: online/offline e quantos itens aguardam envio.

Defina os campos de texto numa lista única (chave, rótulo, obrigatório, tipo de teclado), usada para montar o formulário, validar e montar o envio. Assim, acrescentar um campo no futuro é uma linha no app e uma linha em `CAMPOS_TEXTO` do Apps Script (ver "Acrescentar um campo" em `apps_script/LEIA-ME.md`).

Interface grande e simples para uso na rua, com uma mão, sob sol. Textos em pt-BR simples.

## Fila e envio

- IndexedDB guarda cada item: `id` (`crypto.randomUUID()`), `registrado_em` (ISO com fuso do aparelho), campos, fotos como `Blob`, `situacao`, `tentativas`, `ultimo_erro`.
- Pedir `navigator.storage.persist()` na primeira abertura.
- Fotos: reduzir **antes** de guardar (lado maior 1600 px, JPEG 0,8), respeitando a orientação EXIF (`createImageBitmap(arquivo, {imageOrientation: "from-image"})`, com alternativa via `<img>`).
- Envio **um item por vez, em ordem de registro**. Se um item falhar por rede, ou o servidor responder `ok: false` com `temporario: true` (falha passageira do Google), parar e tentar de novo depois sem pular para o próximo, para manter a ordem. O item continua *Pendente*, mostrando a mensagem da última tentativa. Se o servidor responder `ok: false` com `temporario: false` (erro nos dados), marcar *Erro* e **parar a fila também**: o técnico corrige ou apaga, e a fila segue. Explique isso na tela.
- `ok: true` (inclusive `duplicado: true`): marcar *Enviado* e apagar os Blobs.
- POST com `Content-Type: text/plain;charset=utf-8` e corpo JSON (ver especificação). Tratar o redirecionamento do Apps Script (o `fetch` segue sozinho; não usar `mode: "no-cors"`, pois precisamos ler a resposta).
- Disparar o envio: ao abrir o app, no evento `online`, a cada 60 s com o app aberto e via **Background Sync** (`registration.sync.register`) no service worker, que funciona no Chrome do Android mesmo com o app fechado. Evitar dois envios simultâneos (trava simples entre a página e o service worker, por exemplo uma marca com prazo no IndexedDB).
- Pendência com mais de 2 dias: aviso em destaque, "Há lançamentos sem enviar há mais de 2 dias. Abra o app com internet."

## Service worker

Cachear todos os arquivos do app (cache com versão; atualizar quando a versão mudar e avisar "Nova versão disponível, toque para atualizar"). Nunca cachear as chamadas ao Apps Script.

## Testes

Separe a lógica pura (validação do formulário, escolha do próximo item da fila, transições de situação, cálculo do tamanho reduzido) em módulos sem dependência do navegador e teste com `node --test` em `app_campo/tests/`. Rode e mostre o resultado. Os arquivos de teste **não** devem ir para o GitHub Pages: diga no LEIA-ME o que copiar.

Depois, sirva a pasta localmente (`python3 -m http.server`) e confira no navegador o fluxo offline: salvar sem rede, voltar a rede e ver o envio. Use uma URL de Apps Script falsa ou de teste e relate o que conseguiu ou não conseguiu verificar.
