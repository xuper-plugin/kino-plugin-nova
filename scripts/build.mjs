// Bundles src/plugin.js. The manifest is inlined, so its `signature` is dropped here: otherwise signing would change the
// bundle that was just signed and the signature could never match a rebuild.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

await build({
  entryPoints: ["src/plugin.js"], bundle: true, format: "esm", target: "es2020", outfile: "plugin.js",
  plugins: [{
    name: "manifest-without-signature",
    setup(b) {
      b.onLoad({ filter: /kino-plugin\.json$/ }, (a) => {
        const { signature, ...m } = JSON.parse(readFileSync(a.path, "utf8"));
        return { contents: JSON.stringify(m), loader: "json" };
      });
    },
  }],
});
