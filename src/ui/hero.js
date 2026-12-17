// The Cine hero: a carousel of the featured titles, edge to edge under the floating controls, with the title, a line about it and
// the two buttons ("Ver ahora" plays, "Más info" opens the title page). The slides come from the Top 10 row of the snapshot, or from
// the first titles with a backdrop when it has none.
import { caps } from "./caps.js";
import { scrimDown } from "./brand.js";

export const MAX_HERO = 5;
export const HERO_H = 480; // dp, on Kino's size scale
const KIND_NAME = { movie: ["Película", "Movie"], series: ["Serie", "Series"] };

/** The line about a card: "Película · 2020 · Drama" (type, year, first genre) and its languages, in both languages of the app. */
export function lineOf(data, c) {
  const [kes, ken] = KIND_NAME[c.kind] || KIND_NAME.movie;
  const g = data && data.genre && data.genre[c.id] ? data.genre[c.id] : ""; // the first genre's name
  return {
    g,
    sub: [kes, c.year, g || null].filter(Boolean).join(" · "),
    subEn: [ken, c.year, g || null].filter(Boolean).join(" · "),
    text: data && data.overview && data.overview[c.id] ? data.overview[c.id] : "",
  };
}

/** The titles of the section's `top10` row (the trending titles), or `[]`. */
export function trendingOf(data) {
  const row = data && Array.isArray(data.rows) ? data.rows.find((r) => r.id === "top10") : null;
  return row ? row.items : [];
}

/** Up to MAX_HERO slides: the Top 10 row's titles with a backdrop (else the first titles with one), each with its synopsis. */
export function heroSlides(data, kind) {
  const withPic = (l) => l.filter((c) => c && c.backdrop);
  let list = withPic(trendingOf(data));
  const curated = list.length > 0;
  if (!curated) list = withPic((data && Array.isArray(data.fresh) ? data.fresh : []).filter((c) => !(kind === "m" && c.kind !== "movie") && !(kind === "s" && c.kind !== "series")));
  return list.slice(0, MAX_HERO).map((c, i) => ({
    id: c.id, ref: c.ref, kind: c.kind, title: c.title, backdrop: c.backdrop, ...lineOf(data, c),
    tag: curated ? `TENDENCIA #${i + 1}` : "NUEVO", tagEn: curated ? `TRENDING #${i + 1}` : "NEW",
  }));
}

const twin = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });
const titleGo = (s) => ({ ref: s.ref, kind: s.kind, id: s.id, title: s.title });

/**
 * What "Ver ahora" does: `go.play` of the title's own ref, a movie's or a series' `s:<id>` (the same verb as Kino's play slot on
 * the TV). Kino opens a series' page, where it offers to go on from the episode in the history: a screen's go cannot start one of
 * the plugin's own episodes (`e:` refs), so none is named here.
 */
export function watchAction(s) {
  return { go: { play: titleGo(s) } };
}
const FILL = { top: 0, left: 0, right: 0, bottom: 0 };

/** One slide: the backdrop, a scrim that fades into the page, then the tag, title, line and buttons at the bottom. */
function slide(s, c) {
  const pad = (side) => 20 + c.insets[side];
  return { type: "Stack", key: "slide-" + s.id, h: HERO_H, onTap: { go: { title: titleGo(s) } }, children: [
    { type: "Image", key: "slideImage-" + s.id, url: s.backdrop, fit: "cover", h: HERO_H, alt: s.title, altEn: s.title, positioned: FILL },
    { type: "Image", key: "scrim-" + s.id, url: scrimDown(), fit: "cover", h: 240, alt: "", altEn: "", positioned: { left: 0, right: 0, bottom: 0, height: 240 } },
    { type: "Column", key: "slideText-" + s.id, gap: 12, positioned: { left: pad("left"), right: pad("right"), bottom: 16 }, children: [
      { type: "Row", key: "slideTagBox-" + s.id, alignSelf: "start", padding: { x: 8, y: 4 }, radius: "small", background: "primary", children: [
        { type: "Text", key: "slideTag-" + s.id, style: "label", bold: true, ...twin(s.tag, s.tagEn) }] },
      { type: "Text", key: "slideTitle-" + s.id, style: "h1", bold: true, maxLines: 2, text: s.title, textEn: s.title },
      { type: "Text", key: "slideSub-" + s.id, style: "caption", color: "muted", maxLines: 1, text: s.sub, textEn: s.subEn },
      ...(s.text ? [{ type: "Text", key: "slideText2-" + s.id, style: "caption", color: "muted", maxLines: 2, text: s.text, textEn: s.text }] : []),
      { type: "Row", key: "slideButtons-" + s.id, gap: 8, crossAxisAlignment: "center", children: [
        { type: "ElevatedButton", key: "watch-" + s.id, flex: 1, icon: "play", ...twin("Ver ahora", "Watch now", "labelText"), onPressed: watchAction(s) },
        { type: "TextButton", key: "info-" + s.id, ...twin("Más info", "More info", "labelText"), onPressed: { go: { title: titleGo(s) } } },
      ] },
    ] },
  ] };
}

/**
 * The hero node for [slides]: one slide alone, else a pager that turns by itself.
 * The pager's key carries the number of slides: Kino's pager keeps the count of its first drawing.
 */
export function heroView(ctx, slides) {
  const c = caps(ctx);
  const nodes = slides.map((s) => slide(s, c));
  return nodes.length === 1 ? nodes[0] : { type: "PageView", key: "hero" + nodes.length, autoPlayMs: 6000, h: HERO_H, children: nodes };
}

/** What stands in for the hero while the data is not in. */
export const heroSkeleton = () => ({ type: "Skeleton", key: "heroSkeleton", shape: "block", height: HERO_H });
