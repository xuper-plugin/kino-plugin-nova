// Catálogo: home (filas), búsqueda, browse ("ver más") y categorías.
// Todo sale del backend NOVA y se mapea con model.js.

import { nova } from "./nova/api.js";
import { movieItem, seriesItem, animeItem, recItem } from "./model.js";

function arr(x) { return Array.isArray(x) ? x : []; }
const cap = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1).replace(/[_-]+/g, " ") : "");

// Filas por género, armadas de las películas ya traídas (sin llamadas extra).
const GENRE_ORDER = ["Acción", "Comedia", "Terror", "Ciencia ficción", "Drama", "Animación",
  "Aventura", "Suspense", "Romance", "Fantasía", "Crimen", "Documental"];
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

// Título y tipo de un rail de recommendations (key/genre/kind/contentType).
// El app titula los rails personalizados "<Género> para ti"; el principal, "Para ti".
const RAIL_TITLES = { trending: "Tendencia", popular: "Popular", recent: "Novedades", new: "Novedades",
  top: "Lo más visto", because: "Porque viste algo así", recommended: "Recomendado para ti" };
function railTitle(rail) {
  if (rail.genre) return cap(rail.genre) + " para ti";
  const key = String(rail.key || "").toLowerCase();
  if (key.includes("for_you") || key.includes("foryou") || key.includes("para")) return "Para ti";
  for (const k in RAIL_TITLES) if (key.includes(k)) return RAIL_TITLES[k];
  return key ? cap(key) : "Para ti";
}
function railKind(rail) {
  const t = String(rail.kind || rail.contentType || "").toLowerCase();
  if (t.includes("movie")) return "movie";
  if (t.includes("tv") || t.includes("serie")) return "tv";
  return "mixed";
}

// home() -> Row[]. Rails personalizados del app (recommendations) + todo el catálogo + géneros.
export async function home() {
  nova.registerDevice().catch(() => {}); // registra el aparato (para que recommendations personalice con el tiempo)
  const [recs, tMovies, movies, tSeries, popSeries, recSeries, updSeries, anime, recAnime, cols] = await Promise.all([
    nova.recommendations(), nova.trendingMovies(20), nova.movies(0, 150), nova.trendingSeries(20),
    nova.popularSeries(40), nova.recentSeries(40), nova.recentlyUpdatedSeries(40),
    nova.animeTrending(30), nova.animes(40, 0, "recent"), nova.tvCollections(),
  ].map((p) => p.catch(() => null)));

  const mv = arr(movies).map(movieItem);
  const rows = [];
  // 1) Top 10 / hero: tendencia de películas (buildHome usa rows[0] como Top 10)
  rows.push({ id: "trending-movies", title: "Películas en tendencia", kind: "movie", items: arr(tMovies).map(movieItem) });
  // 2) Rails personalizados del backend (recommendations); si el backend aún no los tiene, van los de género
  for (const rail of arr(recs && recs.rails)) {
    const items = arr(rail.items).map(recItem).filter((it) => it.title && (it.poster || it.backdrop));
    if (items.length >= 4) rows.push({ id: "rail:" + (rail.key || rail.genre || rows.length), title: railTitle(rail), kind: railKind(rail), items: items.slice(0, 30) });
  }
  // 3) Filas por género ("<Género> para ti"), como el app, armadas de las pelis traídas
  rows.push(...genreRows(mv));
  // 4) Catálogo completo
  rows.push(
    { id: "movies", title: "Películas nuevas", kind: "movie", items: mv, ref: "row:movies" },
    { id: "trending-series", title: "Series en tendencia", kind: "tv", items: arr(tSeries).map(seriesItem) },
    { id: "popular-series", title: "Series populares", kind: "tv", items: arr(popSeries).map(seriesItem), ref: "row:series-popular" },
    { id: "recent-series", title: "Series recientes", kind: "tv", items: arr(recSeries).map(seriesItem), ref: "row:series-recent" },
    { id: "updated-series", title: "Series actualizadas", kind: "tv", items: arr(updSeries).map(seriesItem) },
    { id: "anime", title: "Anime en tendencia", kind: "tv", items: arr(anime).map(animeItem) },
    { id: "anime-recent", title: "Anime reciente", kind: "tv", items: arr(recAnime).map(animeItem) },
  );
  // 4) Colecciones de TV (si las hay)
  for (const col of arr(cols && cols.collections)) {
    const items = arr(col.items).map((x) => (x && x.type === "movie" ? movieItem(x) : seriesItem(x))).filter((it) => it.title);
    if (items.length >= 4) rows.push({ id: "col:" + (col.id || col.title), title: col.title || "Colección", kind: "mixed", items: items.slice(0, 30) });
  }

  // dedupe por título; descarta filas vacías
  const seen = new Set();
  return rows.filter((r) => {
    if (!r.items.length) return false;
    const t = r.title.toLowerCase();
    if (seen.has(t)) return false;
    seen.add(t);
    return true;
  });
}

// browse(ref, cursor) -> página de "Ver más" para una fila.
export async function browse(r, cursor) {
  const skip = cursor ? Number(cursor) : 0;
  const page = 40;
  if (r === "row:movies") {
    const items = arr(await nova.movies(skip, page)).map(movieItem);
    return { items, next: items.length === page ? String(skip + page) : undefined };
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

// search(query) -> { items }. query es string o { q, type, cursor }.
export async function search(query) {
  const q = typeof query === "string" ? query : (query && query.q) || "";
  if (!q.trim()) return { items: [] };
  const type = typeof query === "object" && query ? query.type : undefined;
  const jobs = [];
  if (!type || type === "movie") jobs.push(nova.searchMovies(q, 40).then((x) => arr(x).map(movieItem)).catch(() => []));
  if (!type || type === "tv") jobs.push(nova.searchSeries(q, 40).then((x) => arr(x).map(seriesItem)).catch(() => []));
  if (!type) jobs.push(nova.searchAnime(q, 20).then((x) => arr(x).map(animeItem)).catch(() => []));
  const results = await Promise.all(jobs);
  const items = [];
  for (const r of results) for (const it of r) items.push(it);
  return { items: items.slice(0, 100) };
}
