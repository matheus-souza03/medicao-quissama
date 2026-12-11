// Fila em memória com a mesma interface de fila.js (que usa IndexedDB, ausente no Node).
export function criarFilaFalsa(itensIniciais = []) {
  const itens = new Map();
  const controle = new Map();
  let proximaOrdem = 1;
  const copia = (item) => (item ? Object.assign({}, item, { campos: Object.assign({}, item.campos) }) : item);

  itensIniciais.forEach((item) => {
    const ordem = item.ordem || proximaOrdem;
    proximaOrdem = Math.max(proximaOrdem, ordem + 1);
    itens.set(item.id, copia(Object.assign({ ordem: ordem }, item)));
  });

  return {
    itens: itens,
    controle: controle,
    listar: async () => [...itens.values()].map(copia),
    obter: async (id) => copia(itens.get(id)),
    adicionar: async (item) => {
      const novo = Object.assign({}, item, { ordem: proximaOrdem++ });
      itens.set(novo.id, novo);
      return copia(novo);
    },
    atualizarSe: async (id, condicao, mudancas) => {
      const item = itens.get(id);
      if (!item || !condicao(copia(item))) return { ok: false, item: copia(item) || null };
      const novo = Object.assign({}, item, typeof mudancas === "function" ? mudancas(copia(item)) : mudancas);
      itens.set(id, novo);
      return { ok: true, item: copia(novo) };
    },
    apagarSe: async (id, condicao) => {
      const item = itens.get(id);
      if (!item || !condicao(copia(item))) return false;
      itens.delete(id);
      return true;
    },
    apagarVarios: async (ids) => ids.forEach((id) => itens.delete(id)),
    pegarTrava: async (dono, agoraMs, prazoMs) => {
      const trava = controle.get("trava");
      if (trava && trava.dono !== dono && trava.ate > agoraMs) return false;
      controle.set("trava", { dono: dono, ate: agoraMs + prazoMs });
      return true;
    },
    soltarTrava: async (dono) => {
      const trava = controle.get("trava");
      if (trava && trava.dono === dono) controle.delete("trava");
    },
    lerControle: async (chave) => controle.get(chave),
    gravarControle: async (chave, valor) => {
      if (valor === null || valor === undefined) controle.delete(chave);
      else controle.set(chave, valor);
    },
  };
}
