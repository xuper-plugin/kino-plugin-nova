// src/nova/attest.js
var SECRET = "ae2358c2ed243c6468030e4ff4e5ff7134bd3e78fd2a96a1a701504c73a19402";
var SIG_HASH = "1e3383d1088402da36d0580aa82e8ce4d622357ddc0d06204d416fdc54b8f97d";
var PKG = "com.nova.streaming";
var NOVA_BUILD = "22";
function b64url(b64) {
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function makeAttest(kino, { build = NOVA_BUILD, ts, flags = 0 } = {}) {
  const t = ts == null ? Math.floor(Date.now() / 1e3) : ts;
  const msg = PKG + "|" + build + "|" + t + "|" + SIG_HASH + "|" + flags;
  const b64 = kino.crypto.hmac("sha256", SECRET, msg, { outputEncoding: "base64" });
  return build + "." + t + "." + flags + "." + b64url(b64);
}

// src/nova/api.js
var NOVA_BASE = "https://syntorq.com/api/";
var NOVA_BACKUP = "https://respaldo.nova-tv-oficial.com/api/";
var OKHTTP_UA = "okhttp/4.12.0";
function getKino() {
  return globalThis.kino;
}
function accountKey() {
  const kino = getKino();
  const st = kino.storage;
  let k = st && st.get("nova:account_key");
  if (!k) {
    const u = kino.crypto && kino.crypto.uuid ? kino.crypto.uuid() : String(Date.now()) + Math.random().toString(36).slice(2);
    k = "device-" + u;
    try {
      st && st.set("nova:account_key", k);
    } catch {
    }
  }
  return k;
}
function qs(params) {
  const parts = [];
  for (const k in params) {
    const v = params[k];
    if (v === void 0 || v === null) continue;
    parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  }
  return parts.length ? "?" + parts.join("&") : "";
}
async function get(path, params) {
  const kino = getKino();
  const url = NOVA_BASE + path.replace(/^\//, "") + qs(params || {});
  const r = await kino.fetch(url, {
    headers: {
      "X-Nova-Client-Build": NOVA_BUILD,
      "X-Nova-Attest": makeAttest(kino, { build: NOVA_BUILD }),
      "User-Agent": OKHTTP_UA
    }
  });
  if (r.status === 404) throw kino.error("not_found");
  if (r.status === 429) throw kino.error("rate_limited");
  if (r.status === 451) throw kino.error("geo_blocked");
  if (!r.ok) throw kino.error("unavailable", "NOVA respondi\xF3 " + r.status);
  return r.json();
}
async function post(path, bodyObj, opts) {
  const kino = getKino();
  const ua = opts && opts.ua || OKHTTP_UA;
  const bases = opts && opts.failover ? [NOVA_BASE, NOVA_BACKUP] : [NOVA_BASE];
  let lastErr;
  for (const base of bases) {
    let r;
    try {
      r = await kino.fetch(base + path.replace(/^\//, ""), {
        method: "POST",
        headers: {
          "X-Nova-Client-Build": NOVA_BUILD,
          "X-Nova-Attest": makeAttest(kino, { build: NOVA_BUILD }),
          "User-Agent": ua,
          "Content-Type": "application/json"
        },
        body: { json: bodyObj }
      });
    } catch (e) {
      lastErr = e;
      continue;
    }
    if (r.ok) return r.json();
    lastErr = kino.error("unavailable", "NOVA respondi\xF3 " + r.status);
  }
  throw lastErr;
}
var nova = {
  get,
  // expuesto para endpoints puntuales
  // Registra el aparato (como hace el app al arrancar), para que recommendations personalice.
  registerDevice: () => post("telemetry/device", {
    device_id: accountKey().replace(/^device-/, ""),
    device_model: "Kino",
    platform: "android",
    android_version: "13",
    app_version: "1.3.0",
    webview_version: ""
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
  recommendations: (type) => get(
    "recommendations/principal",
    { account_key: accountKey(), kids: false, limit: 40, type }
  ),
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
  vodMovieSources: (tmdbId, title, year, imdbId, language = "latam") => get("vod/sources/movie/" + tmdbId, { title, year, imdb_id: imdbId, language }),
  vodEpisodeSources: (tmdbId, season, episode, title, year, imdbId, isAnime = false, language = "latam") => get(
    "vod/sources/tv/" + tmdbId + "/" + season + "/" + episode,
    { title, year, imdb_id: imdbId, is_anime: !!isAnime, language }
  ),
  // Resolver propio de NOVA (reversado del tráfico real): POST extract/v2 {url} con UA
  // NovaStreaming/2.0 y failover al host de respaldo. Devuelve {success, streams:[{url,
  // format, headers:{Referer,User-Agent}, subtitles}]}. Los headers son OBLIGATORIOS para
  // reproducir (p.ej. NetMirror -> bcdnxw.hakunaymatata.com exige Referer videodownloader.site).
  extractV2: (embedUrl) => post("extract/v2", { url: embedUrl }, { ua: "NovaStreaming/2.0", failover: true }),
  movieSources: (tmdbId, imdbId) => get("sources/movie/" + tmdbId, { imdb_id: imdbId }),
  tvSources: (tmdbId, season, episode, imdbId) => get("sources/tv/" + tmdbId + "/" + season + "/" + episode, { imdb_id: imdbId }),
  // --- canales en vivo ---
  featuredChannels: (limit = 100, region, skip = 0) => get("channels/featured", { limit, region, skip }),
  channels: (opts = {}) => get("channels/", {
    country: opts.country,
    category: opts.category,
    search: opts.search,
    working_only: opts.workingOnly !== false,
    limit: opts.limit || 300,
    skip: opts.skip || 0
  }),
  searchChannels: (query) => get("channels/search/" + encodeURIComponent(query)),
  channelStream: (id, verify = true) => get("channels/stream/" + id, { verify: !!verify })
};

// src/model.js
var IMG = "https://image.tmdb.org/t/p/";
var enc = (s) => encodeURIComponent(s || "");
var dec = (s) => {
  try {
    return decodeURIComponent(s || "");
  } catch {
    return s || "";
  }
};
var ref = {
  movie: (tmdbId, year, title) => "m:" + tmdbId + ":" + (year || "") + ":" + enc(title),
  series: (tmdbId, novaId) => "s:" + tmdbId + ":" + novaId,
  episode: (tmdbId, season, episode, year, title) => "e:" + tmdbId + ":" + season + ":" + episode + ":" + (year || "") + ":" + enc(title),
  animeShow: (novaId) => "n:" + novaId,
  animeEp: (tmdbId, season, episode, title) => "a:" + tmdbId + ":" + season + ":" + episode + ":" + enc(title),
  channel: (id) => "c:" + id,
  parse(r) {
    const p = String(r || "").split(":");
    const kind = p[0];
    if (kind === "m") return { kind: "movie", tmdbId: +p[1], year: p[2] ? +p[2] : void 0, title: dec(p.slice(3).join(":")) };
    if (kind === "s") return { kind: "series", tmdbId: +p[1], novaId: +p[2] };
    if (kind === "e") return { kind: "episode", tmdbId: +p[1], season: +p[2], episode: +p[3], year: p[4] ? +p[4] : void 0, title: dec(p.slice(5).join(":")) };
    if (kind === "a") return { kind: "animeEp", tmdbId: +p[1], season: +p[2], episode: +p[3], title: dec(p.slice(4).join(":")) };
    if (kind === "n") return { kind: "animeShow", novaId: +p[1] };
    if (kind === "c") return { kind: "channel", id: p.slice(1).join(":") };
    return { kind: null };
  }
};
function img(url, size) {
  if (!url) return void 0;
  if (/^https?:\/\//.test(url)) return url;
  return IMG + size + url;
}
function movieItem(m) {
  return {
    id: String(m.id),
    ref: ref.movie(m.tmdb_id, m.year, m.title),
    title: m.title,
    kind: "movie",
    year: m.year || void 0,
    overview: m.overview || void 0,
    poster: img(m.poster_url, "w500"),
    backdrop: img(m.backdrop_url, "w1280"),
    rating: typeof m.rating === "number" ? m.rating : void 0,
    quality: m.quality || void 0,
    ids: m.tmdb_id ? { tmdb: m.tmdb_id } : void 0,
    genreSlugs: Array.isArray(m.genres) ? m.genres : void 0
  };
}
function seriesItem(s) {
  return {
    id: String(s.id),
    ref: ref.series(s.tmdb_id, s.id),
    title: s.title || s.name,
    kind: "series",
    year: s.year || void 0,
    overview: s.overview || void 0,
    poster: img(s.poster_url, "w500"),
    backdrop: img(s.backdrop_url, "w1280"),
    rating: typeof s.rating === "number" ? s.rating : void 0,
    quality: s.quality || void 0,
    ids: s.tmdb_id ? { tmdb: s.tmdb_id } : void 0,
    genreSlugs: Array.isArray(s.genres) ? s.genres : void 0
  };
}
function animeItem(a) {
  return {
    id: String(a.id),
    ref: ref.animeShow(a.id),
    title: a.title || a.name,
    kind: "series",
    year: a.year || void 0,
    overview: a.overview || void 0,
    poster: img(a.poster_url, "w500"),
    backdrop: img(a.backdrop_url, "w1280"),
    rating: typeof a.rating === "number" ? a.rating : void 0
  };
}
function recItem(r) {
  const isMovie = String(r.type || "").toLowerCase() === "movie";
  return {
    id: String(r.id),
    ref: isMovie ? ref.movie(r.tmdbId, r.year, r.title) : ref.series(r.tmdbId, r.id),
    title: r.title,
    kind: isMovie ? "movie" : "series",
    year: r.year || void 0,
    overview: r.overview || void 0,
    poster: img(r.posterUrl, "w500"),
    backdrop: img(r.backdropUrl, "w1280"),
    rating: typeof r.rating === "number" ? r.rating : void 0,
    ids: r.tmdbId ? { tmdb: r.tmdbId } : void 0,
    genreSlugs: Array.isArray(r.genres) ? r.genres : void 0
  };
}

// src/catalog.js
function arr(x) {
  return Array.isArray(x) ? x : [];
}
var cap = (s) => s ? String(s).charAt(0).toUpperCase() + String(s).slice(1).replace(/[_-]+/g, " ") : "";
var GENRE_ORDER = [
  "Acci\xF3n",
  "Comedia",
  "Terror",
  "Ciencia ficci\xF3n",
  "Drama",
  "Animaci\xF3n",
  "Aventura",
  "Suspense",
  "Romance",
  "Fantas\xEDa",
  "Crimen",
  "Documental"
];
function genreRows(items) {
  const by = {};
  for (const it of items) for (const g of it.genreSlugs || []) (by[g] = by[g] || []).push(it);
  const rows = [];
  for (const g of GENRE_ORDER) {
    const list = by[g];
    if (list && list.length >= 6) rows.push({ id: "g:" + g, title: g + " para ti", kind: "movie", items: list.slice(0, 30) });
  }
  return rows;
}
var RAIL_TITLES = {
  trending: "Tendencia",
  popular: "Popular",
  recent: "Novedades",
  new: "Novedades",
  top: "Lo m\xE1s visto",
  because: "Porque viste algo as\xED",
  recommended: "Recomendado para ti"
};
function railTitle(rail2) {
  if (rail2.genre) return cap(rail2.genre) + " para ti";
  const key = String(rail2.key || "").toLowerCase();
  if (key.includes("for_you") || key.includes("foryou") || key.includes("para")) return "Para ti";
  for (const k in RAIL_TITLES) if (key.includes(k)) return RAIL_TITLES[k];
  return key ? cap(key) : "Para ti";
}
function railKind(rail2) {
  const t = String(rail2.kind || rail2.contentType || "").toLowerCase();
  if (t.includes("movie")) return "movie";
  if (t.includes("tv") || t.includes("serie")) return "tv";
  return "mixed";
}
async function home() {
  nova.registerDevice().catch(() => {
  });
  const [recs, tMovies, movies, tSeries, popSeries, recSeries, updSeries, anime, recAnime, cols] = await Promise.all([
    nova.recommendations(),
    nova.trendingMovies(20),
    nova.movies(0, 150),
    nova.trendingSeries(20),
    nova.popularSeries(40),
    nova.recentSeries(40),
    nova.recentlyUpdatedSeries(40),
    nova.animeTrending(30),
    nova.animes(40, 0, "recent"),
    nova.tvCollections()
  ].map((p) => p.catch(() => null)));
  const mv = arr(movies).map(movieItem);
  const rows = [];
  rows.push({ id: "trending-movies", title: "Pel\xEDculas en tendencia", kind: "movie", items: arr(tMovies).map(movieItem) });
  for (const rail2 of arr(recs && recs.rails)) {
    const items = arr(rail2.items).map(recItem).filter((it) => it.title && (it.poster || it.backdrop));
    if (items.length >= 4) rows.push({ id: "rail:" + (rail2.key || rail2.genre || rows.length), title: railTitle(rail2), kind: railKind(rail2), items: items.slice(0, 30) });
  }
  rows.push(...genreRows(mv));
  rows.push(
    { id: "movies", title: "Pel\xEDculas nuevas", kind: "movie", items: mv, ref: "row:movies" },
    { id: "trending-series", title: "Series en tendencia", kind: "tv", items: arr(tSeries).map(seriesItem) },
    { id: "popular-series", title: "Series populares", kind: "tv", items: arr(popSeries).map(seriesItem), ref: "row:series-popular" },
    { id: "recent-series", title: "Series recientes", kind: "tv", items: arr(recSeries).map(seriesItem), ref: "row:series-recent" },
    { id: "updated-series", title: "Series actualizadas", kind: "tv", items: arr(updSeries).map(seriesItem) },
    { id: "anime", title: "Anime en tendencia", kind: "tv", items: arr(anime).map(animeItem) },
    { id: "anime-recent", title: "Anime reciente", kind: "tv", items: arr(recAnime).map(animeItem) }
  );
  for (const col of arr(cols && cols.collections)) {
    const items = arr(col.items).map((x) => x && x.type === "movie" ? movieItem(x) : seriesItem(x)).filter((it) => it.title);
    if (items.length >= 4) rows.push({ id: "col:" + (col.id || col.title), title: col.title || "Colecci\xF3n", kind: "mixed", items: items.slice(0, 30) });
  }
  const seen = /* @__PURE__ */ new Set();
  return rows.filter((r) => {
    if (!r.items.length) return false;
    const t = r.title.toLowerCase();
    if (seen.has(t)) return false;
    seen.add(t);
    return true;
  });
}
async function browse(r, cursor) {
  const skip = cursor ? Number(cursor) : 0;
  const page = 40;
  if (r === "row:movies") {
    const items = arr(await nova.movies(skip, page)).map(movieItem);
    return { items, next: items.length === page ? String(skip + page) : void 0 };
  }
  if (r === "row:series-recent") {
    const items = arr(await nova.recentSeries(60)).map(seriesItem);
    return { items };
  }
  if (r === "row:series-popular") {
    const items = arr(await nova.popularSeries(60)).map(seriesItem);
    return { items };
  }
  return { items: [] };
}
async function search(query) {
  const q = typeof query === "string" ? query : query && query.q || "";
  if (!q.trim()) return { items: [] };
  const type = typeof query === "object" && query ? query.type : void 0;
  const jobs = [];
  if (!type || type === "movie") jobs.push(nova.searchMovies(q, 40).then((x) => arr(x).map(movieItem)).catch(() => []));
  if (!type || type === "tv") jobs.push(nova.searchSeries(q, 40).then((x) => arr(x).map(seriesItem)).catch(() => []));
  if (!type) jobs.push(nova.searchAnime(q, 20).then((x) => arr(x).map(animeItem)).catch(() => []));
  const results = await Promise.all(jobs);
  const items = [];
  for (const r of results) for (const it of r) items.push(it);
  return { items: items.slice(0, 100) };
}

// src/episodes.js
function arr2(x) {
  return Array.isArray(x) ? x : [];
}
async function episodes(r) {
  const p = ref.parse(r);
  if (p.kind === "series") return seriesEpisodes(p.tmdbId, p.novaId);
  if (p.kind === "animeShow") return animeEpisodes(p.novaId);
  throw globalThis.kino.error("not_found");
}
async function seriesEpisodes(tmdbId, novaId) {
  const detail = await nova.seriesDetail(novaId);
  const year = detail && detail.year;
  const stitle = detail && (detail.title || detail.name);
  const out = [];
  for (const s of arr2(detail && detail.seasons)) {
    for (const e of arr2(s.episodes)) {
      out.push({
        id: s.number + "x" + e.number,
        ref: ref.episode(tmdbId, s.number, e.number, year, stitle),
        season: s.number,
        number: e.number,
        title: e.title || "Episodio " + e.number,
        overview: e.overview || void 0,
        still: e.still_url || void 0,
        airDate: e.air_date || void 0,
        runtimeMinutes: e.runtime || void 0
      });
    }
  }
  return { series: seriesItem(detail), episodes: out };
}
async function animeEpisodes(novaId) {
  const detail = await nova.anime(novaId);
  const tmdbId = detail && detail.tmdb_id;
  const atitle = detail && (detail.title || detail.name);
  const out = [];
  for (const s of arr2(detail && detail.seasons)) {
    for (const e of arr2(s.episodes)) {
      out.push({
        id: s.number + "x" + e.number,
        ref: ref.animeEp(tmdbId, s.number, e.number, atitle),
        season: s.number,
        number: e.number,
        title: e.title || "Episodio " + e.number,
        overview: e.overview || void 0,
        still: e.still_url || void 0
      });
    }
  }
  return { episodes: out };
}

// src/resolve.js
var PLAYER_UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Mobile Safari/537.36";
var TORRENT = /magnet:|torrent|torrentio|comet|mediafusion|debrid/i;
var RESOLVER_HOSTS = /voe|streamwish|streamtape|mp4upload|vidoza|uqload|vidmoly|streamvid|fastream|streamhide|supervideo|ok\.ru|okru|zures|goodstream|nupload|mixdrop|mxdrop|wolfstream|lulustream|gamovideo|doodstream|dood|filemoon|hexload|savefiles|rpmvid|sendvid|turboembed|vidguard|vidara|yandex|abyss|hubcloud/i;
function knownToResolver(embed) {
  return RESOLVER_HOSTS.test((embed.embed_url || embed.origin_url || "") + " " + (embed.host || "") + " " + (embed.provider || ""));
}
function getKino2() {
  return globalThis.kino;
}
function isTorrent(embed) {
  return TORRENT.test(JSON.stringify(embed || {}));
}
var CHANNEL_UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
function channelHeaders(url) {
  const m = /^(https?:)\/\/([^/]+)/i.exec(url || "");
  if (!m) return { "User-Agent": CHANNEL_UA };
  return { "User-Agent": CHANNEL_UA, Referer: m[1] + "//" + m[2] + "/", Origin: m[1] + "//" + m[2] };
}
function channelMime(url) {
  if (/\.mpd(\?|$)/i.test(url)) return "application/dash+xml";
  if (/\.m3u8(\?|$)/i.test(url)) return "application/vnd.apple.mpegurl";
  return void 0;
}
function channelStreamOf(url) {
  return { url, mime: channelMime(url), headers: channelHeaders(url) };
}
function channelCandidates(ch) {
  const out = [];
  const add = (u) => {
    if (u && !/notice\.mp4/.test(u)) out.push(u);
  };
  add(ch && ch.primary_url);
  for (const b of ch && ch.backup_urls || []) add(typeof b === "string" ? b : b && b.url);
  return out;
}
function directOf(embed) {
  if (embed.origin_url && !embed.requires_extraction) {
    const headers = embed.headers && typeof embed.headers === "object" ? { ...embed.headers } : {};
    if (!headers["User-Agent"]) headers["User-Agent"] = PLAYER_UA;
    const mime = /\.m3u8(\?|$)/i.test(embed.origin_url) ? "application/vnd.apple.mpegurl" : void 0;
    return { url: embed.origin_url, headers, mime };
  }
  return null;
}
async function viaResolver(embedUrl) {
  const kino = getKino2();
  let res;
  try {
    res = await kino.plugins.call("resolver", "resolve", { url: embedUrl, referer: embedUrl });
  } catch (e) {
    if (e && e.code === "provider_missing") throw e;
    return null;
  }
  if (!res || res.error || !Array.isArray(res.streams) || !res.streams.length) return null;
  const streams = res.streams.filter((s) => s && s.url && !isTorrent(s));
  const pick = streams.find((s) => s.kind === "hls" || /\.m3u8(\?|$)/i.test(s.url)) || streams[0];
  if (!pick) return null;
  let headers = {};
  if (Array.isArray(pick.headers)) for (const h of pick.headers) headers[h.name] = h.value;
  else if (pick.headers && typeof pick.headers === "object") headers = { ...pick.headers };
  if (pick.referer && !headers.Referer) headers.Referer = pick.referer;
  const mime = pick.kind === "hls" || /\.m3u8(\?|$)/i.test(pick.url) ? "application/vnd.apple.mpegurl" : void 0;
  return { url: pick.url, headers, mime, subtitles: res.subtitles };
}
async function viaNovaServer(embedUrl) {
  let resp;
  try {
    resp = await nova.extractV2(embedUrl);
  } catch {
    return null;
  }
  const list = resp && resp.success && resp.streams || [];
  const usable = list.filter((x) => x && x.url && !isTorrent({ url: x.url }));
  const s = usable.find((x) => x.format === "hls" || /\.m3u8(\?|$)/i.test(x.url)) || usable[0];
  if (!s) return null;
  const headers = s.headers && typeof s.headers === "object" ? { ...s.headers } : {};
  if (!headers["User-Agent"]) headers["User-Agent"] = PLAYER_UA;
  const mime = s.format === "hls" || /\.m3u8(\?|$)/i.test(s.url) ? "application/vnd.apple.mpegurl" : s.format === "dash" || /\.mpd(\?|$)/i.test(s.url) ? "application/dash+xml" : void 0;
  let subtitles;
  if (Array.isArray(s.subtitles)) {
    subtitles = s.subtitles.map((t) => ({ url: t.url || t.file, lang: t.lang, label: t.label })).filter((t) => t.url);
    if (!subtitles.length) subtitles = void 0;
  }
  return { url: s.url, headers, mime, subtitles };
}
async function resolveOne(embedUrl) {
  return await viaResolver(embedUrl) || await viaNovaServer(embedUrl);
}
function lazyRef(embedUrl) {
  return "l:" + encodeURIComponent(embedUrl);
}
function parseLazy(r) {
  if (!String(r).startsWith("l:")) return null;
  try {
    return decodeURIComponent(String(r).slice(2));
  } catch {
    return null;
  }
}
function embedsOf(resp) {
  const list = resp && resp.sources || [];
  const pri = (e) => e.priority == null ? 999 : e.priority;
  return list.filter((e) => e && (e.embed_url || e.origin_url) && !isTorrent(e)).sort((a, b) => {
    const da = a.origin_url && !a.requires_extraction ? 0 : 1;
    const db = b.origin_url && !b.requires_extraction ? 0 : 1;
    if (da !== db) return da - db;
    const ka = knownToResolver(a) ? 0 : 1;
    const kb = knownToResolver(b) ? 0 : 1;
    if (ka !== kb) return ka - kb;
    return pri(a) - pri(b);
  });
}
var MAX_TRIES = 6;
var TRY_BUDGET_MS = 12e3;
var EXPIRES_S = 3600;
async function streamFromEmbeds(embeds) {
  const kino = getKino2();
  const started = Date.now();
  const ok = [];
  const bad = [];
  let primary = null;
  let tries = 0;
  for (const e of embeds) {
    const embedUrl = e.embed_url || e.origin_url;
    const label = (e.host || e.provider || "Servidor") + (e.quality ? " \xB7 " + e.quality : "");
    if (!primary && tries < MAX_TRIES && Date.now() - started < TRY_BUDGET_MS) {
      const direct = directOf(e);
      if (!direct) tries++;
      const s = direct || await resolveOne(embedUrl);
      if (s) {
        primary = { ...s, label };
        continue;
      }
      bad.push({ label, ref: lazyRef(embedUrl) });
    } else {
      ok.push({ label, ref: lazyRef(embedUrl) });
    }
  }
  if (!primary) throw kino.error("unavailable", "Ning\xFAn servidor pudo abrirse");
  const out = {
    url: primary.url,
    headers: primary.headers,
    mime: primary.mime,
    label: primary.label,
    expiresInSeconds: EXPIRES_S
  };
  if (primary.subtitles) out.subtitles = primary.subtitles;
  const alternatives = [...ok, ...bad].slice(0, 8);
  if (alternatives.length) out.alternatives = alternatives;
  return out;
}
async function resolve(r) {
  const kino = getKino2();
  const lazy = parseLazy(r);
  if (lazy) {
    const s = await resolveOne(lazy);
    if (!s) throw kino.error("unavailable", "El servidor no respondi\xF3");
    return { url: s.url, headers: s.headers, mime: s.mime, subtitles: s.subtitles, expiresInSeconds: EXPIRES_S };
  }
  const p = ref.parse(r);
  if (p.kind === "channel") {
    const ch = await nova.channelStream(p.id, false);
    const urls = channelCandidates(ch);
    if (!urls.length) throw kino.error("unavailable", "Canal no disponible");
    const out = channelStreamOf(urls[0]);
    if (urls.length > 1) out.alternatives = urls.slice(1).map((u) => {
      const s = channelStreamOf(u);
      return { url: s.url, mime: s.mime, headers: s.headers };
    });
    return out;
  }
  let resp;
  if (p.kind === "movie") resp = await nova.vodMovieSources(p.tmdbId, p.title, p.year);
  else if (p.kind === "episode") resp = await nova.vodEpisodeSources(p.tmdbId, p.season, p.episode, p.title, p.year);
  else if (p.kind === "animeEp") resp = await nova.vodEpisodeSources(p.tmdbId, p.season, p.episode, p.title, void 0, void 0, true);
  else throw kino.error("not_found");
  const embeds = embedsOf(resp);
  if (!embeds.length) throw kino.error("not_found", "Sin fuentes");
  return streamFromEmbeds(embeds);
}

// src/channels.js
function arr3(x) {
  return Array.isArray(x) ? x : [];
}
var CAT_LABEL = {
  deportes: "Deportes",
  noticias: "Noticias",
  peliculas: "Pel\xEDculas",
  entretenimiento: "Entretenimiento",
  infantil: "Infantil",
  musica: "M\xFAsica",
  documentales: "Documentales",
  general: "General"
};
async function allChannels() {
  let list = await nova.featuredChannels(500).catch(() => null);
  if (!arr3(list).length) list = await nova.channels({ limit: 500 }).catch(() => []);
  return arr3(list).filter((c) => c && c.id && c.name && !c.is_premium);
}
async function liveCategories() {
  const chans = await allChannels();
  const seen = /* @__PURE__ */ new Map();
  for (const c of chans) {
    const id = (c.category || "general").toLowerCase();
    if (!seen.has(id)) seen.set(id, CAT_LABEL[id] || id.charAt(0).toUpperCase() + id.slice(1));
  }
  const cats = [...seen.entries()].map(([id, title]) => ({ id, title }));
  cats.sort((a, b) => a.title.localeCompare(b.title));
  return cats;
}
async function liveChannels({ categoryId } = {}) {
  const chans = await allChannels();
  const items = chans.filter((c) => (c.category || "general").toLowerCase() === categoryId).map((c) => ({
    id: String(c.id),
    title: c.name,
    categoryId,
    ref: ref.channel(c.id),
    logo: c.logo_url || void 0,
    number: c.channel_number || void 0
  }));
  return { items };
}
async function liveSearch({ query } = {}) {
  if (!query || !query.trim()) return [];
  const list = await nova.searchChannels(query).catch(() => []);
  return arr3(list).filter((c) => c && c.id && c.name && !c.is_premium).map((c) => ({
    id: String(c.id),
    title: c.name,
    ref: ref.channel(c.id),
    logo: c.logo_url || void 0
  }));
}

// src/std/model.js
var MAX_SLIDES = 5;
var MAX_RAILS = 8;
var MAX_RAIL_ITEMS = 20;
var MAX_SLIDE_TEXT = 160;
var HTTPS = /^https:\/\//;
function cardOf(item) {
  const out = { id: item.id, ref: item.ref, title: item.title, kind: item.kind };
  if (item.poster && HTTPS.test(item.poster)) out.poster = item.poster;
  if (item.backdrop && HTTPS.test(item.backdrop)) out.backdrop = item.backdrop;
  if (item.badges) out.badges = item.badges;
  if (item.rating !== void 0) out.rating = item.rating;
  if (item.year !== void 0) out.year = item.year;
  if (item.ids && item.ids.tmdb) out.ids = { tmdb: item.ids.tmdb };
  if (item.lang) out.lang = item.lang;
  if (item.adult === true) out.adult = true;
  return out;
}
var slidesOf = (rows) => pickSlides(rows, (item) => item.backdrop);
var posterSlidesOf = (rows) => pickSlides(rows, (item) => item.poster);
function slideText(overview, item = {}) {
  const text = typeof overview === "string" ? overview.trim() : "";
  if (text === "") return [item.year, item.rating ? "\u2605 " + item.rating : null].filter(Boolean).join(" \xB7 ");
  return text.length <= MAX_SLIDE_TEXT ? text : `${text.slice(0, MAX_SLIDE_TEXT - 1).trimEnd()}\u2026`;
}
function pickSlides(rows, pictureOf) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const row of rows) {
    for (const item of row.items || []) {
      if (out.length >= MAX_SLIDES) return out;
      const image = pictureOf(item);
      if (item.adult === true || seen.has(item.id) || !image || !HTTPS.test(image)) continue;
      seen.add(item.id);
      out.push({ id: item.id, ref: item.ref, kind: item.kind, title: item.title, image, text: slideText(item.overview, item) });
    }
  }
  return out;
}
var uniform = (items) => items.every((i) => i.backdrop) ? items : items.map(({ backdrop, ...rest }) => rest);
function railsOf(rows) {
  return rows.filter((r) => !r.hidden && r.items && r.items.length > 0).slice(0, MAX_RAILS).map((r) => ({
    id: r.id,
    title: r.title,
    ...r.titleEn ? { titleEn: r.titleEn } : {},
    ...r.ref ? { ref: r.ref } : {},
    items: uniform(r.items.slice(0, MAX_RAIL_ITEMS).map(cardOf))
  }));
}
function tabOf(page) {
  const rows = page && Array.isArray(page.rows) ? page.rows : [];
  const rails = railsOf(rows);
  if (rails.length === 0) return null;
  return { slides: slidesOf(rows), posterSlides: posterSlidesOf(rows), rails };
}
function playedKey(ref2) {
  const m = /^(?:m|s|e):(\d{1,10})(?::|$)/.exec(String(ref2 || ""));
  return m ? `t:${m[1]}` : String(ref2 || "");
}
function recentOf(keys, tabs) {
  if (keys.length === 0) return [];
  const byKey = /* @__PURE__ */ new Map();
  for (const data of tabs) {
    for (const rail2 of data.rails) {
      for (const card of rail2.items) {
        const ks = [card.ref];
        if (card.ids && card.ids.tmdb) ks.push(`t:${card.ids.tmdb}`);
        for (const k of ks) if (!byKey.has(k)) byKey.set(k, card);
      }
    }
  }
  const out = [];
  const used = /* @__PURE__ */ new Set();
  for (const key of keys) {
    const card = byKey.get(key);
    if (card && !used.has(card.id)) {
      used.add(card.id);
      out.push(card);
    }
  }
  return out;
}

// src/std/strings.js
var WORDS = {
  watch: ["Ver", "Watch"],
  info: ["M\xE1s informaci\xF3n", "More info"],
  recent: ["Continuar viendo", "Continue watching"],
  search: ["Buscar", "Search"],
  searchHint: ["Buscar en {name}", "Search {name}"],
  failed: ["No se pudo cargar esta secci\xF3n. Revisa tu conexi\xF3n e int\xE9ntalo de nuevo.", "This section could not be loaded. Check your connection and try again."],
  retry: ["Reintentar", "Retry"],
  empty: ["A\xFAn no hay nada aqu\xED.", "Nothing here yet."],
  back: ["Atr\xE1s", "Back"],
  close: ["Cerrar", "Close"],
  settings: ["Ajustes", "Settings"],
  resultsTitle: ["Resultados: {q}", "Results: {q}"],
  resultsIn: ["En {name}", "In {name}"],
  resultsSearching: ["Buscando en {name}\u2026", "Searching {name}\u2026"],
  resultsFailed: ["{name} no respondi\xF3 esta vez.", "{name} did not answer this time."],
  noResults: ["No encontramos nada con esas palabras en tus plugins.", "Nothing in your plugins matched those words."],
  supportTv: ["Si te gusta mi trabajo, escan\xE9alo y ap\xF3yame", "If you like my work, scan it and support me"],
  support: ["Si te gusta mi trabajo, ap\xF3yame", "If you like my work, support me"],
  gateTitle: ["Necesitas el motor de reproducci\xF3n", "You need the playback engine"],
  gateText: [
    "{name} reproduce a trav\xE9s de Kino Resolver (gratis). Inst\xE1lalo una vez y sirve para este y para otros plugins de sitios.",
    "{name} plays through Kino Resolver (free). Install it once and it works here and in other site plugins."
  ],
  gateInstall: ["Instalar Kino Resolver", "Install Kino Resolver"]
};
var fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => vars && vars[k] != null ? String(vars[k]) : m);
function twin(key, field = "text", vars) {
  const [es, en] = WORDS[key];
  const pick = (i) => vars && Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, Array.isArray(v) ? v[i] : v]));
  return { [field]: fill(es, pick(0)), [field + "En"]: fill(en, pick(1)) };
}
var STRING_KEYS = Object.keys(WORDS);

