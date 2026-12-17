// resolve(ref) -> Stream de Kino. Decide por fuente: VOD directo se reproduce tal
// cual; un embed (voe, mxdrop, vidlink...) se manda al kino-resolver instalado.
// Flujo real capturado de com.nova.streaming (película Dune): vod/sources -> embeds.

import { nova } from "./nova/api.js";
import { ref } from "./model.js";

const PLAYER_UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Mobile Safari/537.36";
const TORRENT = /magnet:|torrent|torrentio|comet|mediafusion|debrid/i;

function getKino() {
  return globalThis.kino;
}

// NOVA marca el idioma en 'language'; lo normalizamos a la etiqueta de Kino.
function lang(s) {
  const v = String(s || "").toLowerCase();
  if (v.includes("lat")) return "Latino";
  if (v.includes("cast")) return "Castellano";
  if (v.includes("sub")) return "Subtitulado";
  if (v.includes("eng")) return "Inglés";
  return s || undefined;
}

function isTorrent(embed) {
  return TORRENT.test(JSON.stringify(embed || {}));
}

// Un embed de NOVA ya resuelto a stream directo (sin extracción).
function directOf(embed) {
  if (embed.origin_url && !embed.requires_extraction) {
    const headers = embed.headers && typeof embed.headers === "object" ? { ...embed.headers } : {};
    if (!headers["User-Agent"]) headers["User-Agent"] = PLAYER_UA;
    const mime = /\.m3u8(\?|$)/i.test(embed.origin_url) ? "application/vnd.apple.mpegurl" : undefined;
    return { url: embed.origin_url, headers, mime };
  }
  return null;
}

// Manda un embed al resolver instalado. Devuelve {url, headers, mime} o null.
async function viaResolver(embedUrl) {
  const kino = getKino();
  let res;
  try {
    res = await kino.plugins.call("resolver", "resolve", { url: embedUrl, referer: embedUrl });
  } catch (e) {
    if (e && e.code === "provider_missing") throw e; // sin resolver instalado
    return null;
  }
  if (!res || res.error || !Array.isArray(res.streams) || !res.streams.length) return null;
  // prefiere HLS; si no, el primero con url
  const streams = res.streams.filter((s) => s && s.url && !isTorrent(s));
  const pick = streams.find((s) => s.kind === "hls" || /\.m3u8(\?|$)/i.test(s.url)) || streams[0];
  if (!pick) return null;
  let headers = {};
  if (Array.isArray(pick.headers)) for (const h of pick.headers) headers[h.name] = h.value;
  else if (pick.headers && typeof pick.headers === "object") headers = { ...pick.headers };
  if (pick.referer && !headers.Referer) headers.Referer = pick.referer;
  const mime = pick.kind === "hls" || /\.m3u8(\?|$)/i.test(pick.url) ? "application/vnd.apple.mpegurl" : undefined;
  return { url: pick.url, headers, mime, subtitles: res.subtitles };
}

// ref perezoso de una alternativa: resuelve un solo embed al elegirlo.
function lazyRef(embedUrl) {
  return "l:" + encodeURIComponent(embedUrl);
}
function parseLazy(r) {
  if (!String(r).startsWith("l:")) return null;
  try { return decodeURIComponent(String(r).slice(2)); } catch { return null; }
}

// Lista de embeds (sin torrent) de una respuesta de fuentes de NOVA.
function embedsOf(resp) {
  const list = (resp && resp.sources) || [];
  return list.filter((e) => e && (e.embed_url || e.origin_url) && !isTorrent(e))
    .sort((a, b) => (a.priority == null ? 999 : a.priority) - (b.priority == null ? 999 : b.priority));
}

// Construye el Stream de Kino a partir de una lista de embeds de NOVA.
async function streamFromEmbeds(embeds) {
  const kino = getKino();
  const alternatives = [];
  let primary = null;
  for (const e of embeds) {
    const embedUrl = e.embed_url || e.origin_url;
    const label = (e.host || e.provider || "Servidor") + (e.quality ? " · " + e.quality : "");
    if (!primary) {
      const direct = directOf(e);
      const s = direct || await viaResolver(embedUrl);
      if (s) { primary = { ...s, label }; continue; }
    } else {
      alternatives.push({ label, ref: lazyRef(embedUrl) });
    }
  }
  if (!primary) {
    throw kino.error("unavailable", "Ningún servidor pudo abrirse");
  }
  const out = {
    url: primary.url,
    headers: primary.headers,
    mime: primary.mime,
    label: primary.label,
  };
  if (primary.subtitles) out.subtitles = primary.subtitles;
  if (alternatives.length) out.alternatives = alternatives.slice(0, 8);
  return out;
}

export async function resolve(r) {
  const kino = getKino();

  // alternativa perezosa: resolver un único embed
  const lazy = parseLazy(r);
  if (lazy) {
    const direct = null; // una alternativa perezosa siempre es un embed a resolver
    const s = direct || await viaResolver(lazy);
    if (!s) throw kino.error("unavailable", "El servidor no respondió");
    return { url: s.url, headers: s.headers, mime: s.mime, subtitles: s.subtitles };
  }

  const p = ref.parse(r);
  if (p.kind === "channel") {
    const ch = await nova.channelStream(p.id, false);
    const url = ch && ch.primary_url;
    if (!url || /notice\.mp4/.test(url)) throw kino.error("unavailable", "Canal no disponible");
    const mime = /\.m3u8(\?|$)/i.test(url) ? "application/vnd.apple.mpegurl" : undefined;
    const out = { url, mime };
    if (Array.isArray(ch.backup_urls) && ch.backup_urls.length) {
      out.alternatives = ch.backup_urls.map((b) => ({ url: typeof b === "string" ? b : b.url })).filter((a) => a.url);
    }
    return out;
  }

  let resp;
  if (p.kind === "movie") resp = await nova.vodMovieSources(p.tmdbId, undefined, p.year);
  else if (p.kind === "episode") resp = await nova.vodEpisodeSources(p.tmdbId, p.season, p.episode, undefined, p.year);
  else if (p.kind === "animeEp") resp = await nova.vodEpisodeSources(p.tmdbId, p.season, p.episode, undefined, undefined, undefined, true);
  else throw kino.error("not_found");

  const embeds = embedsOf(resp);
  if (!embeds.length) throw kino.error("not_found", "Sin fuentes");
  return streamFromEmbeds(embeds);
}

export const _test = { directOf, embedsOf, lazyRef, parseLazy, lang, isTorrent };
