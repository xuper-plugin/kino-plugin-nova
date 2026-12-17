// El trailer del título, vía la puerta "imdb" (plugin kino-plugin-imdb-api), igual
// que megavideo/fylmotv: tmdb -> id imdb (fromTmdb) -> trailer. Cualquier fallo = null
// (Kino no muestra el botón de trailer).

import { ref } from "./model.js";

const asNum = (v) => (Number.isFinite(Number(v)) ? Number(v) : undefined);

async function lookup(r) {
  const kino = globalThis.kino;
  const p = ref.parse(r);
  const tmdb = asNum(p.tmdbId);
  if (!(tmdb > 0)) return null; // anime (ref n:) no trae tmdb -> sin trailer
  const kind = p.kind === "series" || p.kind === "episode" ? "series" : "movie";
  const f = await kino.plugins.call("imdb", "fromTmdb", { tmdb, kind });
  const id = f && f.id;
  if (!id) return null;
  const a = await kino.plugins.call("imdb", "trailer", { id });
  if (!a) return null;
  const sources = Array.isArray(a.sources) && a.sources.length
    ? a.sources
    : a.url ? [{ url: a.url, ...(a.mime ? { mime: a.mime } : {}) }] : [];
  if (!sources.length) return null;
  return {
    sources,
    ...(asNum(a.expiresInSeconds) > 0 ? { expiresInSeconds: Number(a.expiresInSeconds) } : {}),
    ...(a.thumbnail ? { thumbnail: a.thumbnail } : {}),
    title: a.name || p.title || undefined,
  };
}

export async function trailer(r) {
  try { return await lookup(r); } catch { return null; }
}