// src/std/view.js
var SUPPORT_URL = "https://ko-fi.com/xuperplugins";
var RESOLVER_REPO = "xuper-plugin/kino-plugin-kino-resolver";
var POLL_MS = 1500;
function brand(cfg) {
  return {
    type: "Row",
    key: "brand",
    gap: 12,
    crossAxisAlignment: "center",
    children: [
      ...cfg.logo ? [{ type: "Image", key: "logo", url: cfg.logo, aspect: cfg.logoAspect || "1:1", fit: "contain", h: 32, alt: cfg.name, altEn: cfg.nameEn || cfg.name }] : [],
      // std 1.11.1: one line, never wrapped under the bar's buttons; `nameStyle` (Kino's text styles, per size class) for a
      // long name or a bar with more buttons.
      { type: "Text", key: "name", style: cfg.nameStyle || "h4", maxLines: 1, text: cfg.name, textEn: cfg.nameEn || cfg.name }
    ]
  };
}
var tabBar = (tabs, active) => ({
  type: "TabBar",
  key: "tabs",
  divider: false,
  value: active,
  onChanged: "tab",
  tabs: tabs.map((t) => ({ value: t.id, label: t.label, labelEn: t.labelEn || t.label }))
});
var iconButton = (key, icon, word, onPressed) => ({ type: "IconButton", key, icon, ...twin(word, "labelText"), ...twin(word, "tooltip"), onPressed });
var searchOpenOps = (tabsInBar) => [
  { hide: "close" },
  { hide: "brand" },
  { hide: "searchButton" },
  { hide: "settingsButton" },
  ...tabsInBar ? [{ hide: "tabs" }] : [],
  { show: "closeSearch" },
  { show: "q" },
  { focus: "q" }
];
var searchClosedOps = (tabsInBar) => [
  { hide: "closeSearch" },
  { hide: "q" },
  { clear: "q" },
  { show: "close" },
  { show: "brand" },
  { show: "searchButton" },
  { show: "settingsButton" },
  ...tabsInBar ? [{ show: "tabs" }] : []
];
var leaveButton = (cfg) => cfg.backArrow ? iconButton("close", "arrow_back", "back", { go: { close: true } }) : iconButton("close", "close", "close", { go: { close: true } });
function supportNode(device) {
  if (device === "tv") return { type: "QrImage", key: "donate", value: SUPPORT_URL, size: "large", ...twin("supportTv", "labelText") };
  return { type: "ElevatedButton", key: "donate", icon: "heart", ...twin("support", "labelText"), onPressed: { go: { url: { href: SUPPORT_URL } } } };
}
var bar = ({ leading, title, actions = [] }) => ({ type: "AppBar", mergeWithKinoBar: true, dense: true, divider: false, leading, title, actions });
var railSkeleton = (n) => ({
  type: "Column",
  key: "skel" + n,
  gap: 8,
  children: [
    { type: "Skeleton", shape: "line", width: 120 },
    { type: "Row", gap: 12, sizes: ["compact"], children: [1, 2, 3].map((i) => ({ type: "Skeleton", shape: "card", key: `sk${n}c${i}`, flex: 1 })) },
    { type: "Row", gap: 12, sizes: ["medium", "expanded"], children: [1, 2, 3, 4, 5, 6].map((i) => ({ type: "Skeleton", shape: "card", key: `sk${n}w${i}`, flex: 1 })) }
  ]
});
var heroSkeleton = () => ({ type: "Skeleton", key: "heroSkeleton", shape: "block", height: { compact: 200, expanded: 320 } });
var titleOf = (s) => ({ ref: s.ref, kind: s.kind, id: s.id, title: s.title });
var withHeaders = (headers) => headers ? { headers } : {};
var slideNode = (s, headers) => ({
  type: "heroCard",
  key: "slide-" + s.id,
  h: { compact: 200, expanded: 240 },
  ...s.logo ? { logo: s.logo } : {},
  title: s.title,
  text: s.text,
  image: s.image,
  ...withHeaders(headers),
  buttons: [
    { type: "ElevatedButton", key: "watch-" + s.id, ...twin("watch", "labelText"), icon: "play", onPressed: { go: { play: titleOf(s) } } },
    { type: "TextButton", key: "info-" + s.id, ...twin("info", "labelText"), onPressed: { go: { title: titleOf(s) } } }
  ]
});
var hero = (slides, headers) => slides.length === 1 ? slideNode(slides[0], headers) : {
  type: "PageView",
  key: "hero" + slides.length,
  autoPlayMs: 6e3,
  children: slides.map((s) => slideNode(s, headers))
};
var rail = (r, key, words, headers) => ({
  type: "titleRail",
  key,
  ...words || { title: r.title, titleEn: r.titleEn || r.title },
  ...r.ref ? { ref: r.ref } : {},
  items: r.items,
  ...withHeaders(headers)
});
function browseView(cfg, { tab, data, recent, pending, failed, searching = false, device = "phone", own = null, ownActions = [], ownNodes = [], ownTop = [] }) {
  const tv = device === "tv";
  const tabs = own ? [cfg.tabs[0]] : cfg.tabs;
  const active = tabs.some((t) => t.id === tab) ? tab : tabs[0].id;
  const withTabs = tabs.length > 1;
  const body = [];
  const ownBlocks = own && !Array.isArray(own) && Array.isArray(own.blocks) ? own.blocks : null;
  if (ownBlocks) {
  } else if (own) {
    body.push(...own);
  } else if (data) {
    const h = cfg.imageHeaders;
    if (data.slides.length > 0) body.push(hero(data.slides, h));
    if (recent.length > 0) body.push(rail({ items: recent }, "recent", twin("recent", "title"), h));
    for (const r of data.rails) body.push(rail(r, "rail-" + String(r.id).replace(/[^A-Za-z0-9_-]/g, "_"), null, h));
    if (data.rails.length === 0) body.push({ type: "Text", key: "empty", ...twin("empty"), color: "muted" });
  } else if (failed) {
    body.push({ type: "MaterialBanner", key: "loadFailed", role: "error", ...twin("failed"), action: { ...twin("retry", "label"), onTap: "retry" } });
  } else {
    body.push(heroSkeleton(), railSkeleton(1), railSkeleton(2), railSkeleton(3));
  }
  const isBanner = (n) => !!n && (n.type === "heroCard" || n.key === "heroSkeleton" || n.type === "PageView" && String(n.key).startsWith("hero"));
  const banner = body.length > 0 && isBanner(body[0]) ? body.shift() : null;
  const tabsInBar = tv && withTabs;
  const appBar = bar({
    leading: leaveButton(cfg),
    title: { type: "Row", key: "titleRow", gap: tabsInBar ? 24 : 8, crossAxisAlignment: "center", children: [
      { ...iconButton("closeSearch", "arrow_back", "back", { ui: searchClosedOps(tabsInBar), event: "searchClosed" }), hidden: true },
      brand(cfg),
      ...tabsInBar ? [tabBar(tabs, active)] : [],
      {
        type: "TextField",
        key: "q",
        hidden: true,
        flex: 1,
        kind: "search",
        maxLength: 200,
        ...twin("searchHint", "hintText", { name: [cfg.name, cfg.nameEn || cfg.name] }),
        onSubmitted: "search",
        trailingIcon: "search",
        ...twin("search", "trailingLabel"),
        onTrailingTap: "search"
      }
    ] },
    actions: [
      // barSearch: false (std 1.7.0): the plugin draws its own search field in its page instead of the bar's icon.
      ...cfg.barSearch ? [iconButton("searchButton", "search", "search", { ui: searchOpenOps(tabsInBar), event: "searchOpened" })] : [],
      // std 1.9.0: the page's own bar buttons (page.actions), before the settings gear.
      ...Array.isArray(ownActions) ? ownActions : [],
      iconButton("settingsButton", "settings", "settings", "openSettings")
    ]
  });
  return {
    type: "Scaffold",
    ...searching ? { onBack: { ui: searchClosedOps(tabsInBar), event: "searchClosed" } } : {},
    appBar,
    body: { type: "Column", key: "page", children: [
      ...withTabs && !tv ? [{ type: "Column", key: "tabsRow", padding: { compact: 0, expanded: 24 }, children: [tabBar(tabs, active)] }] : [],
      { type: "SingleChildScrollView", key: "browse-" + active, flex: 1, children: ownBlocks ? ownBlocks.filter((b) => b && Array.isArray(b.nodes) && b.nodes.length).flatMap((b, i) => b.edge ? b.nodes : [{ type: "Column", key: "block-" + i, padding: { compact: 12, expanded: 24 }, gap: 16, crossAxisAlignment: "stretch", children: b.nodes }]) : [...banner ? [banner] : [], { type: "Column", padding: { compact: 12, expanded: 24 }, gap: 16, children: [...Array.isArray(ownTop) ? ownTop : [], ...body] }] },
      // std 1.11.0: the plugin's own nodes (extras.nodes): pop-ups declared in the tree, drawn only once opened.
      ...Array.isArray(ownNodes) ? ownNodes : []
    ] },
    ...pending ? { every: { ms: POLL_MS, event: "tick" } } : {}
  };
}
function resultsView(cfg, { q, order, names, pending, found, device = "phone" }) {
  const body = [];
  let shown = 0;
  order.forEach((repo, i) => {
    const name = [names[repo] || repo, names[repo] || repo];
    if (pending.includes(repo)) {
      body.push({ type: "Column", key: "wait-" + i, gap: 8, children: [{ type: "Text", key: "waitText-" + i, color: "muted", ...twin("resultsSearching", "text", { name }) }, railSkeleton(i)] });
      return;
    }
    const r = found.get(repo);
    if (!r || !r.ok) {
      body.push({ type: "Text", key: "failed-" + i, color: "muted", ...twin("resultsFailed", "text", { name }) });
      return;
    }
    if (!r.items.length) return;
    shown++;
    body.push(rail({ items: r.items }, "found-" + i, twin("resultsIn", "title", { name }), cfg.imageHeaders));
  });
  if (!pending.length && shown === 0 && order.some((r) => {
    const x = found.get(r);
    return x && x.ok;
  })) body.unshift({ type: "Text", key: "noResults", ...twin("noResults") });
  return {
    type: "Scaffold",
    appBar: bar({ leading: iconButton("back", "arrow_back", "back", "back"), title: { type: "Text", key: "resultsTitle", style: "h4", ...twin("resultsTitle", "text", { q }) } }),
    body: { type: "SingleChildScrollView", key: "results-page", children: [{ type: "Column", padding: { compact: 12, expanded: 24 }, gap: 16, children: body }] },
    ...pending.length ? { every: { ms: 1500, event: "tick" } } : {}
  };
}
function settingsView(cfg, device = "phone") {
  return {
    type: "Scaffold",
    appBar: bar({ leading: iconButton("back", "arrow_back", "back", "back"), title: brand(cfg) }),
    body: { type: "SingleChildScrollView", key: "settings-page", children: [{ type: "Column", padding: { compact: 12, expanded: 24 }, gap: 16, children: [
      ...cfg.hasSettings ? [{ type: "settings", key: "form" }, { type: "Divider", key: "supportDivider" }] : [],
      supportNode(device)
    ] }] }
  };
}
function gateView(cfg, device = "phone") {
  const name = [cfg.name, cfg.nameEn || cfg.name];
  return {
    type: "Scaffold",
    appBar: bar({ leading: leaveButton(cfg), title: brand(cfg) }),
    body: { type: "Column", key: "gate", mainAxisAlignment: "center", crossAxisAlignment: "center", padding: 24, gap: 16, children: [
      { type: "Text", key: "gateTitle", style: "h3", ...twin("gateTitle") },
      { type: "Text", key: "gateText", style: "p", ...twin("gateText", "text", { name }) },
      { type: "ElevatedButton", key: "installResolver", ...twin("gateInstall", "labelText"), onPressed: { go: { installPlugin: { repo: RESOLVER_REPO } } } },
      supportNode(device)
    ] }
  };
}

