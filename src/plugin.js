// Entrada del plugin NOVA: cablea los hooks de Kino con los módulos.
// Se empaqueta a /plugin.js con esbuild (scripts/build.mjs).

import { home as homeRows, search as doSearch, browse as doBrowse } from "./catalog.js";
import { episodes as doEpisodes } from "./episodes.js";
import { resolve as doResolve } from "./resolve.js";
import { liveCategories as liveCats, liveChannels as liveChans, liveSearch as liveSrch } from "./channels.js";

export async function home() { return homeRows(); }
export async function search(query) { return doSearch(query); }
export async function browse(ref, cursor) { return doBrowse(ref, cursor); }
export async function episodes(ref) { return doEpisodes(ref); }
export async function resolve(ref) { return doResolve(ref); }

export async function liveCategories() { return liveCats(); }
export async function liveChannels(arg) { return liveChans(arg || {}); }
export async function liveSearch(arg) { return liveSrch(arg || {}); }

export { section, screen, screenEvent } from "./ui/screen.js";
export { panel, panelAction } from "./ui/panel.js";
export { trailer } from "./trailer.js";
