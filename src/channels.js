// Canales en vivo (pestaña En vivo de Kino). NOVA: channels/featured -> ChannelResponse[].
// Cada canal se reproduce por su ref (resolve -> channels/stream/{id}).

import { nova } from "./nova/api.js";
import { ref } from "./model.js";

function arr(x) { return Array.isArray(x) ? x : []; }

const CAT_LABEL = {
  deportes: "Deportes", noticias: "Noticias", peliculas: "Películas",
  entretenimiento: "Entretenimiento", infantil: "Infantil", musica: "Música",
  documentales: "Documentales", general: "General",
};

async function allChannels() {
  // featured trae un buen lote; si falla, el listado general.
  let list = await nova.featuredChannels(500).catch(() => null);
  if (!arr(list).length) list = await nova.channels({ limit: 500 }).catch(() => []);
  // Los canales premium (is_premium) solo abren con una cuenta de pago de NOVA; la sesión del plugin es
  // anónima, así que el servidor responde 402 al resolverlos ("exclusivo para miembros Premium"). No los mostramos.
  return arr(list).filter((c) => c && c.id && c.name && !c.is_premium);
}

export async function liveCategories() {
  const chans = await allChannels();
  const seen = new Map();
  for (const c of chans) {
    const id = (c.category || "general").toLowerCase();
    if (!seen.has(id)) seen.set(id, CAT_LABEL[id] || (id.charAt(0).toUpperCase() + id.slice(1)));
  }
  const cats = [...seen.entries()].map(([id, title]) => ({ id, title }));
  cats.sort((a, b) => a.title.localeCompare(b.title));
  return cats;
}

export async function liveChannels({ categoryId } = {}) {
  const chans = await allChannels();
  const items = chans
    .filter((c) => (c.category || "general").toLowerCase() === categoryId)
    .map((c) => ({
      id: String(c.id),
      title: c.name,
      categoryId,
      ref: ref.channel(c.id),
      logo: c.logo_url || undefined,
      number: c.channel_number || undefined,
    }));
  return { items };
}

export async function liveSearch({ query } = {}) {
  if (!query || !query.trim()) return [];
  const list = await nova.searchChannels(query).catch(() => []);
  return arr(list)
    .filter((c) => c && c.id && c.name && !c.is_premium) // premium = 402 al resolver, no se muestra
    .map((c) => ({
      id: String(c.id), title: c.name, ref: ref.channel(c.id), logo: c.logo_url || undefined,
    }));
}