// src/std/metaCache.js
var KEY = "meta3";
var MAX = 160;
var CONCURRENCY = 3;
var OVERVIEW_MAX = 160;
var HTTPS2 = /^https:\/\//;
function makeMetaCache({ kino, titleOf: titleOf2 = (c) => c.title, typeOf = (c) => c.kind === "series" ? "series" : "movie", tmdbPictures = false, clock = { now: () => Date.now() } }) {
  const usable = () => {
    try {
      return typeof kino.meta === "function" && kino.meta.byTitle === true;
    } catch (_) {
      return false;
    }
  };
  let book = null;
  function read() {
    if (book) return book;
    try {
      const o = JSON.parse(kino.storage.get(KEY) || "null");
      book = o && typeof o === "object" && !Array.isArray(o) ? o : {};
    } catch (_) {
      book = {};
    }
    return book;
  }
  function write() {
    try {
      const ids = Object.keys(book);
      if (ids.length > MAX) for (const id of ids.slice(0, ids.length - MAX)) delete book[id];
      kino.storage.set(KEY, JSON.stringify(book));
    } catch (_) {
    }
  }
  function known(id) {
    const e = read()[id];
    if (!e) return {};
    return {
      ...e.t > 0 ? { tmdb: e.t } : {},
      ...e.l && HTTPS2.test(e.l) ? { logo: e.l } : {},
      ...e.p && HTTPS2.test(e.p) ? { poster: e.p } : {},
      ...e.b && HTTPS2.test(e.b) ? { backdrop: e.b } : {},
      ...typeof e.o === "string" && e.o ? { overview: e.o } : {}
    };
  }
  const asked = (id) => Object.hasOwn(read(), id);
  function dress(cards) {
    return cards.map((c) => {
      const k = known(c.id);
      const poster = tmdbPictures && k.poster ? k.poster : null;
      if (!k.tmdb && !poster) return c;
      return { ...c, ...k.tmdb && !(c.ids && c.ids.tmdb) ? { ids: { ...c.ids || {}, tmdb: k.tmdb } } : {}, ...poster ? { poster } : {} };
    });
  }
  async function fill2(cards, budgetMs) {
    if (!usable()) return 0;
    const b = read();
    const end = clock.now() + budgetMs;
    let count = 0;
    let stop = false;
    const seen = /* @__PURE__ */ new Set();
    const todo = cards.filter((c) => {
      if (!c || typeof c.id !== "string" || seen.has(c.id) || Object.hasOwn(b, c.id) || c.ids && c.ids.tmdb && c.noLogo) return false;
      seen.add(c.id);
      return true;
    });
    let next = 0;
    const str = (v, max) => typeof v === "string" ? v.slice(0, max) : "";
    const worker = async () => {
      while (!stop && next < todo.length && clock.now() < end) {
        const c = todo[next++];
        const year = c.year !== void 0 ? { year: c.year } : {};
        try {
          const a = await kino.meta({ type: typeOf(c), title: titleOf2(c), ...year });
          b[c.id] = {
            t: a && a.ids && Number.isInteger(a.ids.tmdb) ? a.ids.tmdb : 0,
            l: str(a && a.logo, 2048),
            p: str(a && a.poster, 2048),
            b: str(a && a.backdrop, 2048),
            o: str(a && a.overview, OVERVIEW_MAX)
          };
          count++;
        } catch (e) {
          if (e && e.code === "rate_limited") stop = true;
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (count > 0) write();
    return count;
  }
  return { known, asked, dress, fill: fill2, usable, tmdbPictures };
}

// src/std/telegram.js
var CONFIG_URL = "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/config.json";
var TG_URL = "https://t.me/Kinoapptv";
var IMG_TV = "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/telegram/welcome-tv.jpg";
var IMG_PHONE = "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/telegram/welcome-phone.jpg";
var KEY2 = "tgSeen";
var CFG_KEY = "tgConfig";
var CFG_TTL_MS = 5 * 60 * 1e3;
var CFG_TIMEOUT_MS = 8e3;
var CFG_RETRY_MS = 60 * 1e3;
var host = (k) => k || globalThis.kino;
var isHttps = (s) => typeof s === "string" && s.length <= 2048 && /^https:\/\/[^\s/]+\.[^\s/]+\/\S*$/.test(s);
var isTgUrl = (s) => isHttps(s) && (s.startsWith("https://t.me/") || s.startsWith("https://telegram.me/"));
function tgParse(t) {
  if (!t || typeof t !== "object" || Array.isArray(t)) return null;
  if (!isTgUrl(t.url) || !isHttps(t.imageTv) || !isHttps(t.imagePhone)) return null;
  if (!Number.isInteger(t.welcomeVersion) || t.welcomeVersion < 1) return null;
  const exclude = t.exclude === void 0 ? [] : t.exclude;
  if (!Array.isArray(exclude) || !exclude.every((x) => typeof x === "string")) return null;
  return {
    enabled: t.enabled === true,
    welcome: t.welcome === true,
    button: t.button === true,
    welcomeVersion: t.welcomeVersion,
    url: t.url,
    imageTv: t.imageTv,
    imagePhone: t.imagePhone,
    exclude
  };
}
var readCache = (k) => {
  try {
    const o = JSON.parse(host(k).storage.get(CFG_KEY) || "null");
    return o && typeof o === "object" && Number.isFinite(o.at) ? o : null;
  } catch (_) {
    return null;
  }
};
async function tgLoad(k) {
  const now = Date.now();
  const kept = readCache(k);
  if (kept && kept.cfg && now - kept.at >= 0 && now - kept.at < CFG_TTL_MS) return tgParse(kept.cfg);
  if (kept && Number.isFinite(kept.failAt) && now - kept.failAt >= 0 && now - kept.failAt < CFG_RETRY_MS) return kept.cfg ? tgParse(kept.cfg) : null;
  try {
    const r = await host(k).fetch(CONFIG_URL, { timeoutMs: CFG_TIMEOUT_MS });
    if (!r || !r.ok) throw new Error("config " + (r && r.status));
    let o = null;
    try {
      o = JSON.parse(await r.text());
    } catch (_) {
      o = null;
    }
    const cfg = tgParse(o && o.telegram);
    try {
      host(k).storage.set(CFG_KEY, JSON.stringify({ at: now, cfg }));
    } catch (_) {
    }
    return cfg;
  } catch (_) {
    const cfg = kept && kept.cfg ? tgParse(kept.cfg) : null;
    try {
      host(k).storage.set(CFG_KEY, JSON.stringify({ at: kept && kept.cfg ? kept.at : 0, cfg, failAt: now }));
    } catch (_2) {
    }
    return cfg;
  }
}
function tgShouldWelcome(cfg, k) {
  if (!cfg) return false;
  try {
    const o = JSON.parse(host(k).storage.get(KEY2) || "null");
    const v = o && Number.isInteger(o.v) ? o.v : o ? 0 : -1;
    return v < cfg.welcomeVersion;
  } catch (_) {
    return false;
  }
}
function tgMarkWelcomed(v, k) {
  try {
    host(k).storage.set(KEY2, JSON.stringify({ at: Date.now(), v }));
  } catch (_) {
  }
}
function tgPlainHome(ev) {
  const r = ev && ev.route;
  return !r || (r.name == null || r.name === "main") && !(r.args && typeof r.args === "object" && Object.keys(r.args).length);
}
async function tgOpen(answer, ev, { id, allowWelcome = true, kino: k } = {}) {
  const base = answer && typeof answer === "object" ? answer : {};
  let tg = null;
  try {
    const cfg = typeof id === "string" && id ? await tgLoad(k) : null;
    if (cfg && cfg.enabled && !cfg.exclude.includes(id)) {
      const welcome = !!allowWelcome && cfg.welcome && tgShouldWelcome(cfg, k);
      const tv = !!ev && ev.device === "tv";
      tg = { fab: cfg.button, welcome, url: cfg.url, img: tv ? cfg.imageTv : cfg.imagePhone };
    }
  } catch (_) {
    tg = null;
  }
  return { ...base, state: { ...base.state || {}, tg } };
}
var tgOf = (ctx) => {
  const t = ctx && ctx.state && ctx.state.tg;
  return t && typeof t === "object" && isTgUrl(t.url) && isHttps(t.img) ? t : null;
};
var LINK_TITLE = { es: "Vas a salir al grupo de Telegram oficial de Kino", en: "You will go to Kino's official Telegram group" };
var goUrl = (url, lang) => ({ go: { url: { href: url, title: lang === "en" ? LINK_TITLE.en : LINK_TITLE.es } } });
var JOIN = { event: "tgJoin", arg: "join" };
var CLOSE = { event: "tgJoin", arg: "close" };
function tgWelcomeView(ctx) {
  const tv = !!ctx && ctx.device === "tv";
  const t = tgOf(ctx);
  const image = {
    type: "Image",
    key: "tgWelcomeImage",
    url: t ? t.img : tv ? IMG_TV : IMG_PHONE,
    aspect: tv ? "16:9" : "3:4",
    fit: "contain",
    alt: "\xDAnete a Kino en Telegram",
    altEn: "Join Kino on Telegram"
  };
  const picture = tv ? { ...image, maxWidth: 560 } : { type: "Card", key: "tgWelcomeCard", flush: true, maxWidth: 400, onTap: JOIN, children: [image] };
  const close = {
    type: tv ? "ElevatedButton" : "Button",
    ...tv ? {} : { variant: "secondary" },
    key: "tgClose",
    icon: "arrow_forward",
    labelText: "Continuar",
    labelTextEn: "Continue",
    onPressed: CLOSE,
    ...tv ? { autofocus: true } : {}
  };
  const corner = {
    type: "IconButton",
    key: "tgCloseX",
    icon: "close",
    labelText: "Cerrar",
    labelTextEn: "Close",
    onPressed: CLOSE,
    positioned: { top: 8, right: 8 }
  };
  const framed = { type: "Stack", key: "tgWelcomeFrame", children: [picture, corner] };
  const buttons = tv ? [close] : [{ type: "ElevatedButton", key: "tgJoinButton", icon: "send", labelText: "Unirme", labelTextEn: "Join", onPressed: JOIN }, close];
  return { type: "SingleChildScrollView", key: "tgWelcome", flex: 1, children: [{
    type: "Column",
    key: "tgWelcomeColumn",
    padding: { compact: 16, expanded: 24 },
    gap: 16,
    crossAxisAlignment: "center",
    children: [
      framed,
      { type: "Row", key: "tgWelcomeButtons", gap: 12, mainAxisAlignment: "center", children: buttons }
    ]
  }] };
}
function tgFab(ctx) {
  const t = tgOf(ctx);
  return { type: "FloatingActionButton", key: "tgFab", icon: "send", labelText: "Telegram", labelTextEn: "Telegram", onPressed: goUrl(t ? t.url : TG_URL, ctx && ctx.lang) };
}
function tgHandle(event, k) {
  const name = event && (event.name != null ? event.name : event.event);
  if (name !== "tgJoin") return null;
  const t = tgOf(event);
  if (!t) return null;
  const closing = event.arg === "close";
  if (!closing && !t.welcome) return goUrl(t.url, event.lang);
  const kept = readCache(k);
  const cfg = kept && tgParse(kept.cfg);
  if (cfg) tgMarkWelcomed(cfg.welcomeVersion, k);
  const state = { state: { tg: { ...t, welcome: false } } };
  return closing ? state : { ...goUrl(t.url, event.lang), ...state };
}
function tgDecorate(tree, ctx) {
  const t = tgOf(ctx);
  if (!t || !t.fab && !t.welcome || !tree || typeof tree !== "object") return tree;
  if (t.welcome) {
    return {
      type: "Scaffold",
      ...tree.type === "Scaffold" && tree.appBar ? { appBar: tree.appBar } : {},
      ...tree.every ? { every: tree.every } : {},
      body: tgWelcomeView(ctx)
    };
  }
  if (tree.type !== "Scaffold") {
    if (Array.isArray(tree.children)) {
      return tree.children.some((n) => n && n.type === "FloatingActionButton") ? tree : { ...tree, children: [...tree.children, tgFab(ctx)] };
    }
    return tgDecorate({ type: "Scaffold", body: tree }, ctx);
  }
  return tree.floatingActionButton ? tree : { ...tree, floatingActionButton: tgFab(ctx) };
}

// src/std/index.js
var TAB_KEY = "browseTab";
var SNAP_PREFIX = "browse1:";
var SNAP_TTL_MS = 7 * 24 * 3600 * 1e3;
var SNAP_MAX = 20 * 1024;
var SNAPS_TOTAL = 96 * 1024;
var RECENT_KEY = "recent1";
var RECENT_MAX = 12;
var Q_MAX = 200;
var META_TICK_MS = 3e3;
var META_TICK_CARDS = 24;
var INFLIGHT_KEY = "std:inflight";
var INFLIGHT_STALE_MS = 18e3;
var MAX_META_TICKS = 10;
var DEFAULT_TABS = [{ id: "inicio", label: "Inicio", labelEn: "Home" }];
var SNAPSHOT_VERSION = 1;
var SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
var SNAPSHOT_TIMEOUT_MS = 8e3;
var snapshotUrl = (repo, tab) => "https://raw.githubusercontent.com/" + repo + "/main/home/" + encodeURIComponent(tab) + ".json";
function snapshotRows(text, tab, now = Date.now()) {
  let o;
  try {
    o = JSON.parse(String(text));
  } catch (_) {
    return null;
  }
  if (!o || o.v !== SNAPSHOT_VERSION || o.tab !== tab || !Array.isArray(o.rows) || o.rows.length === 0) return null;
  const at = Number(o.at);
  if (!Number.isFinite(at) || now - at > SNAPSHOT_MAX_AGE_MS || at - now > 60 * 60 * 1e3) return null;
  return o.rows;
}
var lastSource = null;
function makeStandardScreen({ kino, name, nameEn, nameStyle = null, logo = null, logoAspect = "1:1", needsResolver, hasSettings, tabs, loadTab: loadTab2, homeKey = null, titleOf: titleOf2, typeOf, tmdbPictures = false, imageHeaders = null, searchHere = null, page = null, extras = null, barSearch = true, backArrow = true, snapshot = null, pluginId = null }) {
  const cfg = { name, nameEn, nameStyle, logo, logoAspect, imageHeaders, hasSettings: !!hasSettings, barSearch: barSearch !== false, backArrow: backArrow !== false, tabs: Array.isArray(tabs) && tabs.length > 0 ? tabs : DEFAULT_TABS };
  const TAB_IDS = cfg.tabs.map((t) => t.id);
  lastSource = { tabs: cfg.tabs, loadTab: loadTab2, titleOf: titleOf2, typeOf };
  async function fromSnapshot(tab) {
    if (typeof snapshot !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(snapshot)) return null;
    try {
      const r = await kino.fetch(snapshotUrl(snapshot, tab), { timeoutMs: SNAPSHOT_TIMEOUT_MS });
      if (!r || !r.ok) return null;
      const rows = snapshotRows(await r.text(), tab);
      return rows ? { rows } : null;
    } catch (_) {
      return null;
    }
  }
  const meta = makeMetaCache({ kino, titleOf: titleOf2, typeOf, tmdbPictures });
  function slidesFromMeta(rails) {
    const out = [];
    for (const r of rails) {
      for (const c of r.items) {
        if (out.length >= MAX_SLIDES) return out;
        const k = meta.known(c.id);
        if (!k.backdrop || c.adult === true || out.some((x) => x.id === c.id)) continue;
        out.push({ id: c.id, ref: c.ref, kind: c.kind, title: c.title, image: k.backdrop, text: slideText(k.overview, c), ...k.logo ? { logo: k.logo } : {} });
      }
    }
    return out;
  }
  const enrich = (data) => {
    if (!data) return data;
    const own = data.slides.map((s) => {
      const k = meta.known(s.id);
      const image = tmdbPictures && k.backdrop ? k.backdrop : null;
      return k.logo || image ? { ...s, ...k.logo ? { logo: k.logo } : {}, ...image ? { image } : {} } : s;
    });
    const learned = own.length > 0 ? [] : slidesFromMeta(data.rails);
    return {
      // The site's own backdrops, else TMDB's, else the posters: every plugin has a hero.
      slides: own.length > 0 ? own : learned.length > 0 ? learned : data.posterSlides || [],
      rails: data.rails.map((r) => ({ ...r, items: meta.dress(r.items) }))
    };
  };
  const metaTicks = /* @__PURE__ */ new Map();
  const found = /* @__PURE__ */ new Map();
  const SOURCES_PER_TICK = 3;
  const asFound = (a, index) => ({
    ok: !!(a && a.ok),
    items: a && a.ok && Array.isArray(a.items) ? a.items.filter((x) => x && x.id && x.ref && x.title).slice(0, 40).map((x) => ({ ...x, id: ("p" + index + "~" + x.id).slice(0, 128), origin: a.repo })) : []
  });
  const memo2 = /* @__PURE__ */ new Map();
  const log = (...a) => {
    try {
      kino.log("[std]", ...a);
    } catch (_) {
    }
  };
  const get2 = (k) => {
    try {
      return kino.storage.get(k);
    } catch (_) {
      return null;
    }
  };
  const set = (k, v, opts) => {
    try {
      kino.storage.set(k, v, opts);
    } catch (_) {
    }
  };
  function readSnap(tab) {
    try {
      const o = JSON.parse(get2(SNAP_PREFIX + tab) || "null");
      return o && Date.now() - o.at < SNAP_TTL_MS && o.data && Array.isArray(o.data.rails) ? o.data : null;
    } catch (_) {
      return null;
    }
  }
  const snapMax = Math.min(SNAP_MAX, Math.floor(SNAPS_TOTAL / TAB_IDS.length));
  function writeSnap(tab, data) {
    for (let per = 10; per >= 3; per -= 2) {
      const slim = { slides: data.slides, posterSlides: data.posterSlides || [], rails: data.rails.map((r) => ({ ...r, items: r.items.slice(0, per) })) };
      const text = JSON.stringify({ at: Date.now(), data: slim });
      if (text.length <= snapMax) {
        set(SNAP_PREFIX + tab, text, { ttlMs: SNAP_TTL_MS });
        return;
      }
    }
  }
  function homeSeed(tab) {
    if (!homeKey || tab !== TAB_IDS[0]) return null;
    try {
      const o = JSON.parse(get2(homeKey) || "null");
      return o && Array.isArray(o.rows) && o.rows.length ? tabOf({ rows: o.rows }) : null;
    } catch (_) {
      return null;
    }
  }
  const stored = () => {
    const t = get2(TAB_KEY);
    return TAB_IDS.includes(t) ? t : null;
  };
  function dataOf(tab) {
    if (memo2.has(tab)) return memo2.get(tab).data;
    const snap2 = readSnap(tab) || homeSeed(tab);
    if (snap2) {
      memo2.set(tab, { data: snap2, whole: false });
      return snap2;
    }
    return null;
  }
  const readKeys = () => {
    try {
      const a = JSON.parse(get2(RECENT_KEY) || "[]");
      return Array.isArray(a) ? a.filter((k) => typeof k === "string") : [];
    } catch (_) {
      return [];
    }
  };
  function notePlayed(ref2) {
    try {
      const key = playedKey(ref2);
      if (key === "" || key.startsWith("x|")) return;
      const keys = readKeys();
      if (keys[0] === key) return;
      set(RECENT_KEY, JSON.stringify([key, ...keys.filter((k) => k !== key)].slice(0, RECENT_MAX)));
    } catch (_) {
    }
  }
  const tabFromArgs = (route) => {
    const a = route && route.args && typeof route.args === "object" ? route.args : {};
    return TAB_IDS.includes(a.tab) ? a.tab : null;
  };
  function needed(tab) {
    return memo2.get(tab) && memo2.get(tab).whole ? [] : [tab];
  }
  function screen2(ctx) {
    const c = ctx || {};
    const device = c.device || "phone";
    if (needsResolver && !(c.installed && c.installed[RESOLVER_REPO])) return gateView(cfg, device);
    if (c.route && c.route.name === "settings") return settingsView(cfg, device);
    if (searchHere && c.route && c.route.name === "results") {
      const st0 = c.state && typeof c.state === "object" ? c.state : {};
      return resultsView(cfg, {
        q: String(st0.rq || ""),
        order: Array.isArray(st0.rorder) ? st0.rorder : [],
        names: st0.rnames || {},
        pending: Array.isArray(st0.rpending) ? st0.rpending : [],
        found,
        device
      });
    }
    const st = c.state && typeof c.state === "object" ? c.state : {};
    const tab = TAB_IDS.includes(st.tab) ? st.tab : tabFromArgs(c.route) ?? stored() ?? TAB_IDS[0];
    const data = enrich(dataOf(tab));
    const loaded = TAB_IDS.map((t) => memo2.get(t)).filter(Boolean).map((m) => m.data);
    const pending = Array.isArray(st.pending) && st.pending.length > 0;
    const searching = st.searching === true;
    if (page) {
      const tree = browseView(cfg, {
        tab: TAB_IDS[0],
        data: null,
        recent: [],
        pending: false,
        failed: false,
        searching,
        device,
        own: page.view({ ...c, state: st }) || [],
        ownActions: page.actions ? page.actions({ ...c, state: st }) || [] : []
      });
      const every = page.every ? page.every({ ...c, state: st }) : null;
      return tgDecorate(every ? { ...tree, every } : tree, c);
    }
    const x = { ...c, state: st };
    return tgDecorate(browseView(cfg, {
      tab,
      data,
      recent: meta.dress(recentOf(readKeys(), loaded)),
      pending,
      failed: !!(st.failed && st.failed[tab]),
      searching,
      device,
      ownActions: extras && extras.actions ? extras.actions(x) || [] : [],
      ownNodes: extras && extras.nodes ? extras.nodes(x) || [] : [],
      ownTop: extras && extras.top ? extras.top(x) || [] : []
    }), c);
  }
  function cutShort() {
    try {
      const o = JSON.parse(get2(INFLIGHT_KEY) || "null");
      if (!o || typeof o.tab !== "string") return null;
      if (Date.now() - Number(o.at) < INFLIGHT_STALE_MS) return null;
      kino.storage.remove(INFLIGHT_KEY);
      return o.tab;
    } catch (_) {
      return null;
    }
  }
  async function load(tab) {
    set(INFLIGHT_KEY, JSON.stringify({ tab, at: Date.now() }));
    let page2;
    try {
      page2 = await fromSnapshot(tab) || await loadTab2(tab);
    } finally {
      try {
        kino.storage.remove(INFLIGHT_KEY);
      } catch (_) {
      }
    }
    const data = tabOf(page2);
    if (data) {
      memo2.set(tab, { data, whole: true });
      writeSnap(tab, data);
    }
    return data !== null;
  }
  const events = {
    // std 1.12.0: the owner's Telegram switch (state.tg: the home's floating button) and its welcome, once per device, only on a
    // plain opening of the home, never under the resolver gate.
    async open(ev) {
      const gated = needsResolver && !(ev.installed && ev.installed[RESOLVER_REPO]);
      return tgOpen(await events.openHome(ev), ev, { id: pluginId, kino, allowWelcome: tgPlainHome(ev) && !gated });
    },
    async openHome(ev) {
      if (page) {
        let patch = {};
        try {
          patch = (page.open ? await page.open(ev) : {}) || {};
        } catch (e) {
          log("page open", e && e.code || "error");
        }
        return { state: { ...patch, tab: TAB_IDS[0], pending: [], failed: null } };
      }
      return events.openTabs(ev);
    },
    openTabs({ route, state, device }) {
      const tab = tabFromArgs(route) ?? (TAB_IDS.includes(state.tab) ? state.tab : stored() ?? TAB_IDS[0]);
      for (const t of TAB_IDS) dataOf(t);
      return { state: { tab, pending: needed(tab), failed: null } };
    },
    tab({ value, arg, state }) {
      const tab = TAB_IDS.includes(value) ? value : TAB_IDS.includes(arg) ? arg : null;
      if (!tab) return null;
      set(TAB_KEY, tab);
      dataOf(tab);
      const failed = { ...state.failed || {} };
      delete failed[tab];
      const pending = [tab, ...Array.isArray(state.pending) ? state.pending.filter((t) => t !== tab) : []];
      return { state: { tab, pending: memo2.get(tab) && memo2.get(tab).whole ? pending.slice(1) : pending, failed } };
    },
    retry({ state }) {
      const tab = TAB_IDS.includes(state.tab) ? state.tab : TAB_IDS[0];
      const queued = Array.isArray(state.pending) ? state.pending.filter((t) => t !== tab) : [];
      return { state: { failed: null, pending: [tab, ...queued] } };
    },
    async tick({ state, route }) {
      if (searchHere && route && route.name === "results") {
        const rp = Array.isArray(state.rpending) ? state.rpending : [];
        if (rp.length === 0) return null;
        const batch = rp.slice(0, SOURCES_PER_TICK);
        const order = Array.isArray(state.rorder) ? state.rorder : [];
        let answers = [];
        try {
          answers = await searchHere.searchIn(String(state.rq || ""), batch);
        } catch (e) {
          log("results", (e && e.code || "error") + " " + String(e && e.message || "").slice(0, 200));
        }
        for (const repo of batch) {
          const a = (Array.isArray(answers) ? answers : []).find((x) => x && x.repo === repo);
          found.set(repo, asFound(a, order.indexOf(repo)));
        }
        return { state: { rpending: rp.slice(SOURCES_PER_TICK) } };
      }
      const pending = Array.isArray(state.pending) ? state.pending : [];
      if (pending.length === 0) return null;
      const [next, ...rest] = pending;
      const failed = { ...state.failed || {} };
      if (next.startsWith("meta:")) {
        const tab = next.slice(5);
        const m = memo2.get(tab);
        if (!m) return { state: { pending: rest } };
        const ask = (x) => ({ id: x.id, title: x.title, kind: x.kind, ...x.year !== void 0 ? { year: x.year } : {} });
        const noOwnSlides = m.data.slides.length === 0;
        const cards = [...m.data.slides.map(ask), ...m.data.rails.flatMap((r) => r.items.slice(0, noOwnSlides ? MAX_SLIDES * 3 : 6).map(ask))].filter((c) => !meta.asked(c.id)).slice(0, META_TICK_CARDS);
        const count = await meta.fill(cards, META_TICK_MS);
        const ticks = (metaTicks.get(tab) || 0) + 1;
        metaTicks.set(tab, ticks);
        const again = noOwnSlides && count > 0 && ticks < MAX_META_TICKS && slidesFromMeta(m.data.rails).length < MAX_SLIDES && cards.some((c) => !meta.asked(c.id));
        return { state: { pending: again ? [next, ...rest] : rest } };
      }
      if (cutShort() === next) {
        log("tab", next, "cut short by Kino last time");
        failed[next] = true;
        return { state: { pending: rest, failed } };
      }
      try {
        const ok = await load(next);
        if (!ok) failed[next] = true;
        else delete failed[next];
        if (ok && meta.usable()) rest.unshift("meta:" + next);
      } catch (e) {
        log("tab", e && e.code || "error");
        failed[next] = true;
      }
      return { state: { pending: rest, failed } };
    },
    // The words go to Kino's own search, with this plugin as the source; the bar is put back as it was, locally.
    // The search button's own event (after its local ops): while searching, the tree declares onBack, so Back closes the box.
    searchOpened() {
      return { state: { searching: true } };
    },
    // The box was closed (its arrow, or Back through onBack, already ran the local ops): the flag and the ops go, so the next
    // tree declares no onBack and draws the bar's defaults.
    searchClosed() {
      return { state: { searching: false, ui: null } };
    },
    async search({ value, state, device }) {
      const typed = value && typeof value === "object" ? value.q : value;
      const raw = typed != null && String(typed).trim() !== "" ? typed : state.inputs && state.inputs.q;
      const q = String(raw == null ? "" : raw).trim().slice(0, Q_MAX);
      if (!q) return null;
      const closed = searchClosedOps(device === "tv" && TAB_IDS.length > 1);
      if (searchHere) {
        let sources = [];
        try {
          sources = await searchHere.sources() || [];
        } catch (e) {
          log("sources", e && e.code || "error");
        }
        const order = sources.map((x) => x.repo).filter((r) => typeof r === "string");
        found.clear();
        return { route: { push: "results" }, ui: closed, state: {
          searching: false,
          ui: null,
          rq: q,
          rorder: order,
          rnames: Object.fromEntries(sources.map((x) => [x.repo, String(x.name || x.repo)])),
          rpending: order
        } };
      }
      return { go: { search: { q } }, ui: closed, state: { searching: false, ui: null } };
    },
    openSettings() {
      return { route: { push: "settings" }, state: { fromBrowse: true } };
    },
    back({ state, route }) {
      if (route && route.name === "settings" && !state.fromBrowse) return { close: true };
      return { route: { pop: true }, state: { fromBrowse: false } };
    }
  };
  async function screenEvent2(ev) {
    const e = ev || {};
    const name2 = e.name != null ? e.name : e.event;
    if (name2 === "tgJoin") return tgHandle(e, kino);
    const ownEvents = page && page.events ? page.events : extras && extras.events ? extras.events : null;
    const own = ownEvents && typeof name2 === "string" && Object.hasOwn(ownEvents, name2) && !Object.hasOwn(events, name2) ? ownEvents[name2] : null;
    if (own) return await own({ ...e, state: e.state || {} }) ?? null;
    const handler = typeof name2 === "string" && name2 !== "openTabs" && name2 !== "openHome" && Object.hasOwn(events, name2) ? events[name2] : null;
    return handler ? await handler({ ...e, state: e.state || {} }) ?? null : null;
  }
  return { screen: screen2, screenEvent: screenEvent2, notePlayed };
}

// src/ui/caps.js
var dp = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 400) : 0;
};
function caps(ctx) {
  const c = ctx && typeof ctx === "object" ? ctx : {};
  const list = Array.isArray(c.caps) ? c.caps : [];
  const i = c.insets && typeof c.insets === "object" ? c.insets : {};
  return {
    immersive: list.includes("immersive"),
    focusDetails: list.includes("focusDetails"),
    searchHere: list.includes("searchHere"),
    focusLogo: list.includes("focusLogo"),
    steadyTimers: list.includes("steadyTimers"),
    insets: { top: dp(i.top), bottom: dp(i.bottom), left: dp(i.left), right: dp(i.right) }
  };
}

// src/ui/art.js
var SCRIM_DOWN = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAABAAAAABACAMAAACz1PXOAAAAilBMVEULChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChAHP+/HAAAALnRSTlMABgwRFx0jKC40OkBFS1FXXWJobnR5f4WLkZacoqits7m/xcrQ1tzi5+3z+f7/wVStEAAAAN5JREFUeNrt1As2QgEABcDbo4SE/EL+Esr+t9c2nHNnFjEJ0GsE1MoA1MoBUCuHQK2MgVqZALVyBNTKFKiVY6BWToBaOQVqZQbUyhlQK3OgVs6BWrkAauUSqJUFUCtXQK1cA7VyA9TKLVArd0CtLIFauQdq5QGolUegVlZArTwBtfIM1MoLUCuvQK28AbXyDtTKB1Arn0CtrIFa+QJqZQPUyjdQKz9ArfwCtbIFamUH1MofUGsIUEsAIABAAIAAAAEAAgAEAAgAEAAgAEAAgAAAAQACAAQACAAQAPCP7AGUwi0VwR7qHwAAAABJRU5ErkJggg==";
var SCRIM_TOP = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAABAAAAABACAMAAACz1PXOAAAAwFBMVEULChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChB35UxOAAAAQHRSTlMABQsQFhsgJisxNjtBRkxRVlxhZ2xxd3yCh4ySl5qcnqGjpaepq62vsbO1t7m7vb/BxMbIyszO0NLU1tja3N7g3FmP2QAAAOpJREFUeNrtwYNhAAAAA7DOtm3b3v7/aoc0Sf6AWvkFauUHqJVvoFa+gFr5BGrlA6iVd6BW3oBaeQVq5QWolWegVp6AWnkEauUBqJV7oFbugFq5BWrlBqiVa6BWroBauQRq5QKolXOgVs6AWjkFauUEqJVjoFaOgFo5BGrlAKiVfaBW9oBa2QVqZQeolW2gVraAWtkEamUDqJV1oFbWgFpZBWplBaiVZaBWloBaWQRqZQGolXmgVuaAWpkFamUGqJVpoFamgFqZBGplAqiVcaBWxoBaGQVqZQSolWGgVoaAWhkEamUAqBWg1z/c3oHSGYPitgAAAABJRU5ErkJggg==";
var SCRIM_RIGHT = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAEACAMAAAA0mIA0AAAAilBMVEULChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChALChAHP+/HAAAALnRSTlMAAQwXISw3QkxXYm13go2Yoq24w83Y2tzd3+Hi5OXn6ers7e/x8vT19/n6/P3/IHZCjAAAAIZJREFUeNrtzFkCgVAAAMCnSLZQ2Sn77v7XcwCfPps5wITP+/V83G/Xy/l0POzrarfdrFfLxXxWFvl0Ms5Gw0G/l3aTTjuOWuFXFP4kEAgEAoFAIBAIBAKBQCAQCAQCgUAgEAgEAoFAIBAIBAKBQCAQCAQCgUAgEAgEAoFAIBAIBAKBoOnBF57SBgp9IujEAAAAAElFTkSuQmCC";
var NUMBERS = [
  ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHoAAADGBAMAAADvf4nZAAAAG1BMVEUAAAB8Ou18Ou18Ou18Ou1gLrZEIn8nFkcLChDJ9LPsAAAACXRSTlMAQIC///////8trPVxAAACc0lEQVR42u3aa1LCMBAH8D48AIM9AKMcwAcHEFnAA1ThADh6AHwcQCXHdpoWaNMm2X+q44yz+cxvNs1uOg3ZKOozkug3x3BCNLsaBNl4THrMRiG6wkQ06oNpBk8+odq4RfWkUPP7xzxk7qeFeVBKqdccDh4XeKX0+MrR4BkRLVQ1vohoii7Z+16rDRGB2VoesA4+gkLPj6F18CmUrXUNq09g1dMidB2rHf/B4yL0c0OrnGgQkK1qbLnLpgvFCK0+iC5CsnVYtpuAQjlmfMoNvVKBup0tRLcKBdGnHdli685ssXVmCc3S3dni6s5C4erWtoa0JVs8bSkUnu7a1nxtzRZHWwuFpe3ZYmh7oXB097Zm6sSRLb8e2wvFrxNXtrw6c2XLqyee0E4d+0I7depecI/OXGXm1WPfxJ3aWaQ+HXsf26MX4TrxLppLp0R3AbrfyeIv9Y+sWpfe9cr3CqpU8wtrydcTc5fs8iW0x9bGhyWgT4wH3xGiE2OLbiAdtQ8SiB43Pjk2oE7rv38hUOtPltVx3qDODme/V8J1XB5aH6pDK6j1kx8PzKhuHNaHsC7nXv7PkMC6/idFgK79QRKkHS+b//VGFi1atGjRokWLFi1atGjRokWLFi1atGjRokX/J20b7QvST+C+pH0Zz+1A06N1vbrldr9F5VVds41ggzQstq5Xid31V16vLo1rohmQSmPZtlCPaWw0y+TIoukHXzTyRUhrbtoInkOPXU79cLe7JaRWqqnvub7ZxXqKdXfU/Empt0cCG2uj5v0oHLrqCtuPS3zz92iF3jc0axzUQz4sL3evQt8xw/Prs8GvvL56vhW/AZveFvYaNvu/AAAAAElFTkSuQmCC", "122:198"],
  ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHoAAADGBAMAAADvf4nZAAAAG1BMVEUAAAB8Ou18Ou18Ou18Ou1gLrZEIn8nFkcLChDJ9LPsAAAACXRSTlMAQIC///////8trPVxAAAEc0lEQVR42u1aa3LiMAwmYQ+QQg6QbnMASnOALjHQA4S2B0gLB6AdDkAex97Jw8QPyZFDO9PZjf4m31j6JEuWrcnkGnEn3yPO7wfGGIuXt541dlZDW1na4Z2QyWKDn0VMlfiWCr5jkNzTwJ3Wu91ul9jB+crP+7KW4vONDm/Bz6eykyIlwuf1b+t9KctnY0DQE3r1T5tTqUpRw2Oz42pXbUpAGvjKBPZRMDf+vkdvBMxX94x6r0tUcqPu0+rrAUeXmYF3p1r6pTRJii8+NxktmB6gS5/M6Fr3GPPWtuyTSvcFQvipF53Dlk9JSzeLB9CuXp8I6GrxP1CYvZQlcXGIsxMJnQO8RTSrK0k03qY9Mar63NM4I4LLQlOdMfZKRZdHRXWXzBnnzZMZ35R0UVSPbBRXVXesFG9Yl/y1tgDXrAeiv7Y26CpaH0WzD1boTDC8MtsKXPksFsyGy8f7ju32mM+4x38x9gQt0FQ+cNenncdD0Ns5r/prgJNzlyIiyNt5d+YAVu9oc0Bvp8KRZQN63EBa1pyU2lPbAUoRHk5awk9ZM3jxlEebD5CWdQcFF1z8yEkPgY9ivQLrW8ZjNdQpl5N2yMA/VtxhgF5C9nCBvFXwWAXQiVwvQkB17jIdnSu1asrABTwYfVbzPcB6iqKlzd+q/qRTE8CcJ2qRBcLx3Dpc83ehVUlX3wocrcVarh8PdI/zcJmqOfGs13c9HvP2J02tVC/Q+l7gaLUWFMBpVN+HhRCqT7JFMXAmwtC+rHoKH2u2CFreBdC5pPplg6Ar1bvMl0CHcMeA9oX9n0LnMQBdilm1bWWa9iGwQjf9CHt+f8NaFxAdC3WwE88S3TQVhobR0Su8GBXzC3iFdEuYvyX4Emt4jOimZceadD3Oc9Wxzo1naBJfe9Dmjv4wHB2huYVyB6LnNQu0IacSxMfzOc3sV6z8UxTXSnBiasVVf6E1tP8WzVS/KZzhZ4degTrUjBpqYK92pgYL2KulxGBxwV6N6jCwvy2oDgO7eirlcH97JlIO97dHGmkwZ/q5yIIzMmnwTUhGIw25E0hpkYbcCTCS2QhnOc1s5B7lSDMbuT1KSN5GOMsZaYsgnKWkrIRwVjBSkCOcZSR/OThnq6s4W4yc/T+ceSNn/x5nm5/F2fnHcxaNnI2cjZyNnOmcwW9KI2cjZyNnBs4AUQeMDJyBckvljPUOGBk4wyQgcYZJ3MvZOyw7WXeX2T1/y0M2vu07cA1fmDnreQCP7WcduHxcaA/tRgYuiz8OGRmQLy5cy5EB+dJkOkDx7p7Kh9/OCYMDC+QhlyDtpWY0xOzL3X1kO3AgvVlYzll8Dbp9qxnmsAZ97YzotZpfw9pAj7X+DodFS3v97g/ZoPUWfWwer7bDdkkAv20Tk4s3YKBIeSyOhqh+eSz2iVNzcGF37fN5Xdi9blrQLr18CC+fU2R4B5VPsQY377h7qu3Fm/zoOmf2EigDtVay0oZ5LUQe73WvAU8mro3yK/3wObt7oMny5ovm46/LqX8B2uy51b0NBmsAAAAASUVORK5CYII=", "122:198"],
  ["data:image/png;base64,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", "122:198"],
  ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHoAAADGBAMAAADvf4nZAAAAG1BMVEUAAAB8Ou18Ou18Ou18Ou1gLrZEIn8nFkcLChDJ9LPsAAAACXRSTlMAQIC///////8trPVxAAAD50lEQVR42u2aW1bbQAyGkzgLSNssIBQvgIsXQIgCLMBcFhAoCzA0CyjOLLvHNo4vkUa/xvSlJ/PUh35n5h/9UoRHo9GQNRn98zU+TYhWJ4HnS6hc17MBMNHKjo/3MNG1mZ5Ta51Zz11S64fnNOTscQH9cs65t+JfS5vqAnl1rsZXZtWP7nNlVuUJ0U0Nu11qu/ZJc+56cwM9JVo3sNsR0cJ047ct2m2IrnC6e3DnPizCC9lt2OWWmE3bN14uy7XFRE9dekM0Mxht26Uz/NKjbryM9LwXL+fcH9yryYFsA83INtCMbAPNyDbQSc+mJvrApib60KYWOia6C6eJkQ3TEyZeOD3nZMM0Y1Oc5myK0xErG6U5m+I0LxukBdkgHbHxQmnWpjDN2hSl2eyE6akgG6Ml2RgtyYZoPjtRWrApSAs2xWjJphgdibIRWpaN0LJsgPbIBmgpOzFatClEizZFaDE7IXrqka3TsRwvnR77ZKu0x6YA7bEpQCc+2Rrts6lO+2VrtF+2Rie+eGm016Yq7bWpSvuyU6fJL9tPa7L9tCbbT3uzU6MVmyq0YlOFVmyq0Ikm20frsn20LttH67J9tJKdfpq16StKszaFaS47c5jmsjNDabbF26A09wfYjlCas+kHSrM2zVCatWmK0pxNd4TSvGyQZmVvUJpt8VKUZm1KKE385xGMZrNzg9JsdhJKS7Ixms1OlJ7wNgVpwaYgLdgUo4XsBGkhOymBaEn2HKIF2St274tvWHbyuvuPNpFkU4HuPnyINpXoDi5lp0y3vsGL2emhm2/RaovXC+VzZ3O1xeuv99bmY9Jbht56azYHeh32VmZor+O4eJ6BLR6/+RJs8Zj18flwMgmQXWXgrIr2rZ0ujr6oLu0pgM6q96Y4RHYpfFldeQBcxGxZJtg6hN5VbgukXRUyW4J16aHv30NPPuTWAiPW0NvweMfmylKXx6vK53dhWXKmfMnzrLTKsUlQdcjrh9GgypTVRTUOOHpRWq7qimy+9bf9z0FRFtdb89ar1tu+6ezFC/6+ASlHGm62Nrh5TC5nGuj+hVu9G8lfXu7L/33eHWoQlvD73X5D/2GmOw/Rp0b6vFthTk30wZjN90uYvgDf7qdKpzmsph7pI32kj/SR/j9o9bfkKXgSi6ENU2BFO3UXPL9WdDS3Bw0mTI/7rf/ONLDY72Fz07Bk/6NCZpoS7f9ln5rGPKPu0XMyXFrVyT124mUaUI3bm+fW4dio1QGX/enCZPVinvihgjf2meJyoPjmt3PvKZm37gwzB4wzR216YU7yuIHPA2pEPATeN9CBA+ij8c/Ly5PZV9e9YTX1L3BFm7pGbht/AAAAAElFTkSuQmCC", "122:198"],
  ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHoAAADGBAMAAADvf4nZAAAAG1BMVEUAAAB8Ou18Ou18Ou18Ou1gLrZEIn8nFkcLChDJ9LPsAAAACXRSTlMAQIC///////8trPVxAAAFHElEQVR42uVa7XniMAwmpQPAlQEozQBcywCFCNoB0pYBAscAlGaAkmTsezBfiSTbkuHufpz/wvtIcmzp1Su3Wpesm/8UjVfUdS8n9gE8K7m3hzEC/5p0LJYlYIAJj5aBAcYcuAfS1Wf8Nj+8Ld0rtfhuTP+qfOuTNW5Mr6pKBCfG2wDwUUlWBgD4q8UAUxG4KgBgSB2fy9A748j1GwAQgo3xJvoW4EWKrlK867HcceP6EJ/SXIze4tMq3vFD4BO05TM5ugRI0JbLN62qLkOnzU/WBnj9a+jsyrbn4ejbv4lGX0yHxmdNh8bnvCfLaYe1BngOR+P7rUIXOC2q0Guc12JFcigBha1CZ8CktVz+uXBClqM3QItBTLL5F7s2C0M/aOFnorOt4SXoScuLTu20qUPRUymagpliYEM/MoSLRQ/oumfJGodOxPSUokGOZsqYCH0Nhs3anoSjSwWallAZ+t/3JdTzwkLDLejXcHQ7EH2NuKntLc7ZbvQ8HH0biL5G3KztYTj6W4GmBViGvkbcrO1+OHoN0O8OHp4sOdhTgNe1AvB0fwna3rHL0AD3KnQmFQxY6kDLd2L9Bmzxf1t+VdXXZvFmL7029KLWx5cLN5yim9tQpG61w9cJLhxwQR9ZGPjPQPQB3g9E79WOSSh6Dx9KyreVHSfB6DLlNk7cfZud64SizdUbewuwq6vAxhW9O2NcgTYb1wlFm7ZkGIze0d9J4J4fjHfC1Ra4SOlZ4+OqUpkKfFFjbQONm/dXletYMFEEXiLXI1C5niHXRyqVaosOzE7IzVWud5CkOVPteh+r3yrl4RkLwbPgwI1xLPeUm10ZtQROVOgpk7+nv6R6bEPELo8E4F0QuNn2+lc7s4cPQeDmm8+abh/WnLtniUO9L+qUZcqmCJTW787w4jCY6Q5GvO8ZLcbmn+/5kaiYihXFwJ3iNa2mbVYYibnIv5nOI+ZUlYiLfMv0a7VJUY1e9Zg7UHA04jSlqjPDiLn9Jass7DcJsdIe4zr9ZGZ1B0+DLh1o5PSkd4S9w4jueiZvPXo08LW85WIytqJhi+gkR9Pm0kKnQdNCp5EWemTTNejbS2UNKgZpJBVOSrruDPqPiGAC8e/Hk7Xf9aKPeYVtOH3oc1LiWj6Gizbijp0Dbo/4d+dSuDkhqkRZdze/frP47pbQesd6sy8jY9UtiWqz70+u6aI3tHa/G+PrjNf27dmhMb4uCfu3ZKYhO75ek8alTQ/LOSuilFkS15mMfEbjHzOGjs1pPu+fflzhxsVXibJTdPhH7DpXBU9jyYj8iFwHVwWmV2DbYP93zurPXoHzefMwD2YInNUOu431DK3DUMPXHs8Xn2NcffsoNfOwvTN14NBypsmOcessd+V6N8CPzqUMu802Yyd2/+Fm9zeWhkbWWUTWLtTV1XRq51jeCJLGItbN7U3Y4/oNnKnQjYaqrXhYQx/XaB71MP1UrHskkjWZns71y5SDb8zs44uUJo3oQd9SKZ9SJbTEzuR7NmbawJX0Y3OyptB4ytGiWGh8y7IiqeKS8uNlmfFPy4tDkXFOjXVUHCbRTmz835ehCqvpvfGZb8v40cHR+ItHEkxcPZtr3z9tY4c6R8+1U4eG79PcDnZ37IamT1e6aQtuET74JzXeHurQnrw3vd+kIvAhdIDpMhdPuBpd2YlvLPOq/NosFyAHW98VJ0KBhH1ZLAW3Wi36JPpR0/P+GHmf47jxD6Ng7ElxGnS7Qdg//0rkN3gCwtjrUSyOAAAAAElFTkSuQmCC", "122:198"],
  ["data:image/png;base64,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", "122:198"],
  ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHoAAADGBAMAAADvf4nZAAAAG1BMVEUAAAB8Ou18Ou18Ou18Ou1gLrZEIn8nFkcLChDJ9LPsAAAACXRSTlMAQIC///////8trPVxAAACLElEQVR42u2aXVLCMBRGg7AAZFgAYBeAyAKEfhUXwCgLQGEBjHYBYLNsJ00rqfQn93bUB+/33DNJTm6SPlyl2uTqn9JOrn1Twg7m8E04/sZ2AlAyK9I0GLh14SGomTriQU+/OO/o1TMva/P5ojD0s/ZOsnUHD2iw1np7HrwD4IEE62QNhJbuAtjTaH0CMMonThxaa73Op84YWusjsMyMR2RYJwCyZdMnnk59ZKt0w6APtloDzrJT6/dKqTkQM+gPK30OMGCjbZluWPT7tLa1ytuwMx39Cd3eGnPHsv3m19qidZ33gBWD3tozxjvf5oT2s0txz1Ee5vfaiqM8vZnMwuln9JTfildglPrh6yE0b8mGpzx7DrBjKVe2WIGn3XtNqpTng9fmoUq514/Hqkp5+ow2/TBtKpX74PtK5Ra/qaXjauUZP5hU5PIYucqbfmUblNen26C8PsMm5bUJGpXXZe6hvDIdUS7KRbkoF+WiXJSLclEuykW5KBflolyUi3JRLspFuSgX5aJclItyUS7KRbkoP6fXSvmwlfIS2l+52e6YrbyEJigvoQnKS2iC8hJrBOUlR4yg3FTLI1v5ZaVSlF+26RwJytMWwPibtKk/HRS1JSAoT6VHxVrxl2bbdPYlTY3+F1tUaKicUuih0zBqVg0K7Darmk5Q2sSzPpunWCdv62IHrf/gXyEOXWwQDvtU2u0RGpFhp8lnrBjJmnzCkeLlenI3G6sfTrvu9U+nZ59JxlcgsQAAAABJRU5ErkJggg==", "122:198"],
  ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHoAAADGBAMAAADvf4nZAAAAG1BMVEUAAAB8Ou18Ou18Ou18Ou1gLrZEIn8nFkcLChDJ9LPsAAAACXRSTlMAQIC///////8trPVxAAAFSUlEQVR42uVa63niOhDlVQCwFACJCyCBAi5Yhi3ASSgACAVwEwoAW2Xfzw/A9pyRRmizf65+hhzmKc2ZYVotn9P5n6LNZzAYPIp8mqnszJ76ztj2XN3PqyN+qGonnLgIDlTzvD6m9fUs+67gt/1+/3aDy9Cl2u8nXZzvXfGHFzk4Ouj7+Yql8F+FYF07aSF+bM3c/N8+dfP8mwfO5rncYx9aY/jCDO5yYK23dt0z0SsI1mlsC1vmsuikGbhFeJ4nB82di1n4SCm11vzJTJ+yojPVTgZ0kkXN5HCT6EL4mHd4dDKiEz7mWZpttLYK73M+iyzgXPiUU3xtQ2fCl5ziByv6wqgeCBQvEu4fHOyNHZ2pHuJgnwToBKo+Yi9X48TI63OZ4lofQcK0hYrnqocgXpEInHu9T81ey9CZ16c02hshGhguNjtPt/BRs5HhPbnZecTHTadtxOhj020BvF9fcb0a3g1fNDPthIsP+NakeceR0y5l2T8At4WNPF0h5+SHfqKUagRsjfWGwuN6yLpK/UaiwxkUvq2HDAQsKYpWXtpO5pCBgB3LjEKv/Ln+tgX0++NrUAOqelIP+FwpNpm7NJoEHdFgL9nrl9bThX79+f719Opb0ZWg9Gg468lGHVNJiC5NpRoaJGolGTvoUxs6rHwaUc1MaV7zC4/+Ax2VRTbNpe1fk23xGvS5Hzo0fBpb4h3LswXnuTRTAbry+Izc71jlhs7Js9VA03y484u29XWg6OySTYbPs9fJyPoygVdxW+lg1+YyOKIv8rmCPphf5B59s9M7OLIUcBDSiuroo379mqwQIS3OSZvSHD4+Wu/2nyedfu0+QAUOm4RLTFua4WaYh4GpLgSshznnZnswAuVfTlS7Um4PiEdxFRzMVrQ1kBp+oS1ZIDf8SHsqB8Nj2ge7dRakIiip4RfUiQZShr5FrWRPqHoK2/+OUPUL10mK0VPkNXEfukQtsNjnRPVAnC0pnXtIe/cyU8PHevfrHRs3r5jT/V48Euw78X8k0XC6BS5taJ7qi0cuGLpmHSfFmz10z03xxvMSuPTP5GlzNLtuuKvZ9bet55JoxPDApYgRw3Ed2b1/ZvcGlv+K4biG5e13VMz9N5pv/xFpqVIm6NOb2xBhqpE9NBO/0SbQKVYIE0ObjlenA6LYEA0sv7EPQFIzq8P28HmmZk+TAbL8RlUBQb7U7v8vkMnXiQ1ievWJbRtMea8hAwFLG9UGTZjLkIGAJXSYg6YafRywIxhibXDIADcndA7MLM/F/4BwkzrXhU0TRqekUIGLdCnShSZLQkeelEOz6AvlNZRDJze0beqIuslSQTgXGFNq8VuO7kunA3NzZ29Bq59Hs7MF21zAhPadt/hq7uO1uSfaL1t8MtXvlnjfUI/Xwe9l8nsV/V5kv2rgV4n8qqBfBfar/izzqAabZx4c61lWli941sMyrpf7tgrPuHi2F04GT3ML2/NjmgaWy3G96kXCDHtrYKnV1gKz+/T6+9i7md1znUVB0T8tnQXb1aTf+2/7xMaro/Ls5vw6Sb8u1q+D9uze/SYHflMLv4mJ57TGb1LkN6XynJD5Tec8J4MdmfD8xenjjbuNKFMWzCZVJHE4XmiSCD+yy1QdJdrEYnapcuErq8teTBtoH+Z7zW+g5TE3wPP3fWrZ0DyYwEvbwiHjucS+Lhmw8ESyqhkwm5Y70ZZpuZy6qotPYuGKaqesuxXx5YaofcmzAldv5a9r1+3YULRbO1TwhGNZf9fx2epttVrPBOyykNwUv3Rdph7ObtjZ5JH+dpD/itxv/dTx67//A4PQhxCh1koOAAAAAElFTkSuQmCC", "122:198"],
  ["data:image/png;base64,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", "122:198"],
  ["data:image/png;base64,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", "240:198"]
];

// src/ui/brand.js
var scrimDown = () => SCRIM_DOWN;
var scrimTop = () => SCRIM_TOP;
var scrimRight = () => SCRIM_RIGHT;
var numberArt = (n) => {
  const a = NUMBERS[Math.trunc(Number(n)) - 1];
  return a ? { url: a[0], aspect: a[1] } : null;
};

// src/ui/logo.js
var LOGO = "data:image/png;base64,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";

// src/ui/shell.js
var PILL_TOP = 8;
var PILL_H = 48;
var SEARCH_RIGHT = 56;
var TV_RIGHT = 96;
var SIZES = [16, 24, 32, 40, 48, 64, 80, 96, 120, 160, 200, 240, 320, 400, 480, 560, 640];
var SPACES = [0, 4, 8, 12, 16, 24, 32, 48];
var snap = (n) => SIZES.find((x) => x >= n) || SIZES[SIZES.length - 1];
var sp = (n) => {
  const v = SPACES.find((x) => x >= n);
  return v === void 0 ? SPACES[SPACES.length - 1] : v;
};
var SECTIONS = [
  { id: "home", label: "Inicio", labelEn: "Home" },
  { id: "kind.m", label: "Pel\xEDculas", labelEn: "Movies" },
  { id: "kind.s", label: "Series", labelEn: "Series" }
];
var NAV_RE = /^nav\.(home|menu|kind\.[ms])$/;
var navSection = (name) => {
  const m = typeof name === "string" ? NAV_RE.exec(name) : null;
  return m ? m[1] : null;
};
var isSection = (id) => id === "menu" || SECTIONS.some((s) => s.id === id);
var searchGo = (c) => c.searchHere ? { go: { search: { q: "" } } } : { go: { searchScreen: true } };
var twin2 = (es, en, k = "labelText") => ({ [k]: es, [k + "En"]: en });
var mark = () => ({ type: "Image", key: "wordmark", url: LOGO, aspect: "1:1", fit: "contain", h: 40, w: 40, alt: "NOVA", altEn: "NOVA" });
var textMark = () => ({ type: "Text", key: "tvWordmark", style: "h5", bold: true, color: "primary", text: "NOVA", textEn: "NOVA" });
var iconButton2 = (key, icon, es, en, onPressed) => ({ type: "IconButton", key, icon, ...twin2(es, en), ...twin2(es, en, "tooltip"), onPressed });
function pill(top, left) {
  return {
    type: "Row",
    key: "menuPill",
    gap: 4,
    crossAxisAlignment: "center",
    padding: { top: 0, bottom: 0, start: 8, end: 8 },
    h: PILL_H,
    radius: "full",
    background: "surface",
    onTap: "nav.menu",
    ...twin2("Men\xFA", "Menu", "tooltip"),
    positioned: { top, left },
    children: [mark()]
  };
}
function searchHolder(top, right, SEARCH) {
  return {
    type: "Stack",
    key: "searchHolder",
    w: PILL_H,
    h: PILL_H,
    radius: "full",
    background: "surface",
    positioned: { top, right },
    children: [iconButton2("searchButton", "search", "Buscar", "Search", SEARCH)]
  };
}
var refreshButton = () => iconButton2("refreshButton", "refresh", "Recargar", "Reload", "refreshHome");
function refreshHolder(top, right) {
  return {
    type: "Stack",
    key: "refreshHolder",
    w: PILL_H,
    h: PILL_H,
    radius: "full",
    background: "surface",
    positioned: { top, right },
    children: [refreshButton()]
  };
}
function tvNav(section2, SEARCH) {
  const s = (id) => SECTIONS.find((x) => x.id === id);
  const tab = (id) => ({ value: id, ...twin2(s(id).label, s(id).labelEn, "label") });
  const tabs = ["home", "kind.m", "kind.s"].map(tab).concat({ value: "menu", label: "M\xE1s", labelEn: "More" });
  const value = tabs.some((t) => t.value === section2) ? { value: section2 } : {};
  return { type: "Row", key: "tvNav", gap: 8, crossAxisAlignment: "center", children: [
    textMark(),
    { type: "tabs", key: "tvTabs", flex: 1, divider: false, onChange: "nav", tabs, ...value },
    iconButton2("nav-search", "search", "Buscar", "Search", SEARCH),
    iconButton2("nav-refresh", "refresh", "Recargar", "Reload", "refreshHome")
  ] };
}
function shell(ctx, { section: section2 = "home", body, root = {}, inset = true, back = [], leading } = {}) {
  const c = caps(ctx);
  const SEARCH = searchGo(c);
  const tv = ctx && ctx.device === "tv";
  const nodes = Array.isArray(body) ? body : [body];
  const { insets } = c;
  const top = insets.top + PILL_TOP;
  const fill2 = { top: 0, left: 0, right: 0, bottom: 0 };
  if (c.immersive || tv && !inset) {
    const head = tv ? PILL_TOP + 56 : top + PILL_H + PILL_TOP;
    const content = inset ? [{ type: "Column", key: "cineBody", positioned: fill2, children: [
      { type: "Spacer", key: "cineTop", h: snap(head) },
      { type: "Column", key: "cineContent", flex: 1, padding: { start: sp(insets.left), end: sp(insets.right), bottom: sp(insets.bottom) }, children: nodes }
    ] }] : nodes;
    const floating = tv ? [{ ...tvNav(section2, SEARCH), positioned: { top: PILL_TOP + insets.top, left: 48 + insets.left, right: TV_RIGHT + insets.right } }] : [pill(top, insets.left + 12), refreshHolder(top, insets.right + SEARCH_RIGHT + PILL_H + 8), searchHolder(top, insets.right + SEARCH_RIGHT, SEARCH)];
    const topScrim = tv ? [{ type: "Image", key: "tvScrimTop", url: scrimTop(), fit: "cover", alt: "", altEn: "", h: snap(140 + insets.top), positioned: { top: 0, left: 0, right: 0, height: snap(140 + insets.top) } }] : [];
    return { type: "Scaffold", ...c.immersive ? { immersive: true } : {}, ...root, body: { type: "Stack", key: "cine", children: [...back, ...topScrim, ...content, ...floating] } };
  }
  if (tv) {
    return { type: "Scaffold", ...root, body: { type: "Column", key: "cine", children: [tvNav(section2, SEARCH), { type: "Column", key: "cineContent", flex: 1, children: nodes }] } };
  }
  const appBar = {
    type: "AppBar",
    mergeWithKinoBar: true,
    dense: true,
    divider: false,
    leading: { type: "IconButton", key: "close", icon: "arrow_back", ...twin2("Atr\xE1s", "Back"), onPressed: leading || root.onBack || { go: { close: true } } },
    title: mark(),
    actions: [iconButton2("menuButton", "list", "Men\xFA", "Menu", "nav.menu"), refreshButton(), iconButton2("searchButton", "search", "Buscar", "Search", SEARCH)]
  };
  return { type: "Scaffold", ...root, appBar, body: { type: "Column", key: "cine", children: nodes } };
}

// src/ui/hero.js
var MAX_HERO = 5;
var HERO_H = 480;
var KIND_NAME = { movie: ["Pel\xEDcula", "Movie"], series: ["Serie", "Series"] };
function lineOf(data, c) {
  const [kes, ken] = KIND_NAME[c.kind] || KIND_NAME.movie;
  const g = data && data.genre && data.genre[c.id] ? data.genre[c.id] : "";
  return {
    g,
    sub: [kes, c.year, g || null].filter(Boolean).join(" \xB7 "),
    subEn: [ken, c.year, g || null].filter(Boolean).join(" \xB7 "),
    text: data && data.overview && data.overview[c.id] ? data.overview[c.id] : ""
  };
}
function trendingOf(data) {
  const row = data && Array.isArray(data.rows) ? data.rows.find((r) => r.id === "top10") : null;
  return row ? row.items : [];
}
function heroSlides(data, kind) {
  const withPic = (l) => l.filter((c) => c && c.backdrop);
  let list = withPic(trendingOf(data));
  const curated = list.length > 0;
  if (!curated) list = withPic((data && Array.isArray(data.fresh) ? data.fresh : []).filter((c) => !(kind === "m" && c.kind !== "movie") && !(kind === "s" && c.kind !== "series")));
  return list.slice(0, MAX_HERO).map((c, i) => ({
    id: c.id,
    ref: c.ref,
    kind: c.kind,
    title: c.title,
    backdrop: c.backdrop,
    ...lineOf(data, c),
    tag: curated ? `TENDENCIA #${i + 1}` : "NUEVO",
    tagEn: curated ? `TRENDING #${i + 1}` : "NEW"
  }));
}
var twin3 = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });
var titleGo = (s) => ({ ref: s.ref, kind: s.kind, id: s.id, title: s.title });
function watchAction(s) {
  return { go: { play: titleGo(s) } };
}
var FILL = { top: 0, left: 0, right: 0, bottom: 0 };
function slide(s, c) {
  const pad = (side) => 20 + c.insets[side];
  return { type: "Stack", key: "slide-" + s.id, h: HERO_H, onTap: { go: { title: titleGo(s) } }, children: [
    { type: "Image", key: "slideImage-" + s.id, url: s.backdrop, fit: "cover", h: HERO_H, alt: s.title, altEn: s.title, positioned: FILL },
    { type: "Image", key: "scrim-" + s.id, url: scrimDown(), fit: "cover", h: 240, alt: "", altEn: "", positioned: { left: 0, right: 0, bottom: 0, height: 240 } },
    { type: "Column", key: "slideText-" + s.id, gap: 12, positioned: { left: pad("left"), right: pad("right"), bottom: 16 }, children: [
      { type: "Row", key: "slideTagBox-" + s.id, alignSelf: "start", padding: { x: 8, y: 4 }, radius: "small", background: "primary", children: [
        { type: "Text", key: "slideTag-" + s.id, style: "label", bold: true, ...twin3(s.tag, s.tagEn) }
      ] },
      { type: "Text", key: "slideTitle-" + s.id, style: "h1", bold: true, maxLines: 2, text: s.title, textEn: s.title },
      { type: "Text", key: "slideSub-" + s.id, style: "caption", color: "muted", maxLines: 1, text: s.sub, textEn: s.subEn },
      ...s.text ? [{ type: "Text", key: "slideText2-" + s.id, style: "caption", color: "muted", maxLines: 2, text: s.text, textEn: s.text }] : [],
      { type: "Row", key: "slideButtons-" + s.id, gap: 8, crossAxisAlignment: "center", children: [
        { type: "ElevatedButton", key: "watch-" + s.id, flex: 1, icon: "play", ...twin3("Ver ahora", "Watch now", "labelText"), onPressed: watchAction(s) },
        { type: "TextButton", key: "info-" + s.id, ...twin3("M\xE1s info", "More info", "labelText"), onPressed: { go: { title: titleGo(s) } } }
      ] }
    ] }
  ] };
}
function heroView(ctx, slides) {
  const c = caps(ctx);
  const nodes = slides.map((s) => slide(s, c));
  return nodes.length === 1 ? nodes[0] : { type: "PageView", key: "hero" + nodes.length, autoPlayMs: 6e3, h: HERO_H, children: nodes };
}
var heroSkeleton2 = () => ({ type: "Skeleton", key: "heroSkeleton", shape: "block", height: HERO_H });

