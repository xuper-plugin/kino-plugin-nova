// Prueba offline de resolve.js con la forma real de fuentes de NOVA (Dune).
// Mockea globalThis.kino (plugins.call al resolver, error, fetch no hace falta aquí).
import assert from "node:assert";

globalThis.kino = {
  error: (code, msg) => Object.assign(new Error(msg || code), { code }),
  plugins: {
    // simula el kino-resolver: resuelve voe.sx, lo demás vacío
    async call(alias, method, { url }) {
      assert.strictEqual(alias, "resolver");
      assert.strictEqual(method, "resolve");
      if (url.includes("voe.sx")) {
        return { streams: [{ url: "https://cdn.voe/master.m3u8", kind: "hls", quality: "720p",
          headers: [{ name: "Referer", value: url }], referer: url }] };
      }
      return { streams: [] };
    },
  },
};

const { resolve, _test } = await import("../src/resolve.js");

// filtro torrent
assert.ok(_test.isTorrent({ embed_url: "magnet:?xt=urn:btih:x" }));
assert.ok(_test.isTorrent({ provider: "comet", embed_url: "https://x" }));
assert.ok(!_test.isTorrent({ host: "VOE", embed_url: "https://voe.sx/e/1" }));

// directo: requires_extraction=false + origin_url
const d = _test.directOf({ origin_url: "https://vod.tux.mx/a.m3u8", requires_extraction: false });
assert.strictEqual(d.url, "https://vod.tux.mx/a.m3u8");
assert.strictEqual(d.mime, "application/vnd.apple.mpegurl");
assert.ok(_test.directOf({ embed_url: "https://voe.sx/e/1", requires_extraction: true }) === null);

// lazy ref ida y vuelta
const lr = _test.lazyRef("https://voe.sx/e/abc");
assert.strictEqual(_test.parseLazy(lr), "https://voe.sx/e/abc");
assert.strictEqual(_test.parseLazy("m:1:2026"), null);

// embedsOf: descarta torrent y ordena por prioridad
const resp = { sources: [
  { embed_url: "https://voe.sx/e/1", host: "VOE", priority: 26, requires_extraction: true },
  { embed_url: "magnet:?x", host: "T", priority: 1 },
  { origin_url: "https://cdn/a.m3u8", host: "Dir", priority: 2, requires_extraction: false },
]};
const embeds = _test.embedsOf(resp);
assert.strictEqual(embeds.length, 2);          // magnet fuera
assert.strictEqual(embeds[0].host, "Dir");     // prioridad 2 antes que 26

// resolve de película: mock de las fuentes NOVA via api -> necesitamos interceptar nova.
// En su lugar probamos streamFromEmbeds indirectamente por la rama lazy (voe resuelve).
const s = await resolve(lr);
assert.strictEqual(s.url, "https://cdn.voe/master.m3u8");
assert.strictEqual(s.headers.Referer, "https://voe.sx/e/abc");

console.log("resolve.test OK");
