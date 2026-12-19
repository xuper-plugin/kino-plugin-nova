// Pantalla de NOVA: el home inmersivo (hero con carrusel, Top 10 con números, filas de pósters, tiles de exploración) portado de
// xuper-plugin/kino-plugin-latino, alimentado por el catálogo NOVA (src/data/home.js). La pantalla estándar (src/std) queda solo
// para el gate del resolver (needsResolver) y los eventos que no son del home.
import { makeStandardScreen } from "../std/index.js";
import { tgOpen, tgPlainHome, tgDecorate, tgHandle } from "../std/telegram.js"; // Telegram welcome + button (remote switch)
import { home } from "../catalog.js";
import { sectionTree } from "./section.js";
import { menuView, fromOf } from "./menu.js";
import { isSection, navSection } from "./shell.js";
import { isHomeTick, HOME_TICK, HOME_RETRY, nextHomeGen } from "./home.js";
import { readHome, homeStale, loadHome } from "../data/home.js";

export const RESOLVER_REPO = "xuper-plugin/kino-plugin-kino-resolver";
const TAB_ROWS = {
  inicio: null, // todas
  peliculas: ["trending-movies", "movies"],
  series: ["popular-series", "recent-series", "anime"],
};
const TABS = [
  { id: "inicio", label: "Inicio", labelEn: "Home" },
  { id: "peliculas", label: "Películas", labelEn: "Movies" },
  { id: "series", label: "Series", labelEn: "Series" },
];
async function loadTab(tab) {
  const ids = TAB_ROWS[tab];
  const rows = await home();
  return { rows: ids ? rows.filter((r) => ids.includes(r.id)) : rows };
}

/** `section({ tab })`: la sección propia de NOVA (pestañas Inicio, Películas, Series). */
export async function section(arg) {
  const tab = arg && Object.hasOwn(TAB_ROWS, arg.tab) ? arg.tab : "inicio";
  const { rows } = await loadTab(tab);
  const out = { tabs: TABS, tab, rows };
  const star = rows.flatMap((r) => r.items).find((i) => i.backdrop && i.overview);
  if (tab === "inicio" && star) out.hero = { title: star.title, text: star.overview.slice(0, 160), image: star.backdrop };
  return out;
}

// std solo pinta el gate de instalación del resolver (y atiende sus eventos).
let std = null;
const standard = () => (std ??= makeStandardScreen({
  kino: globalThis.kino, name: "NOVA", nameEn: "NOVA", needsResolver: true, hasSettings: false, tmdbPictures: false,
  tabs: TABS, loadTab,
}));

export async function screen(ctx) {
  await null;
  const c = ctx && typeof ctx === "object" ? ctx : {};
  // sin el resolver instalado la pantalla es su gate de instalación
  if (!(c.installed && c.installed[RESOLVER_REPO])) return standard().screen(c);
  // un nombre de sección que no es ninguna (estado viejo) es la primera, nunca una carga sin fin
  const sec = isSection((c.state || {}).section) ? c.state.section : "home";
  if (sec === "menu") return menuView(c);
  const data = readHome();
  const st = c.state || {};
  const stale = data && !st.homeLoad && !st.homeFailed && homeStale();
  const tree = sectionTree(stale ? { ...c, state: { ...st, homeLoad: true } } : c, data, sec);
  return sec === "home" ? tgDecorate(tree, c) : tree;
}

/** Un evento "nav.<sección>" elige sección. */
function navigate(ev, sec) {
  const state = (ev && ev.state) || {};
  return { state: { section: sec, homeLoad: homeStale(), homeFailed: false,
    ...(sec === "menu" ? { from: fromOf({ from: state.section === "menu" ? state.from : state.section }) } : {}) } };
}

export async function screenEvent(ev) {
  await null;
  const e = ev && typeof ev === "object" ? ev : {};
  const raw = e.name != null ? e.name : e.event;
  const name = isHomeTick(raw) ? HOME_TICK : raw;
  const state = e.state || {};
  try {
    switch (name) {
      case "open":
        // no switch read while the resolver gate is what the person sees
        if (!(e.installed && e.installed[RESOLVER_REPO])) return { state: { homeLoad: homeStale(), homeFailed: false } };
        return tgOpen({ state: { homeLoad: homeStale(), homeFailed: false } }, e, { id: "nova", kino: globalThis.kino, allowWelcome: tgPlainHome(e) });
      case "tgJoin":
        return tgHandle(e);
      case HOME_TICK:
        try { await loadHome({ force: state.homeForce === true }); return { state: { homeLoad: false, homeFailed: false, homeForce: false } }; } catch {
          return { state: { homeLoad: false, homeFailed: true, homeForce: false } };
        }
      case HOME_RETRY:
        return { state: { homeLoad: true, homeFailed: false, homeForce: true, homeGen: nextHomeGen(state) } };
      case "refreshHome":
        return { state: { homeLoad: true, homeFailed: false, homeForce: true, homeGen: nextHomeGen(state) },
          toast: { text: "Actualizando…", textEn: "Updating…", role: "info" } };
      case "close_screen":
        return { close: true };
      default:
        if (name === "nav" && typeof e.value === "string") return screenEvent({ ...e, name: "nav." + e.value }); // pestañas de la TV
        if (navSection(name)) return navigate(e, navSection(name));
        return (await standard().screenEvent(e)) || {};
    }
  } catch {
    return { state: { homeLoad: false } };
  }
}
