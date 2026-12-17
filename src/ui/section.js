// The Cine sections: Películas / Series (a tab of the snapshot) are the home's hero and rows over that tab's rows; Seguir viendo is a
// grid. They are pure views of HomeData (src/data/home.js loads it by an event) and `sectionTree` keeps the last tree of each section.
import { caps } from "./caps.js";
import { shell } from "./shell.js";
import { homeView, sectionRoot } from "./home.js";
import { tvHomeView } from "./tv.js";

const KIND = { "kind.m": ["m", "movie"], "kind.s": ["s", "series"] };
const twin = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });

/**
 * What a section draws, in the shape of the home's data: a kind has its tab's rows (`data.m` / `data.s`) after the history of
 * that kind, and no mood tiles in Series (they are movie genres). `null` while there is no data, or for a key that is no section.
 */
export function sectionData(data, key) {
  if (!data || !Array.isArray(data.rows)) return null;
  if (key === "home") return data;
  const k = KIND[key];
  if (!k || !data[k[0]]) return null;
  return { ...data, rows: data[k[0]].rows, fresh: data[k[0]].fresh, ...(k[0] === "s" ? { noMoods: true } : {}) };
}

const emptyView = (ctx, section) => shell(ctx, { section, root: sectionRoot(ctx && ctx.state, section), body: { type: "Column", key: "sectionEmpty", flex: 1, mainAxisAlignment: "center", crossAxisAlignment: "center", padding: 24, gap: 8, children: [
  { type: "Text", key: "sectionEmptyText", style: "h5", textAlign: "center", ...twin("Todavía no hay títulos aquí.", "No titles here yet.") },
  { type: "Text", key: "sectionEmptyHint", style: "caption", color: "muted", textAlign: "center", ...twin("Vuelve en un rato o toca Recargar.", "Come back later or tap Reload.") }] } });

/** The screen of a kind section ("kind.m", "kind.s") from [data]; the loading view while there is none. */
export function sectionView(ctx, data, key) {
  const d = sectionData(data, key);
  const kind = KIND[key] ? KIND[key][0] : undefined;
  const view = ctx && ctx.device === "tv" ? tvHomeView : homeView;
  if (data && d && !d.rows.length && !d.fresh.length) return emptyView(ctx, key);
  return view(ctx, d, { section: key, kind });
}

// ---- the tree cache ----

const CACHE_MAX = 24;
const cache = new Map();
/** What the tree of [data] depends on: the load (at) and the history (seenAt). */
export const dataVersion = (data) => (data ? JSON.stringify([data.at]) : "none");
const cacheKey = (ctx, section, data) => JSON.stringify([section, (ctx && ctx.device) || "phone", caps(ctx), dataVersion(data)]);
/** Forgets the kept trees (tests start clean). */
export const clearTreeCache = () => cache.clear();

/**
 * The tree of [section] ("home", "kind.m", "kind.s") for [ctx] from [data], kept per
 * (section, device, caps, data version): a revisit with the same data is the same object. A tree that depends on the state
 * (the load timer, no data yet) is built each time.
 */
export function sectionTree(ctx, data, section) {
  if (section !== "home" && !KIND[section]) section = "home";
  const build = () => (section === "home" ? ((ctx && ctx.device) === "tv" ? tvHomeView(ctx, data) : homeView(ctx, data))
    : sectionView(ctx, data, section));
  const state = (ctx && ctx.state) || {};
  if (!data || state.homeLoad || state.homeFailed) return build();
  const key = cacheKey(ctx, section, data);
  const hit = cache.get(key);
  if (hit) return hit;
  const tree = build();
  cache.set(key, tree);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return tree;
}
