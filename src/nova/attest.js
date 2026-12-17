// Token de atestación de NOVA (X-Nova-Attest).
//
// NO es Play Integrity: es un HMAC-SHA256 client-side, reversado de com.nova.streaming
// (clase `ze.a()`), verificado byte a byte contra tokens reales de build 21 y 22.
//
//   token = "{build}.{ts}.{flags}.{base64url_nopad(HMAC)}"
//   msg   = "{pkg}|{build}|{ts}|{sigHash}|{flags}"   key = SECRET (utf-8)
//
// Se genera dentro del plugin con kino.crypto.hmac (nativo). `kino` se inyecta
// para poder probarlo fuera de Kino con el crypto de Node.

const SECRET = "ae2358c2ed243c6468030e4ff4e5ff7134bd3e78fd2a96a1a701504c73a19402";
const SIG_HASH = "1e3383d1088402da36d0580aa82e8ce4d622357ddc0d06204d416fdc54b8f97d";
const PKG = "com.nova.streaming";

export const NOVA_BUILD = "22"; // versión vigente (1.3.0); 21 también funciona

function b64url(b64) {
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// kino: el objeto global de Kino (usa kino.crypto.hmac). build/ts/flags opcionales.
export function makeAttest(kino, { build = NOVA_BUILD, ts, flags = 0 } = {}) {
  const t = ts == null ? Math.floor(Date.now() / 1000) : ts;
  const msg = PKG + "|" + build + "|" + t + "|" + SIG_HASH + "|" + flags;
  const b64 = kino.crypto.hmac("sha256", SECRET, msg, { outputEncoding: "base64" });
  return build + "." + t + "." + flags + "." + b64url(b64);
}
