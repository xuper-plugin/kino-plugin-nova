// Cliente del backend NOVA (syntorq.com), reversado de com.nova.streaming.
// Adjunta la atestación en cada petición. Usa kino.fetch (inyectado vía getKino).

import { makeAttest, NOVA_BUILD } from "./attest.js";

export const NOVA_BASE = "https://syntorq.com/api/";
const OKHTTP_UA = "okhttp/4.12.0";

function getKino() {
  return globalThis.kino;
}

// account_key estable del aparato (como el "device-<uuid>" del app), para recomendaciones.
export function accountKey() {
  const kino = getKino();
  const st = kino.storage;
  let k = st && st.get("nova:account_key");
  if (!k) {
    const u = kino.crypto && kino.crypto.uuid ? kino.crypto.uuid() : String(Date.now()) + Math.random().toString(36).slice(2);
    k = "device-" + u;
    try { st && st.set("nova:account_key", k); } catch { /* sin storage: no persiste */ }
  }
  return k;
}

function qs(params) {
  const parts = [];
  for (const k in params) {
    const v = params[k];
    if (v === undefined || v === null) continue;
    parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  }
  return parts.length ? "?" + parts.join("&") : "";
}

// GET autenticado. Devuelve el JSON ya parseado; lanza kino.error en fallo.
async function get(path, params) {
  const kino = getKino();
  const url = NOVA_BASE + path.replace(/^\//, "") + qs(params || {});
  const r = await kino.fetch(url, {
    headers: {
      "X-Nova-Client-Build": NOVA_BUILD,
      "X-Nova-Attest": makeAttest(kino, { build: NOVA_BUILD }),
      "User-Agent": OKHTTP_UA,
    },
  });
  if (r.status === 404) throw kino.error("not_found");
  if (r.status === 429) throw kino.error("rate_limited");
  if (r.status === 451) throw kino.error("geo_blocked");
  if (!r.ok) throw kino.error("unavailable", "NOVA respondió " + r.status);
  return r.json();
}

// POST autenticado (solo para registrar el dispositivo).
async function post(path, bodyObj) {
  const kino = getKino();
  const url = NOVA_BASE + path.replace(/^\//, "");
  const r = await kino.fetch(url, {
    method: "POST",
    headers: {
      "X-Nova-Client-Build": NOVA_BUILD,
      "X-Nova-Attest": makeAttest(kino, { build: NOVA_BUILD }),
      "User-Agent": OKHTTP_UA,
    },
    body: { json: bodyObj },
  });
  if (!r.ok) throw kino.error("unavailable", "NOVA respondió " + r.status);
  return r.json();
}

export const nova = {
  get, // expuesto para endpoints puntuales

  // Registra el aparato (como hace el app al arrancar), para que recommendations personalice.
  registerDevice: () => post("telemetry/device", {
    device_id: accountKey().replace(/^device-/, ""),
    device_model: "Kino", platform: "android",
    android_version: "13", app_version: "1.3.0", webview_version: "",
  }),

  // --- catálogo / home ---
  trendingMovies: (limit = 20, window = "week") => get("movies/trending", { limit, window }),
  movies: (skip = 0, limit = 60, sort) => get("movies/", { skip, limit, sort }),
  popularSeries: (limit = 60) => get("series/popular", { limit }),
  recentSeries: (limit = 60) => get("series/recent", { limit }),
  recentlyUpdatedSeries: (limit = 60) => get("series/recently-updated", { limit }),
  trendingSeries: (limit = 20, window = "week") => get("series/trending", { limit, window }),
  animes: (limit = 60, skip = 0, sort = "recent") => get("anime/", { limit, skip, sort }),
  animeTrending: (limit = 20) => get("anime/trending", { limit }),

  // --- recomendaciones (los rails dinámicos del home del app) ---
  recommendations: (type) => get("recommendations/principal",
    { account_key: accountKey(), kids: false, limit: 40, type }),
  recommendationSeed: () => get("recommendations/seed", { kids: false }),
  tvCollections: () => get("collections/tv"),

  // --- búsqueda ---
  searchMovies: (q, limit = 50, skip = 0) => get("movies/search", { q, limit, skip }),
  searchSeries: (q, limit = 50, skip = 0) => get("series/search", { q, limit, skip }),
  searchAnime: (q, limit = 50, skip = 0) => get("anime/search", { q, limit, skip }),
  suggest: (q, types = "movies,series,channels", limit = 8) => get("suggest", { q, types, limit }),

  // --- detalle ---
  movie: (id) => get("movies/" + id),
  seriesDetail: (id) => get("series/" + id),
  anime: (id) => get("anime/" + id),

  // --- fuentes (embeds) — se mandan al resolver salvo las directas ---
  vodMovieSources: (tmdbId, title, year, imdbId, language = "latam") =>
    get("vod/sources/movie/" + tmdbId, { title, year, imdb_id: imdbId, language }),
  vodEpisodeSources: (tmdbId, season, episode, title, year, imdbId, isAnime = false, language = "latam") =>
    get("vod/sources/tv/" + tmdbId + "/" + season + "/" + episode,
      { title, year, imdb_id: imdbId, is_anime: !!isAnime, language }),
  // Resolver propio de NOVA (server-side): abre embeds que el kino-resolver no conoce
  // (vidlink, moviesapi, vidzee, castletv, unlimplay...). Devuelve {success, sources:[{url,...}]}.
  unifiedResolve: (embedUrl) => get("extract/episode-sources", { url: embedUrl }),

  movieSources: (tmdbId, imdbId) => get("sources/movie/" + tmdbId, { imdb_id: imdbId }),
  tvSources: (tmdbId, season, episode, imdbId) =>
    get("sources/tv/" + tmdbId + "/" + season + "/" + episode, { imdb_id: imdbId }),

  // --- canales en vivo ---
  featuredChannels: (limit = 100, region, skip = 0) => get("channels/featured", { limit, region, skip }),
  channels: (opts = {}) => get("channels/", {
    country: opts.country, category: opts.category, search: opts.search,
    working_only: opts.workingOnly !== false, limit: opts.limit || 300, skip: opts.skip || 0,
  }),
  searchChannels: (query) => get("channels/search/" + encodeURIComponent(query)),
  channelStream: (id, verify = true) => get("channels/stream/" + id, { verify: !!verify }),
};
