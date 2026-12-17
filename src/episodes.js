// episodes(ref) -> { series, episodes[] } para series y anime.
// NOVA: series/{id} devuelve { seasons:[{ number, episodes:[{ number, title, ... }] }] }.

import { nova } from "./nova/api.js";
import { ref, seriesItem } from "./model.js";

function arr(x) { return Array.isArray(x) ? x : []; }

export async function episodes(r) {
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
  for (const s of arr(detail && detail.seasons)) {
    for (const e of arr(s.episodes)) {
      out.push({
        id: s.number + "x" + e.number,
        ref: ref.episode(tmdbId, s.number, e.number, year, stitle),
        season: s.number,
        episode: e.number,
        title: e.title || ("Episodio " + e.number),
        overview: e.overview || undefined,
        still: e.still_url || undefined,
        airDate: e.air_date || undefined,
        runtimeMinutes: e.runtime || undefined,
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
  for (const s of arr(detail && detail.seasons)) {
    for (const e of arr(s.episodes)) {
      out.push({
        id: s.number + "x" + e.number,
        ref: ref.animeEp(tmdbId, s.number, e.number, atitle),
        season: s.number,
        episode: e.number,
        title: e.title || ("Episodio " + e.number),
        overview: e.overview || undefined,
        still: e.still_url || undefined,
      });
    }
  }
  return { episodes: out };
}
