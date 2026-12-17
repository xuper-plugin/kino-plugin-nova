// NOVA has no wordmark picture: the screens draw "NOVA" as a Text node (shell.js), so it needs no network and no host.
// Kino draws no gradient and no outlined text: the scrims and the Top 10 numbers are small PNGs rendered by
// scripts/render-ui-art.mjs (src/ui/art.js). They are wide or tall on purpose: an Image of `fit: cover` in a box shows the
// ramp whole whatever the box (see the script).
import { SCRIM_DOWN, SCRIM_TOP, SCRIM_RIGHT, NUMBERS } from "./art.js";
/** A ramp from transparent (top) to the page's #0B0A10 (bottom), 1024 x 64. */
export const scrimDown = () => SCRIM_DOWN;
/** A ramp from #0B0A10 (left) to transparent (right), 64 x 256. */
/** A ramp from #0B0A10 at 0.88 (top) to transparent (bottom), 16 x 64. */
export const scrimTop = () => SCRIM_TOP;
export const scrimRight = () => SCRIM_RIGHT;
/** The outlined number 1 to 10 as `{ url, aspect }` (outline #6E6690, fill the page's colour); null outside 1..10. */
export const numberArt = (n) => { const a = NUMBERS[Math.trunc(Number(n)) - 1]; return a ? { url: a[0], aspect: a[1] } : null; };
