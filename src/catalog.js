// Catálogo: home (filas), búsqueda, browse ("ver más") y categorías.
// Todo sale del backend NOVA y se mapea con model.js.

import { nova } from "./nova/api.js";
import { movieItem, seriesItem, animeItem } from "./model.js";

function arr(x) { return Array.isArray(x) ? x : []; }

// home() -> Row[] : Kino las pinta como carruseles de pósters.
export async function home() {
  const [tMovies, popSeries, recSeries, tAnime, movies] = await Promise.all([
    nova.trendingMovies(20).catch(() => []),
    nova.popularSeries(30).catch(() => []),
    nova.recentSeries(30).catch(() => []),
    nova.animeTrending(20).catch(() => []),
    nova.movies(0, 40).catch(() => []),
  ]);
  const rows = [
    { id: "trending-movies", title: "Películas en tendencia", items: arr(tMovies).map(movieItem) },
    { id: "movies", title: "Películas", items: arr(movies).map(movieItem), ref: "row:movies" },
    { id: "popular-series", title: "Series populares", items: arr(popSeries).map(seriesItem), ref: "row:series-popular" },
    { id: "recent-series", title: "Series recientes", items: arr(recSeries).map(seriesItem), ref: "row:series-recent" },
    { id: "anime", title: "Anime", items: arr(tAnime).map(animeItem) },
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
