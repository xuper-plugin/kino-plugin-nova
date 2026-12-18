// resolve(ref) -> Stream de Kino. Decide por fuente: VOD directo se reproduce tal
// cual; un embed (voe, mxdrop, vidlink...) se manda al kino-resolver instalado.
// Flujo real capturado de com.nova.streaming (película Dune): vod/sources -> embeds.

import { nova } from "./nova/api.js";
import { ref } from "./model.js";

const PLAYER_UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Mobile Safari/537.36";
const TORRENT = /magnet:|torrent|torrentio|comet|mediafusion|debrid/i;

// Hosts que el kino-resolver sabe abrir (33 extractores). Los demás embeds de NOVA
// (vidlink, moviesapi, vidzee, castletv, unlimplay, netmirror, mapple...) van al
// resolver propio de NOVA (unified/episode-sources). Se priorizan estos primero.
const RESOLVER_HOSTS = /voe|streamwish|streamtape|mp4upload|vidoza|uqload|vidmoly|streamvid|fastream|streamhide|supervideo|ok\.ru|okru|zures|goodstream|nupload|mixdrop|mxdrop|wolfstream|lulustream|gamovideo|doodstream|dood|filemoon|hexload|savefiles|rpmvid|sendvid|turboembed|vidguard|vidara|yandex|abyss|hubcloud/i;

function knownToResolver(embed) {
  return RESOLVER_HOSTS.test((embed.embed_url || embed.origin_url || "") + " " + (embed.host || "") + " " + (embed.provider || ""));
}

function getKino() {
  return globalThis.kino;
}

