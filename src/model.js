// Contrato compartido: refs y mapeo de JSON de NOVA -> Item de Kino.
// Todo módulo que produzca items o resuelva refs usa esto.

const IMG = "https://image.tmdb.org/t/p/";

// --- refs ---  (lo que llega a resolve(ref)/episodes(ref))
//   m:<tmdbId>:<year>            película
//   s:<tmdbId>:<novaId>          serie (para episodes)
//   e:<tmdbId>:<season>:<episode>:<year>   episodio de serie
//   a:<tmdbId>:<season>:<episode>          episodio de anime
//   n:<novaId>                   anime (para episodes)
//   c:<channelId>                canal en vivo
// El título va al final, URL-encoded (encodeURIComponent escapa ':', así que el
// split por ':' es seguro). vod/sources de NOVA EXIGE title; sin él responde 422.
const enc = (s) => encodeURIComponent(s || "");
const dec = (s) => { try { return decodeURIComponent(s || ""); } catch { return s || ""; } };

export const ref = {
  movie: (tmdbId, year, title) => "m:" + tmdbId + ":" + (year || "") + ":" + enc(title),
  series: (tmdbId, novaId) => "s:" + tmdbId + ":" + novaId,
  episode: (tmdbId, season, episode, year, title) =>
    "e:" + tmdbId + ":" + season + ":" + episode + ":" + (year || "") + ":" + enc(title),
  animeShow: (novaId) => "n:" + novaId,
  animeEp: (tmdbId, season, episode, title) => "a:" + tmdbId + ":" + season + ":" + episode + ":" + enc(title),
  channel: (id) => "c:" + id,
  parse(r) {
    const p = String(r || "").split(":");
    const kind = p[0];
    if (kind === "m") return { kind: "movie", tmdbId: +p[1], year: p[2] ? +p[2] : undefined, title: dec(p.slice(3).join(":")) };
    if (kind === "s") return { kind: "series", tmdbId: +p[1], novaId: +p[2] };
    if (kind === "e") return { kind: "episode", tmdbId: +p[1], season: +p[2], episode: +p[3], year: p[4] ? +p[4] : undefined, title: dec(p.slice(5).join(":")) };
    if (kind === "a") return { kind: "animeEp", tmdbId: +p[1], season: +p[2], episode: +p[3], title: dec(p.slice(4).join(":")) };
    if (kind === "n") return { kind: "animeShow", novaId: +p[1] };
    if (kind === "c") return { kind: "channel", id: p.slice(1).join(":") };
    return { kind: null };
  },
};

function img(url, size) {
  if (!url) return undefined;
  if (/^https?:\/\//.test(url)) return url; // NOVA ya devuelve posters absolutos de image.tmdb.org
  return IMG + size + url;
}

// NOVA MovieResponse/SeriesResponse -> Item de Kino
export function movieItem(m) {
  return {
    id: String(m.id),
    ref: ref.movie(m.tmdb_id, m.year, m.title),
    title: m.title,
    kind: "movie",
    year: m.year || undefined,
    overview: m.overview || undefined,
    poster: img(m.poster_url, "w500"),
    backdrop: img(m.backdrop_url, "w1280"),
    rating: typeof m.rating === "number" ? m.rating : undefined,
    quality: m.quality || undefined,
    ids: m.tmdb_id ? { tmdb: m.tmdb_id } : undefined,
    genreSlugs: Array.isArray(m.genres) ? m.genres : undefined,
  };
}

export function seriesItem(s) {
  return {
    id: String(s.id),
    ref: ref.series(s.tmdb_id, s.id),
    title: s.title || s.name,
    kind: "series",
    year: s.year || undefined,
    overview: s.overview || undefined,
    poster: img(s.poster_url, "w500"),
    backdrop: img(s.backdrop_url, "w1280"),
    rating: typeof s.rating === "number" ? s.rating : undefined,
    quality: s.quality || undefined,
    ids: s.tmdb_id ? { tmdb: s.tmdb_id } : undefined,
    genreSlugs: Array.isArray(s.genres) ? s.genres : undefined,
  };
}

export function animeItem(a) {
  return {
    id: String(a.id),
    ref: ref.animeShow(a.id),
    title: a.title || a.name,
    kind: "series",
    year: a.year || undefined,
    overview: a.overview || undefined,
    poster: img(a.poster_url, "w500"),
    backdrop: img(a.backdrop_url, "w1280"),
    rating: typeof a.rating === "number" ? a.rating : undefined,
  };
}

// RecommendedItemResponse (de los rails de recommendations) -> Item de Kino.
export function recItem(r) {
  const isMovie = String(r.type || "").toLowerCase() === "movie";
  return {
    id: String(r.id),
    ref: isMovie ? ref.movie(r.tmdbId, r.year, r.title) : ref.series(r.tmdbId, r.id),
    title: r.title,
    kind: isMovie ? "movie" : "series",
    year: r.year || undefined,
    overview: r.overview || undefined,
    poster: img(r.posterUrl, "w500"),
    backdrop: img(r.backdropUrl, "w1280"),
    rating: typeof r.rating === "number" ? r.rating : undefined,
    ids: r.tmdbId ? { tmdb: r.tmdbId } : undefined,
    genreSlugs: Array.isArray(r.genres) ? r.genres : undefined,
  };
}

export function channelItem(c) {
  return {
    id: String(c.id),
    ref: ref.channel(c.id),
    title: c.name,
    kind: "live",
    poster: c.logo_url || undefined,
    categoryId: c.category || undefined,
  };
}
