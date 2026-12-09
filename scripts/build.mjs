// Interface build: copy of the encryption WebAssembly module, esbuild bundle,
// then generation of renderer/THIRD_PARTY_LICENSES.txt from the packages actually bundled.
import { build } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const nm = join(root, "node_modules");

// 1) Matrix encryption WebAssembly module (loaded at run time)
mkdirSync(join(root, "renderer/pkg"), { recursive: true });
copyFileSync(join(nm, "@matrix-org/matrix-sdk-crypto-wasm/pkg/matrix_sdk_crypto_wasm_bg.wasm"), join(root, "renderer/pkg/matrix_sdk_crypto_wasm_bg.wasm"));

// 2) Bundle
const result = await build({
  entryPoints: [join(root, "src/app.js")],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "chrome130",
  outfile: join(root, "renderer/app.bundle.js"),
  loader: { ".wasm": "file" },
  define: { global: "globalThis" },
  metafile: true,
  logLevel: "info",
});

// 3) Third-party licences
const pkgs = new Set(["electron", "@matrix-org/matrix-sdk-crypto-wasm"]);
for (const input of Object.keys(result.metafile.inputs)) {
  const m = input.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
  if (m) pkgs.add(m[1]);
}
const out = [
  "Pticha — third-party licences",
  "=".repeat(60),
  "",
  "Pticha includes the following open-source software; their respective licences apply to these components.",
  "",
];
for (const p of [...pkgs].sort()) {
  const dir = join(nm, p);
  if (!existsSync(join(dir, "package.json"))) continue;
  const pj = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const lic = pj.license || pj.licenses?.[0]?.type || "?";
  out.push("-".repeat(60), `${p} ${pj.version || ""} — ${lic}`, typeof pj.homepage === "string" ? pj.homepage : "", "");
  for (const f of readdirSync(dir)) {
    if (/^(licen[cs]e|copying|notice)/i.test(f) && statSync(join(dir, f)).isFile()) out.push(readFileSync(join(dir, f), "utf8").trim(), "");
  }
}
out.push("-".repeat(60), "Feather Icons — MIT (some icon paths are derived from it)", "https://feathericons.com", "",
  readFileSync(join(root, "scripts/feather-LICENSE.txt"), "utf8").trim(), "");
writeFileSync(join(root, "renderer/THIRD_PARTY_LICENSES.txt"), out.join("\n"));
console.log(`Third-party licences: ${pkgs.size} packages + Feather Icons`);