// Streams servidos por el backend de NOVA (proxy): sus segmentos exigen el header
// X-Nova-Segmentos (reversado del player; es el único header propio de la app).
const NOVA_STREAM_HOST = /^https?:\/\/[^/]*(syntorq\.com|nova-tv-oficial\.com)/i;
function withNovaHeaders(s) {
  if (s && s.url && NOVA_STREAM_HOST.test(s.url)) {
    s.headers = { ...(s.headers || {}), "X-Nova-Segmentos": "desenvolver" };
    if (!s.headers["User-Agent"]) s.headers["User-Agent"] = PLAYER_UA;
  }
  return s;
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

// --- Canales en vivo (reversado de nb2.b()): el backend ya da primary_url lista;
// el cliente solo inyecta UA de navegador + Referer/Origin del host y prueba primary + backups.
const CHANNEL_UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

function channelHeaders(url) {
  const m = /^(https?:)\/\/([^/]+)/i.exec(url || "");
  if (!m) return { "User-Agent": CHANNEL_UA };
  return { "User-Agent": CHANNEL_UA, Referer: m[1] + "//" + m[2] + "/", Origin: m[1] + "//" + m[2] };
}

function channelMime(url) {
  if (/\.mpd(\?|$)/i.test(url)) return "application/dash+xml";
  if (/\.m3u8(\?|$)/i.test(url)) return "application/vnd.apple.mpegurl";
  return undefined;
}

function channelStreamOf(url) {
  return { url, mime: channelMime(url), headers: channelHeaders(url) };
}

function channelCandidates(ch) {
  const out = [];
  const add = (u) => { if (u && !/notice\.mp4/.test(u)) out.push(u); };
  add(ch && ch.primary_url);
  for (const b of (ch && ch.backup_urls) || []) add(typeof b === "string" ? b : b && b.url);
  return out;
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

// Fallback: resolver propio de NOVA (server-side) para hosts que el kino-resolver no abre.
async function viaNovaServer(embedUrl) {
  let resp;
  try {
    resp = await nova.unifiedResolve(embedUrl);
  } catch {
    return null;
  }
  const list = (resp && resp.sources) || [];
  const usable = list.filter((x) => x && (x.url || x.file) && x.supported !== false && !isTorrent({ url: x.url || x.file }));
  const s = usable.find((x) => /\.m3u8(\?|$)/i.test(x.url || x.file) || x.type === "hls") || usable[0];
  if (!s) return null;
  const url = s.url || s.file;
  const headers = { Referer: embedUrl, "User-Agent": PLAYER_UA };
  const mime = s.type === "hls" || /\.m3u8(\?|$)/i.test(url) ? "application/vnd.apple.mpegurl"
    : s.type === "dash" || /\.mpd(\?|$)/i.test(url) ? "application/dash+xml" : undefined;
  return { url, headers, mime };
}

// Abre un embed: primero el kino-resolver; si no puede, el resolver propio de NOVA.
async function resolveOne(embedUrl) {
  return withNovaHeaders((await viaResolver(embedUrl)) || (await viaNovaServer(embedUrl)));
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
  const pri = (e) => (e.priority == null ? 999 : e.priority);
  // directos primero, luego hosts que el kino-resolver conoce, luego el resto; y por prioridad.
  return list.filter((e) => e && (e.embed_url || e.origin_url) && !isTorrent(e))
    .sort((a, b) => {
      const da = a.origin_url && !a.requires_extraction ? 0 : 1;
      const db = b.origin_url && !b.requires_extraction ? 0 : 1;
      if (da !== db) return da - db;
      const ka = knownToResolver(a) ? 0 : 1;
      const kb = knownToResolver(b) ? 0 : 1;
      if (ka !== kb) return ka - kb;
      return pri(a) - pri(b);
    });
}

const MAX_TRIES = 6;          // cuántos embeds abrimos ya mismo (megavideo: tope + presupuesto)
const TRY_BUDGET_MS = 12000;  // tras esto, el resto se ofrece como alternativa perezosa
const EXPIRES_S = 3600;       // las URLs de VOE/etc. caducan: Kino re-resuelve al expirar

// Construye el Stream de Kino: abre la 1ª que pueda (con presupuesto) y ofrece el resto
// como copias perezosas; las que se intentaron y fallaron van al final.
async function streamFromEmbeds(embeds) {
  const kino = getKino();
  const started = Date.now();
  const ok = [];     // aún no probadas (candidatas limpias para alternativas)
  const bad = [];    // probadas y fallaron -> al final
  let primary = null;
  let tries = 0;
  for (const e of embeds) {
    const embedUrl = e.embed_url || e.origin_url;
    const label = (e.host || e.provider || "Servidor") + (e.quality ? " · " + e.quality : "");
    if (!primary && tries < MAX_TRIES && Date.now() - started < TRY_BUDGET_MS) {
      const direct = withNovaHeaders(directOf(e));
      if (!direct) tries++;
      const s = direct || await resolveOne(embedUrl);
      if (s) { primary = { ...s, label }; continue; }
      bad.push({ label, ref: lazyRef(embedUrl) }); // se intentó y falló
    } else {
      ok.push({ label, ref: lazyRef(embedUrl) });
    }
  }
  if (!primary) throw kino.error("unavailable", "Ningún servidor pudo abrirse");
  const out = {
    url: primary.url,
    headers: primary.headers,
    mime: primary.mime,
    label: primary.label,
    expiresInSeconds: EXPIRES_S,
  };
  if (primary.subtitles) out.subtitles = primary.subtitles;
  const alternatives = [...ok, ...bad].slice(0, 8); // no probadas primero, las fallidas al final
  if (alternatives.length) out.alternatives = alternatives;
  return out;
}

export async function resolve(r) {
  const kino = getKino();

  // alternativa perezosa: resolver un único embed
  const lazy = parseLazy(r);
  if (lazy) {
    const s = await resolveOne(lazy); // kino-resolver, con fallback al server de NOVA
    if (!s) throw kino.error("unavailable", "El servidor no respondió");
    return { url: s.url, headers: s.headers, mime: s.mime, subtitles: s.subtitles, expiresInSeconds: EXPIRES_S };
  }

  const p = ref.parse(r);
  if (p.kind === "channel") {
    const ch = await nova.channelStream(p.id, false);
    const urls = channelCandidates(ch);  // primary_url + backup_urls, sin vacíos ni notice.mp4
    if (!urls.length) throw kino.error("unavailable", "Canal no disponible");
    const out = channelStreamOf(urls[0]);
    // En vivo Kino ignora alternatives, pero las dejamos por si acaso.
    if (urls.length > 1) out.alternatives = urls.slice(1).map((u) => { const s = channelStreamOf(u); return { url: s.url, mime: s.mime, headers: s.headers }; });
    return out;
  }

  let resp;
  if (p.kind === "movie") resp = await nova.vodMovieSources(p.tmdbId, p.title, p.year);
  else if (p.kind === "episode") resp = await nova.vodEpisodeSources(p.tmdbId, p.season, p.episode, p.title, p.year);
  else if (p.kind === "animeEp") resp = await nova.vodEpisodeSources(p.tmdbId, p.season, p.episode, p.title, undefined, undefined, true);
  else throw kino.error("not_found");

  const embeds = embedsOf(resp);
  if (!embeds.length) throw kino.error("not_found", "Sin fuentes");
  return streamFromEmbeds(embeds);
}

export const _test = { directOf, embedsOf, lazyRef, parseLazy, lang, isTorrent };
