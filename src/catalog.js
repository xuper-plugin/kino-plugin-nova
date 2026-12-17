// Catálogo: home (filas), búsqueda, browse ("ver más") y categorías.
// Todo sale del backend NOVA y se mapea con model.js.

import { nova } from "./nova/api.js";
import { movieItem, seriesItem, animeItem } from "./model.js";

function arr(x) { return Array.isArray(x) ? x : []; }

// Filas por género, armadas de las películas ya traídas (sin llamadas extra).
const GENRE_ORDER = ["Acción", "Comedia", "Terror", "Ciencia ficción", "Drama", "Animación",
  "Aventura", "Suspense", "Romance", "Fantasía", "Crimen", "Documental"];
function genreRows(items) {
  const by = {};
  for (const it of items) for (const g of it.genreSlugs || []) (by[g] = by[g] || []).push(it);
  const rows = [];
  for (const g of GENRE_ORDER) {
    const list = by[g];
    if (list && list.length >= 6) rows.push({ id: "g:" + g, title: g, kind: "movie", items: list.slice(0, 30) });
  }
  return rows;
}

// home() -> Row[] (con `kind` para repartir por pestaña). Kino las pinta como carruseles.
export async function home() {
  const [tMovies, movies, tSeries, popSeries, recSeries, updSeries, anime, recAnime] = await Promise.all([
    nova.trendingMovies(20), nova.movies(0, 150), nova.trendingSeries(20),
    nova.popularSeries(40), nova.recentSeries(40), nova.recentlyUpdatedSeries(40),
    nova.animeTrending(30), nova.animes(40, 0, "recent"),
  ].map((p) => p.catch(() => [])));
  const mv = arr(movies).map(movieItem);
  const rows = [
    { id: "trending-movies", title: "Películas en tendencia", kind: "movie", items: arr(tMovies).map(movieItem) },
    { id: "movies", title: "Películas nuevas", kind: "movie", items: mv, ref: "row:movies" },
    { id: "trending-series", title: "Series en tendencia", kind: "tv", items: arr(tSeries).map(seriesItem) },
    { id: "popular-series", title: "Series populares", kind: "tv", items: arr(popSeries).map(seriesItem), ref: "row:series-popular" },
    { id: "recent-series", title: "Series recientes", kind: "tv", items: arr(recSeries).map(seriesItem), ref: "row:series-recent" },
    { id: "updated-series", title: "Series actualizadas", kind: "tv", items: arr(updSeries).map(seriesItem) },
    { id: "anime", title: "Anime en tendencia", kind: "tv", items: arr(anime).map(animeItem) },
    { id: "anime-recent", title: "Anime reciente", kind: "tv", items: arr(recAnime).map(animeItem) },
    ...genreRows(mv),
  ];
  return rows.filter((r) => r.items.length);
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