// src/ui/rows.js
var TOP_N = 10;
var TOP_MIN = 5;
var MOODS = [["row:movies", "Pel\xEDculas", "Movies"], ["row:series-popular", "Series populares", "Popular series"], ["row:series-recent", "Series recientes", "Recent series"]];
var MOOD_ROLES = ["primaryContainer", "surfaceVariant", "primaryContainer"];
var twin4 = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });
var slug = (id) => String(id).replace(/[^A-Za-z0-9_-]/g, "_");
var heading = (key, es, en) => ({ type: "Text", key, style: "h5", bold: true, ...twin4(es, en) });
function top10(data) {
  const items = trendingOf(data);
  return items.length >= TOP_MIN ? items.slice(0, TOP_N) : [];
}
var moodTiles = () => MOODS.map(([slug2, label, labelEn]) => ({ label, labelEn, ref: slug2 }));
var railItems = (items, wide = false) => items;
function railNode(row, { wide = false, focus } = {}) {
  const items = railItems(row.items, wide);
  const key = "rail-" + slug(row.id);
  const titleEn = row.titleEn || row.title;
  if (!focus) return { type: "titleRail", key, title: row.title, titleEn, ...row.ref ? { ref: row.ref } : {}, items };
  const ART = "https://raw.githubusercontent.com/xuper-plugin/kino-plugin-nova/main/assets/";
  const more = row.ref ? [{
    type: "titleCard",
    key: key + "-more",
    size: wide ? "large" : "medium",
    onTap: { go: { browse: { ref: row.ref, title: row.title, titleEn } } },
    item: { id: key + "-more", ref: key + "-more", title: "Ver m\xE1s", kind: "movie", poster: ART + "more-poster.png", backdrop: ART + "more-backdrop.png" }
  }] : [];
  return { type: "Column", key, gap: 8, children: [
    { type: "Text", key: key + "-title", style: "h5", bold: true, ...twin4(row.title, titleEn) },
    { type: "SingleChildScrollView", key: key + "-row", direction: "horizontal", gap: 12, children: [
      ...items.map((it, i) => ({ type: "titleCard", key: `${key}-${it.id}`, item: it, size: wide ? "large" : "medium", focusData: focus(row.items[i]) })),
      ...more
    ] }
  ] };
}
var titleGo2 = (c) => ({ ref: c.ref, kind: c.kind, id: c.id, title: c.title });
function top10Node(items, { h = 160, focus } = {}) {
  const numH = snap(h * 0.75);
  const posterW = Math.round(h * 2 / 3);
  const cell = (c, i) => {
    const art = numberArt(i + 1);
    const numW = art ? Math.round(numH * art.aspect.split(":")[0] / art.aspect.split(":")[1]) : numH;
    const lap = Math.round(numW * 0.45);
    const num = art ? { type: "Image", key: "topN-" + c.id, url: art.url, aspect: art.aspect, fit: "contain", h: numH, w: snap(numW), alt: String(i + 1), altEn: String(i + 1), positioned: { left: 0, bottom: 0 } } : { type: "Text", key: "topN-" + c.id, style: "hero", bold: true, color: "muted", text: String(i + 1), textEn: String(i + 1), positioned: { left: 0, bottom: 0 } };
    const poster = c.poster || c.backdrop ? [{ type: "Image", key: "topPoster-" + c.id, url: c.poster || c.backdrop, aspect: "2:3", fit: "cover", h, w: snap(posterW), radius: "medium", alt: c.title, altEn: c.title, positioned: { left: numW - lap, top: 0 } }] : [];
    return { type: "Stack", key: "top-" + c.id, w: snap(numW - lap + posterW), h, onTap: { go: { title: titleGo2(c) } }, ...focus ? { focusData: focus(c) } : {}, children: [...poster, num] };
  };
  return { type: "Column", key: "top10", gap: 8, children: [
    heading("top10Title", "Top 10 de la semana", "This week's Top 10"),
    { type: "SingleChildScrollView", key: "top10Row", direction: "horizontal", gap: 16, children: items.map(cell) }
  ] };
}
function moodsNode({ row = false } = {}) {
  const tile = (m, i) => ({
    type: "Column",
    key: "mood-" + slug(m.ref),
    ...row ? { w: 160 } : { fill: true },
    h: 80,
    radius: "medium",
    background: MOOD_ROLES[i % MOOD_ROLES.length],
    align: "center",
    justify: "center",
    onTap: { go: { browse: { ref: m.ref, title: m.label, titleEn: m.labelEn } } },
    children: [{ type: "Text", key: "moodLabel-" + slug(m.ref), style: "h5", bold: true, textAlign: "center", ...twin4(m.label, m.labelEn) }]
  });
  return { type: "Column", key: "moods", gap: 8, children: [
    heading("moodsTitle", "Explora", "Explore"),
    row ? { type: "SingleChildScrollView", key: "moodsRow", direction: "horizontal", gap: 8, children: moodTiles().map(tile) } : { type: "GridView", key: "moodsGrid", columns: 2, gap: 8, children: moodTiles().map(tile) }
  ] };
}
function homeRows(data, kind, { focus, topH, moodsRow = false } = {}) {
  const rows = data && Array.isArray(data.rows) ? data.rows : [];
  const out = [];
  const top = top10(data);
  if (top.length) out.push(top10Node(top, { ...topH ? { h: topH } : {}, focus }));
  const rest = rows.filter((r) => r.id !== "top10" && r.items.length);
  if (rest.length) out.push(railNode(rest[0], { focus }));
  if (!(data && data.noMoods)) out.push(moodsNode({ row: moodsRow }));
  for (const r of rest.slice(1)) out.push(railNode(r, { focus }));
  return out;
}

