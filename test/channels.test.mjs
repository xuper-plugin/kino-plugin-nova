// Los canales premium de NOVA (is_premium) no se muestran: la sesión del plugin es anónima y el
// servidor responde 402 ("exclusivo para miembros Premium") al resolverlos.
import assert from "node:assert";

const CHANS = [
  { id: 1, name: "ABC TV", category: "noticias", logo_url: "http://l/1.png" },
  { id: 2, name: "DAZN LaLiga", category: "deportes", is_premium: true },
  { id: 3, name: "Azteca 7", category: "general", is_premium: false },
];

let featured = CHANS;
let searched = CHANS;
globalThis.kino = {
  error: (code, msg) => Object.assign(new Error(msg || code), { code }),
  crypto: { hmac: () => "sig", uuid: () => "u" }, // makeAttest lo usa; el valor no importa aquí
  storage: { get: () => null, set: () => {} },
  fetch: async (url) => {
    const body = url.includes("channels/search/") ? searched : featured;
    return { ok: true, status: 200, json: async () => body };
  },
};

const { liveChannels, liveCategories, liveSearch } = await import("../src/channels.js");

// liveChannels no incluye el canal premium
const dep = await liveChannels({ categoryId: "deportes" });
assert.deepStrictEqual(dep.items.map((i) => i.title), [], "deportes solo tenía un premium: queda vacío");
const noti = await liveChannels({ categoryId: "noticias" });
assert.deepStrictEqual(noti.items.map((i) => i.id), ["1"]);
const gen = await liveChannels({ categoryId: "general" });
assert.deepStrictEqual(gen.items.map((i) => i.id), ["3"], "is_premium:false sí se muestra");

// liveCategories no crea la categoría que solo tenía premium
const cats = (await liveCategories()).map((c) => c.id);
assert.ok(!cats.includes("deportes"), "deportes solo tenía un premium: no aparece la categoría");
assert.ok(cats.includes("noticias") && cats.includes("general"));

// liveSearch filtra los premium
searched = CHANS;
const hits = await liveSearch({ query: "a" });
assert.deepStrictEqual(hits.map((i) => i.id), ["1", "3"], "el premium no sale en la búsqueda");

console.log("channels premium filter: ok");
