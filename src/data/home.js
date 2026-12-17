// What the immersive home draws, built from NOVA's catalog (catalog.home(): trending movies, movies, popular/recent series, anime).
// The screen is a pure view, so the data is loaded by an event (loadHome), kept in memory and as a copy in kino.storage, and read
// back synchronously (readHome).
//
// HomeData: { at, rows, fresh, m: { rows, fresh }, s: { rows, fresh }, genre, overview }
//   rows / fresh   Inicio's rows and its first titles with a backdrop (the hero's fallback)
//   m / s          the same for Películas and Series
//   genre / overview   by card id: the first genre's name, and the synopsis of the Top 10's titles (the hero's text)
// A row is { id, title, titleEn?, ref?, items }; the `top10` row (the first trending titles) is a row of its own.
import { home } from "../catalog.js";

const KEY = "nova:home1";
const MAX_AGE_MS = 3 * 60 * 60 * 1000;
const KEEP_TTL_MS = 24 * 3600 * 1000;
const ITEMS_MAX = 12;
const FRESH_MAX = 8;
const TOP_N = 10;
const MAX_BYTES = 90000;

let memo = /** @type {any} */ (null);

const https = (u) => typeof u === "string" && /^https:\/\//.test(u);
const store = () => (globalThis.kino && globalThis.kino.storage) || null;
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " ") : "");

/** A NOVA Item as the card the UI draws. The id carries the ref's letter: a movie and a series may share a numeric id. */
function cardOf(it, maps, top) {
  if (!it || !it.id || !it.ref || !it.title) return null;
  const id = String(it.ref).charAt(0) + "_" + it.id;
  const c = { id, ref: String(it.ref), title: String(it.title), kind: it.kind === "movie" ? "movie" : "series" };
  if (https(it.poster)) c.poster = it.poster;
  if (https(it.backdrop)) c.backdrop = it.backdrop;
  if (it.rating !== undefined) c.rating = it.rating;
  if (it.year !== undefined) c.year = it.year;
  if (it.ids && it.ids.tmdb) c.ids = { tmdb: it.ids.tmdb };
  const g = Array.isArray(it.genreSlugs) ? cap(it.genreSlugs[0]) : "";
  if (g) maps.genre[id] = g;
  if (top && typeof it.overview === "string" && it.overview) maps.overview[id] = it.overview.slice(0, 160);
  return c;
}

const freshOf = (rows) => {
  const seen = new Set();
  const out = [];
  for (const c of rows.flatMap((r) => r.items)) if (c.backdrop && !seen.has(c.id) && out.length < FRESH_MAX) { seen.add(c.id); out.push(c); }
  return out;
};

/** Builds HomeData from catalog rows (`Row[]`, ids: trending-movies, movies, popular-series, recent-series, anime). */
export function buildHome(rows, now = Date.now()) {
  const maps = { genre: {}, overview: {} };
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  const row = (r, id, title, titleEn, top = false) => {
    if (!r) return null;
    const items = r.items.slice(0, top ? TOP_N : ITEMS_MAX).map((it) => cardOf(it, maps, top)).filter(Boolean);
    return items.length ? { id, title, titleEn, ...(r.ref && !top ? { ref: r.ref } : {}), items } : null;
  };
  const list = (...a) => a.filter(Boolean);
  const topM = row(by["trending-movies"], "top10", "Top 10", "Top 10", true);
  const topS = row(by["popular-series"], "top10", "Top 10", "Top 10", true);
  const movies = row(by.movies, "movies", "Películas", "Movies");
  const popular = row(by["popular-series"], "popular-series", "Series populares", "Popular series");
  const recent = row(by["recent-series"], "recent-series", "Series recientes", "Recent series");
  const anime = row(by.anime, "anime", "Anime", "Anime");
  const home = list(topM, movies, popular, recent, anime);
  const m = list(topM, movies);
  const s = list(topS, recent, anime);
  const part = (rs) => ({ rows: rs, fresh: freshOf(rs) });
  return { at: now, rows: home, fresh: freshOf(home), m: part(m), s: part(s), genre: maps.genre, overview: maps.overview };
}

const utf8 = (t) => { let n = t.length; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); if (c > 0x7ff) n += 2; else if (c > 0x7f) n += 1; } return n; };

/** The home data in memory, else the kept copy, else null. Synchronous: the screen calls it. */
export function readHome() {
  if (memo) return memo;
  try {
    const t = store() && store().get(KEY);
    const d = t ? JSON.parse(t) : null;
    if (d && Array.isArray(d.rows) && d.m && d.s) memo = d;
  } catch { /* no copy */ }
  return memo;
}

/** The data has to be read again: none yet, or older than MAX_AGE_MS. */
export function homeStale() {
  const d = readHome();
  return !d || Date.now() - Number(d.at) > MAX_AGE_MS;
}

/** Reads the catalog, builds the data, keeps it and returns it. With nothing to show it throws (the screen's Retry banner). */
export async function loadHome({ force = false } = {}) {
  const old = readHome();
  if (old && !force && !homeStale()) return old;
  const rows = await home();
  const data = buildHome(rows);
  if (!data.rows.length) { if (old) return old; throw new Error("home: no rows"); }
  memo = data;
  try {
    const text = JSON.stringify(data);
    if (store() && utf8(text) <= MAX_BYTES) store().set(KEY, text, { ttlMs: KEEP_TTL_MS });
  } catch { /* the copy in memory is all there is */ }
  return data;
}

/** Forgets what is in memory (tests start from a clean sandbox). */
export function resetHome() { memo = null; }