// src/ui/home.js
var HOME_TICK = "homeTick";
var HOME_RETRY = "homeRetry";
var LOAD_MS = 1e3;
var gen = (state) => {
  const n = Math.trunc(Number(state && state.homeGen));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
var homeTickEvent = (state) => gen(state) > 0 ? `${HOME_TICK}.${gen(state)}` : HOME_TICK;
var isHomeTick = (name) => /^homeTick(\.\d+)?$/.test(String(name));
var nextHomeGen = (state) => gen(state) + 1;
var loadRoot = (state, waiting = false) => state && state.homeLoad || waiting ? { every: { ms: LOAD_MS, event: homeTickEvent(state) } } : {};
var railSkeleton2 = (n) => ({ type: "Column", key: "skel" + n, gap: 8, children: [
  { type: "Skeleton", key: `skelT${n}`, shape: "line", width: 120 },
  { type: "Row", key: `skelR${n}`, gap: 12, children: [1, 2, 3].map((i) => ({ type: "Skeleton", key: `sk${n}c${i}`, shape: "card", flex: 1 })) }
] });
var sectionRoot = (state, section2, waiting = false) => ({ ...loadRoot(state, waiting), ...section2 === "home" ? {} : { onBack: "nav.home" } });
var sectionTabs = (section2) => ({ type: "Row", key: "sectionTabs", gap: 8, children: SECTIONS.map((s) => ({
  type: section2 === s.id ? "ElevatedButton" : "TextButton",
  key: "tab-" + s.id,
  labelText: s.label,
  labelTextEn: s.labelEn,
  flex: 1,
  onPressed: "nav." + s.id
})) });
function homeView(ctx, data, { section: section2 = "home", kind } = {}) {
  const c = caps(ctx);
  const state = ctx && ctx.state || {};
  const side = { top: 0, bottom: 0, start: sp(16 + c.insets.left), end: sp(16 + c.insets.right) };
  const slides = data ? heroSlides(data, kind) : [];
  const failed = !data && state.homeFailed === true;
  const head = slides.length ? heroView(ctx, slides) : data || failed ? { type: "Spacer", key: "heroGap", h: snap(c.insets.top + 56) } : heroSkeleton2();
  const rows = [...data ? homeRows(data, kind) : failed ? [{
    type: "MaterialBanner",
    key: "loadFailed",
    role: "error",
    text: "No pudimos cargar el cat\xE1logo.",
    textEn: "We could not load the catalog.",
    action: { label: "Reintentar", labelEn: "Retry", onTap: HOME_RETRY }
  }] : [railSkeleton2(1), railSkeleton2(2)]];
  if (!(ctx && ctx.device === "tv")) {
    const i = rows.findIndex((r) => r.key === "top10");
    rows.splice(i < 0 ? 0 : i, 0, sectionTabs(section2));
  }
  const body = { type: "SingleChildScrollView", key: "home-scroll", ...c.immersive || ctx && ctx.device === "tv" ? { positioned: { top: 0, left: 0, right: 0, bottom: 0 } } : { flex: 1 }, children: [
    head,
    { type: "Column", key: "homeRows", gap: 24, padding: side, crossAxisAlignment: "stretch", children: rows },
    { type: "Spacer", key: "homeEnd", h: snap(c.insets.bottom + 16) }
  ] };
  return shell(ctx, { section: section2, body, root: sectionRoot(state, section2, !data && !failed), inset: false });
}

// src/ui/tv.js
var INFO_H = 240;
var NAV_CLEAR = 64;
var POSTER_H = 160;
var FILL2 = { top: 0, left: 0, right: 0, bottom: 0 };
function focusDataOf(data, card, withLogo = false) {
  const l = lineOf(data, card);
  return {
    ...card.backdrop ? { backdrop: card.backdrop } : {},
    title: card.title,
    titleEn: card.title,
    subtitle: [l.sub, l.langs].filter(Boolean).join(" \xB7 "),
    subtitleEn: [l.subEn, l.langsEn].filter(Boolean).join(" \xB7 "),
    ref: card.ref,
    kind: card.kind,
    id: card.id,
    ...withLogo && data && data.logo && data.logo[card.id] ? { logo: data.logo[card.id] } : {}
    // the title's logo (caps focusLogo)
  };
}
function tvHomeView(ctx, data, { section: section2 = "home", kind } = {}) {
  if (!data) return homeView(ctx, data, { section: section2, kind });
  const c = caps(ctx);
  const fd = c.focusDetails;
  const side = sp(48 + c.insets.left);
  const slides = heroSlides(data, kind);
  let first = null;
  let firstBackdrop = "";
  const fl = fd && c.focusLogo;
  let firstLogo = "";
  const focus = (card) => {
    const f = focusDataOf(data, card, fl);
    if (!first) first = { card, f };
    if (!firstBackdrop && f.backdrop) firstBackdrop = f.backdrop;
    if (!firstLogo && f.logo) firstLogo = f.logo;
    return f;
  };
  const rows = homeRows(data, kind, { topH: POSTER_H, moodsRow: true, ...fd ? { focus } : {} });
  const lead = fd && first ? { title: first.f.title, sub: first.f.subtitle, subEn: first.f.subtitleEn, backdrop: first.f.backdrop, slide: first.card } : slides[0] ? { title: slides[0].title, sub: [slides[0].sub, slides[0].langs].filter(Boolean).join(" \xB7 "), subEn: [slides[0].subEn, slides[0].langsEn].filter(Boolean).join(" \xB7 "), backdrop: slides[0].backdrop, slide: slides[0] } : null;
  const slot = (name) => fd ? { focusSlot: name } : {};
  const backdrop = lead && (lead.backdrop || (fd ? firstBackdrop || (slides.find((s) => s.backdrop) || {}).backdrop : "")) || "";
  const back = [
    ...lead && backdrop ? [{ type: "Image", key: "tvBackdrop", url: backdrop, fit: "cover", alt: lead.title, altEn: lead.title, positioned: FILL2, ...slot("backdrop") }] : [],
    { type: "Image", key: "tvScrimRight", url: scrimRight(), fit: "cover", alt: "", altEn: "", positioned: FILL2 },
    { type: "Image", key: "tvScrimDown", url: scrimDown(), fit: "cover", h: 320, alt: "", altEn: "", positioned: { left: 0, right: 0, bottom: 0, height: 320 } }
  ];
  const info = { type: "Column", key: "tvHead", padding: { top: 0, bottom: 0, start: side, end: 0 }, positioned: { top: 0, left: 0, right: 0, height: INFO_H }, children: [
    { type: "Spacer", key: "tvHeadTop", h: NAV_CLEAR },
    ...lead ? [{ type: "Column", key: "tvHeadText", w: 560, gap: 8, children: [
      // the title's logo where no slot drives the title (Kino's title slot is text only)
      // with focusLogo: a logo slot (Kino shows it and hides the title text while the focused title has one); the picture at first is the
      // first card's logo, else the first any card has
      ...fl && (first && first.f.logo || firstLogo) ? [{ type: "Image", key: "tvLogoSlot", url: first && first.f.logo || firstLogo, fit: "contain", w: 320, h: 120, alignSelf: "start", alt: lead.title, altEn: lead.title, focusSlot: "logo" }] : [],
      !fd && lead.slide && lead.slide.logo ? { type: "Image", key: "tvLogo", url: lead.slide.logo, aspect: "3:1", fit: "contain", h: 120, alignSelf: "start", alt: lead.title, altEn: lead.title } : { type: "Text", key: "tvTitle", style: "h1", bold: true, maxLines: 1, text: lead.title, textEn: lead.title, ...slot("title") },
      { type: "Text", key: "tvSub", style: "caption", color: "muted", maxLines: 2, text: lead.sub, textEn: lead.subEn, ...slot("subtitle") }
    ] }] : []
  ] };
  const list = {
    type: "SingleChildScrollView",
    key: "tvRows",
    gap: 24,
    padding: { top: 0, bottom: 24, start: side, end: sp(16 + c.insets.right) },
    positioned: { top: INFO_H, left: 0, right: 0, bottom: 0 },
    children: rows
  };
  return shell(ctx, { section: section2, body: [info, list], back, root: sectionRoot(ctx && ctx.state, section2), inset: false });
}

// src/ui/section.js
var KIND = { "kind.m": ["m", "movie"], "kind.s": ["s", "series"] };
var twin5 = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });
function sectionData(data, key) {
  if (!data || !Array.isArray(data.rows)) return null;
  if (key === "home") return data;
  const k = KIND[key];
  if (!k || !data[k[0]]) return null;
  return { ...data, rows: data[k[0]].rows, fresh: data[k[0]].fresh, ...k[0] === "s" ? { noMoods: true } : {} };
}
var emptyView = (ctx, section2) => shell(ctx, { section: section2, root: sectionRoot(ctx && ctx.state, section2), body: { type: "Column", key: "sectionEmpty", flex: 1, mainAxisAlignment: "center", crossAxisAlignment: "center", padding: 24, gap: 8, children: [
  { type: "Text", key: "sectionEmptyText", style: "h5", textAlign: "center", ...twin5("Todav\xEDa no hay t\xEDtulos aqu\xED.", "No titles here yet.") },
  { type: "Text", key: "sectionEmptyHint", style: "caption", color: "muted", textAlign: "center", ...twin5("Vuelve en un rato o toca Recargar.", "Come back later or tap Reload.") }
] } });
function sectionView(ctx, data, key) {
  const d = sectionData(data, key);
  const kind = KIND[key] ? KIND[key][0] : void 0;
  const view = ctx && ctx.device === "tv" ? tvHomeView : homeView;
  if (data && d && !d.rows.length && !d.fresh.length) return emptyView(ctx, key);
  return view(ctx, d, { section: key, kind });
}
var CACHE_MAX = 24;
var cache = /* @__PURE__ */ new Map();
var dataVersion = (data) => data ? JSON.stringify([data.at]) : "none";
var cacheKey = (ctx, section2, data) => JSON.stringify([section2, ctx && ctx.device || "phone", caps(ctx), dataVersion(data)]);
function sectionTree(ctx, data, section2) {
  if (section2 !== "home" && !KIND[section2]) section2 = "home";
  const build = () => section2 === "home" ? (ctx && ctx.device) === "tv" ? tvHomeView(ctx, data) : homeView(ctx, data) : sectionView(ctx, data, section2);
  const state = ctx && ctx.state || {};
  if (!data || state.homeLoad || state.homeFailed) return build();
  const key = cacheKey(ctx, section2, data);
  const hit = cache.get(key);
  if (hit) return hit;
  const tree = build();
  cache.set(key, tree);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return tree;
}

