// The Cine home on the phone: the hero carousel edge to edge under the floating pill and Search, then the rows. It is a pure view
// of `data` (src/data/home.js loads it by an event); without data it draws skeletons, or a retry banner when the load failed.
import { caps } from "./caps.js";
import { shell, snap, sp, SECTIONS } from "./shell.js";
import { heroSlides, heroView, heroSkeleton } from "./hero.js";
import { homeRows } from "./rows.js";

export const HOME_TICK = "homeTick"; // the timer event that loads the data (a state flag `homeLoad` keeps it running)
export const HOME_RETRY = "homeRetry";
const LOAD_MS = 1000; // Kino's shortest timer

const gen = (state) => { const n = Math.trunc(Number(state && state.homeGen)); return Number.isFinite(n) && n > 0 ? n : 0; };
/**
 * The load timer's event name: Retry gives it a new one ("homeTick", then "homeTick.<n>"), as Kino switches a timer off by name
 * after failed ticks. A name is ^[A-Za-z0-9._~-]{1,128}$.
 */
export const homeTickEvent = (state) => (gen(state) > 0 ? `${HOME_TICK}.${gen(state)}` : HOME_TICK);
/** Whether [name] is a load timer's event (any generation). */
export const isHomeTick = (name) => /^homeTick(\.\d+)?$/.test(String(name));
/** The next generation of the timer's name, for Retry. */
export const nextHomeGen = (state) => gen(state) + 1;

/** The root fields of a home screen: the load timer while `state.homeLoad` is set, or `waiting` (no data and no failure: a draw that never had one asked for). */
export const loadRoot = (state, waiting = false) => (state && state.homeLoad) || waiting ? { every: { ms: LOAD_MS, event: homeTickEvent(state) } } : {};

const railSkeleton = (n) => ({ type: "Column", key: "skel" + n, gap: 8, children: [
  { type: "Skeleton", key: `skelT${n}`, shape: "line", width: 120 },
  { type: "Row", key: `skelR${n}`, gap: 12, children: [1, 2, 3].map((i) => ({ type: "Skeleton", key: `sk${n}c${i}`, shape: "card", flex: 1 })) },
] });

/** The root fields of a section's screen: the load timer, and Back to the first section from any other one. */
export const sectionRoot = (state, section, waiting = false) => ({ ...loadRoot(state, waiting), ...(section === "home" ? {} : { onBack: "nav.home" }) });

/** The phone's three section buttons (the active one filled, the others plain), above the Top 10. */
const sectionTabs = (section) => ({ type: "Row", key: "sectionTabs", gap: 8, children: SECTIONS.map((s) => ({
  type: section === s.id ? "ElevatedButton" : "TextButton", key: "tab-" + s.id, labelText: s.label, labelTextEn: s.labelEn, flex: 1, onPressed: "nav." + s.id })) });

/** The home screen for [ctx] from [data] (or null while it is not in). `section` / `kind` let the sections reuse it. */
export function homeView(ctx, data, { section = "home", kind } = {}) {
  const c = caps(ctx);
  const state = (ctx && ctx.state) || {};
  // A padding is on Kino's spacing scale (at most 48 dp): the rows clear a side inset of up to 48 dp, with the 16 dp margin only up
  // to 32 (more than 48 dp is not a cutout any phone reports; the hero's text is positioned, so it clears whatever the inset is).
  const side = { top: 0, bottom: 0, start: sp(16 + c.insets.left), end: sp(16 + c.insets.right) };
  const slides = data ? heroSlides(data, kind) : [];
  const failed = !data && state.homeFailed === true;
  const head = slides.length ? heroView(ctx, slides) : data || failed ? { type: "Spacer", key: "heroGap", h: snap(c.insets.top + 56) } : heroSkeleton();
  const rows = [...(data ? homeRows(data, kind)
    : failed ? [{ type: "MaterialBanner", key: "loadFailed", role: "error", text: "No pudimos cargar el catálogo.", textEn: "We could not load the catalog.",
      action: { label: "Reintentar", labelEn: "Retry", onTap: HOME_RETRY } }]
      : [railSkeleton(1), railSkeleton(2)])];
  if (!(ctx && ctx.device === "tv")) { const i = rows.findIndex((r) => r.key === "top10"); rows.splice(i < 0 ? 0 : i, 0, sectionTabs(section)); }
  const body = { type: "SingleChildScrollView", key: "home-scroll", ...(c.immersive || (ctx && ctx.device === "tv") ? { positioned: { top: 0, left: 0, right: 0, bottom: 0 } } : { flex: 1 }), children: [
    head,
    { type: "Column", key: "homeRows", gap: 24, padding: side, crossAxisAlignment: "stretch", children: rows },
    { type: "Spacer", key: "homeEnd", h: snap(c.insets.bottom + 16) },
  ] };
  return shell(ctx, { section, body, root: sectionRoot(state, section, !data && !failed), inset: false });
}
