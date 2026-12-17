// Prueba offline del catálogo: mockea kino.fetch con JSON tipo NOVA y verifica
// que home()/search() produzcan items con ref válido. Sin red.
import assert from "node:assert";

const MOVIE = {
  id: 36362, title: "Dune: Parte tres", year: 2026, rating: 7.1,
  poster_url: "https://image.tmdb.org/t/p/w500/x.jpg", tmdb_id: 1170608,
  genres: ["Ciencia ficción"], quality: "HD",
};
const SERIES = { id: 500, name: "Breaking Bad", year: 2008, tmdb_id: 1396, poster_url: "https://image.tmdb.org/t/p/w500/y.jpg" };

function jsonOf(url) {
  if (url.includes("movies/search") || url.includes("movies/trending") || url.includes("movies/")) return [MOVIE];
  if (url.includes("series/")) return [SERIES];
  if (url.includes("anime/")) return [];
  return [];
}

globalThis.kino = {
  error: (c, m) => Object.assign(new Error(m || c), { code: c }),
  crypto: { hmac: () => "AAAA" },
  async fetch(url) {
    const data = jsonOf(url);
    return { ok: true, status: 200, json: () => data, text: JSON.stringify(data) };
  },
};

const { home, search } = await import("../src/catalog.js");

const rows = await home();
assert.ok(rows.length >= 2, "al menos 2 filas");
const trending = rows.find((r) => r.id === "trending-movies");
assert.ok(trending && trending.items.length, "fila de tendencias con items");
assert.strictEqual(trending.items[0].ref, "m:1170608:2026:" + encodeURIComponent("Dune: Parte tres"));
assert.strictEqual(trending.items[0].title, "Dune: Parte tres");
assert.strictEqual(trending.items[0].kind, "movie");

const res = await search("dune");
assert.ok(res.items.length, "búsqueda devuelve items");
assert.ok(res.items.some((i) => i.ref.startsWith("m:")), "incluye una película");

console.log("catalog.test OK");