// src/ui/menu.js
var ICONS = { home: "home", "kind.m": "movie", "kind.s": "tv" };
var twin6 = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });
var fromOf = (state) => state && typeof state.from === "string" && SECTIONS.some((s) => s.id === state.from && s.id !== "menu") ? state.from : "home";
function menuView(ctx) {
  const c = caps(ctx);
  const from = fromOf(ctx && ctx.state);
  const tile = (key, icon, es, en, onTap, here) => ({
    type: "ListTile",
    key,
    leading: { type: "Icon", key: key + "-icon", name: icon },
    ...twin6(es, en, "title"),
    onTap,
    ...here ? { trailing: { type: "Icon", key: key + "-here", name: "check" } } : {}
  });
  const body = { type: "SingleChildScrollView", key: "menu", flex: 1, padding: { top: 0, bottom: 0, start: sp(8 + c.insets.left), end: sp(8 + c.insets.right) }, children: [
    { type: "Text", key: "menuTitle", style: "h4", bold: true, padding: { x: 16, y: 8 }, ...twin6("Men\xFA", "Menu") },
    ...SECTIONS.map((s) => tile("menu-" + s.id, ICONS[s.id] || "list", s.label, s.labelEn, "nav." + s.id, s.id === from))
  ] };
  return shell(ctx, { section: "menu", body, root: { onBack: "nav." + from } });
}

