// Prueba offline del token attest: reproduce tokens reales capturados del Redmi.
// Mockea kino.crypto.hmac con el crypto de Node. Corre: node test/attest.test.mjs
import crypto from "node:crypto";
import assert from "node:assert";
import { makeAttest } from "../src/nova/attest.js";

const kino = {
  crypto: {
    hmac(algo, key, data, { outputEncoding } = {}) {
      return crypto.createHmac(algo, key).update(data, "utf8").digest(outputEncoding || "hex");
    },
  },
};

// Tokens reales capturados (build 21 y 22, flags 0).
assert.strictEqual(
  makeAttest(kino, { build: "21", ts: 1797543823, flags: 0 }),
  "21.1797543823.0.57YVAXi0u1J_bI0T1498w1N7YYAR0DLGnZ-C8OQY_jI",
);
assert.strictEqual(
  makeAttest(kino, { build: "22", ts: 1797543924, flags: 0 }),
  "22.1797543924.0.Lnth4dyWaz7fEwSEiPlzLXEfU58nGJCV7NyJJLIkewo",
);

// Forma general: build.ts.flags.<b64url sin '+' '/' '='>
const tok = makeAttest(kino, { ts: 1700000000 });
assert.match(tok, /^22\.1700000000\.0\.[A-Za-z0-9_-]+$/);

console.log("attest.test OK");