// src/data/home.js
var KEY3 = "nova:home1";
var MAX_AGE_MS = 3 * 60 * 60 * 1e3;
var KEEP_TTL_MS = 24 * 3600 * 1e3;
var ITEMS_MAX = 24;
var FRESH_MAX = 8;
var TOP_N2 = 10;
var MAX_BYTES = 18e4;
var memo = (
  /** @type {any} */
  null
);
var https = (u) => typeof u === "string" && /^https:\/\//.test(u);
var store = () => globalThis.kino && globalThis.kino.storage || null;
var cap2 = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " ") : "";
function cardOf2(it, maps, top) {
  if (!it || !it.id || !it.ref || !it.title) return null;
  const id = String(it.ref).charAt(0) + "_" + it.id;
  const c = { id, ref: String(it.ref), title: String(it.title), kind: it.kind === "movie" ? "movie" : "series" };
  if (https(it.poster)) c.poster = it.poster;
  if (https(it.backdrop)) c.backdrop = it.backdrop;
  if (it.rating !== void 0) c.rating = it.rating;
  if (it.year !== void 0) c.year = it.year;
  if (it.ids && it.ids.tmdb) c.ids = { tmdb: it.ids.tmdb };
  const g = Array.isArray(it.genreSlugs) ? cap2(it.genreSlugs[0]) : "";
  if (g) maps.genre[id] = g;
  if (top && typeof it.overview === "string" && it.overview) maps.overview[id] = it.overview.slice(0, 160);
  return c;
}
var freshOf = (rows) => {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const c of rows.flatMap((r) => r.items)) if (c.backdrop && !seen.has(c.id) && out.length < FRESH_MAX) {
    seen.add(c.id);
    out.push(c);
  }
  return out;
};
function buildHome(rows, now = Date.now()) {
  const maps = { genre: {}, overview: {} };
  const mk = (r, top = false) => {
    if (!r) return null;
    const items = r.items.slice(0, top ? TOP_N2 : ITEMS_MAX).map((it) => cardOf2(it, maps, top)).filter(Boolean);
    const id = top ? "top10" : r.id;
    const title = top ? "Top 10 de la semana" : r.title;
    return items.length ? { id, title, titleEn: r.titleEn || title, ...r.ref && !top ? { ref: r.ref } : {}, items } : null;
  };
  const rails = (ls) => ls.map((r) => mk(r)).filter(Boolean);
  const top102 = (ls) => ls[0] ? mk(ls[0], true) : null;
  const list = (...a) => a.filter(Boolean);
  const movieRows = rows.filter((r) => r.kind === "movie");
  const tvRows = rows.filter((r) => r.kind === "tv");
  const home3 = list(top102(rows), ...rails(rows.slice(1)));
  const m = list(top102(movieRows), ...rails(movieRows.slice(1)));
  const s = list(top102(tvRows), ...rails(tvRows.slice(1)));
  const part = (rs) => ({ rows: rs, fresh: freshOf(rs) });
  return { at: now, rows: home3, fresh: freshOf(home3), m: part(m), s: part(s), genre: maps.genre, overview: maps.overview };
}
var utf8 = (t) => {
  let n = t.length;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c > 2047) n += 2;
    else if (c > 127) n += 1;
  }
  return n;
};
function readHome() {
  if (memo) return memo;
  try {
    const t = store() && store().get(KEY3);
    const d = t ? JSON.parse(t) : null;
    if (d && Array.isArray(d.rows) && d.m && d.s) memo = d;
  } catch {
  }
  return memo;
}
function homeStale() {
  const d = readHome();
  return !d || Date.now() - Number(d.at) > MAX_AGE_MS;
}
async function loadHome({ force = false } = {}) {
  const old = readHome();
  if (old && !force && !homeStale()) return old;
  const rows = await home();
  const data = buildHome(rows);
  if (!data.rows.length) {
    if (old) return old;
    throw new Error("home: no rows");
  }
  memo = data;
  try {
    const text = JSON.stringify(data);
    if (store() && utf8(text) <= MAX_BYTES) store().set(KEY3, text, { ttlMs: KEEP_TTL_MS });
  } catch {
  }
  return data;
}

// src/ui/screen.js
var RESOLVER_REPO2 = "xuper-plugin/kino-plugin-kino-resolver";
var TAB_ROWS = {
  inicio: null,
  // todas
  peliculas: ["trending-movies", "movies"],
  series: ["popular-series", "recent-series", "anime"]
};
var TABS = [
  { id: "inicio", label: "Inicio", labelEn: "Home" },
  { id: "peliculas", label: "Pel\xEDculas", labelEn: "Movies" },
  { id: "series", label: "Series", labelEn: "Series" }
];
async function loadTab(tab) {
  const ids = TAB_ROWS[tab];
  const rows = await home();
  return { rows: ids ? rows.filter((r) => ids.includes(r.id)) : rows };
}
async function section(arg) {
  const tab = arg && Object.hasOwn(TAB_ROWS, arg.tab) ? arg.tab : "inicio";
  const { rows } = await loadTab(tab);
  const out = { tabs: TABS, tab, rows };
  const star = rows.flatMap((r) => r.items).find((i) => i.backdrop && i.overview);
  if (tab === "inicio" && star) out.hero = { title: star.title, text: star.overview.slice(0, 160), image: star.backdrop };
  return out;
}
var std = null;
var standard = () => std ?? (std = makeStandardScreen({
  kino: globalThis.kino,
  name: "NOVA",
  nameEn: "NOVA",
  needsResolver: true,
  hasSettings: false,
  tmdbPictures: false,
  tabs: TABS,
  loadTab
}));
async function screen(ctx) {
  await null;
  const c = ctx && typeof ctx === "object" ? ctx : {};
  if (!(c.installed && c.installed[RESOLVER_REPO2])) return standard().screen(c);
  const sec = isSection((c.state || {}).section) ? c.state.section : "home";
  if (sec === "menu") return menuView(c);
  const data = readHome();
  const st = c.state || {};
  const stale = data && !st.homeLoad && !st.homeFailed && homeStale();
  const tree = sectionTree(stale ? { ...c, state: { ...st, homeLoad: true } } : c, data, sec);
  return sec === "home" ? tgDecorate(tree, c) : tree;
}
function navigate(ev, sec) {
  const state = ev && ev.state || {};
  return { state: {
    section: sec,
    homeLoad: homeStale(),
    homeFailed: false,
    ...sec === "menu" ? { from: fromOf({ from: state.section === "menu" ? state.from : state.section }) } : {}
  } };
}
async function screenEvent(ev) {
  await null;
  const e = ev && typeof ev === "object" ? ev : {};
  const raw = e.name != null ? e.name : e.event;
  const name = isHomeTick(raw) ? HOME_TICK : raw;
  const state = e.state || {};
  try {
    switch (name) {
      case "open":
        if (!(e.installed && e.installed[RESOLVER_REPO2])) return { state: { homeLoad: homeStale(), homeFailed: false } };
        return tgOpen({ state: { homeLoad: homeStale(), homeFailed: false } }, e, { id: "nova", kino: globalThis.kino, allowWelcome: tgPlainHome(e) });
      case "tgJoin":
        return tgHandle(e);
      case HOME_TICK:
        try {
          await loadHome({ force: state.homeForce === true });
          return { state: { homeLoad: false, homeFailed: false, homeForce: false } };
        } catch {
          return { state: { homeLoad: false, homeFailed: true, homeForce: false } };
        }
      case HOME_RETRY:
        return { state: { homeLoad: true, homeFailed: false, homeForce: true, homeGen: nextHomeGen(state) } };
      case "refreshHome":
        return {
          state: { homeLoad: true, homeFailed: false, homeForce: true, homeGen: nextHomeGen(state) },
          toast: { text: "Actualizando\u2026", textEn: "Updating\u2026", role: "info" }
        };
      case "close_screen":
        return { close: true };
      default:
        if (name === "nav" && typeof e.value === "string") return screenEvent({ ...e, name: "nav." + e.value });
        if (navSection(name)) return navigate(e, navSection(name));
        return await standard().screenEvent(e) || {};
    }
  } catch {
    return { state: { homeLoad: false } };
  }
}

// src/ui/panel.js
async function panel(ctx) {
  const c = ctx || {};
  const title = String(c.title || "NOVA").slice(0, 60);
  return {
    title,
    titleEn: title,
    presentation: c.device === "tv" ? "panel" : "modal",
    elements: [{ type: "text", text: "Reproduciendo desde NOVA.", textEn: "Playing from NOVA." }]
  };
}
async function panelAction() {
  return null;
}

// src/trailer.js
var asNum = (v) => Number.isFinite(Number(v)) ? Number(v) : void 0;
async function lookup(r) {
  const kino = globalThis.kino;
  const p = ref.parse(r);
  const tmdb = asNum(p.tmdbId);
  if (!(tmdb > 0)) return null;
  const kind = p.kind === "series" || p.kind === "episode" ? "series" : "movie";
  const f = await kino.plugins.call("imdb", "fromTmdb", { tmdb, kind });
  const id = f && f.id;
  if (!id) return null;
  const a = await kino.plugins.call("imdb", "trailer", { id });
  if (!a) return null;
  const sources = Array.isArray(a.sources) && a.sources.length ? a.sources : a.url ? [{ url: a.url, ...a.mime ? { mime: a.mime } : {} }] : [];
  if (!sources.length) return null;
  return {
    sources,
    ...asNum(a.expiresInSeconds) > 0 ? { expiresInSeconds: Number(a.expiresInSeconds) } : {},
    ...a.thumbnail ? { thumbnail: a.thumbnail } : {},
    title: a.name || p.title || void 0
  };
}
async function trailer(r) {
  try {
    return await lookup(r);
  } catch {
    return null;
  }
}

// src/plugin.js
async function home2() {
  return home();
}
async function search2(query) {
  return search(query);
}
async function browse2(ref2, cursor) {
  return browse(ref2, cursor);
}
async function episodes2(ref2) {
  return episodes(ref2);
}
async function resolve2(ref2) {
  return resolve(ref2);
}
async function liveCategories2() {
  return liveCategories();
}
async function liveChannels2(arg) {
  return liveChannels(arg || {});
}
async function liveSearch2(arg) {
  return liveSearch(arg || {});
}
export {
  browse2 as browse,
  episodes2 as episodes,
  home2 as home,
  liveCategories2 as liveCategories,
  liveChannels2 as liveChannels,
  liveSearch2 as liveSearch,
  panel,
  panelAction,
  resolve2 as resolve,
  screen,
  screenEvent,
  search2 as search,
  section,
  trailer
};
