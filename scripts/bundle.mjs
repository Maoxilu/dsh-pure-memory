import { readFile, writeFile, mkdir, cp, access } from "node:fs/promises";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

import { pathToFileURL } from "node:url";
const manifest = JSON.parse(await readFile("package.json", "utf8"));
assert.equal(manifest.name, "dsh-pure-memory");
assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
const out = resolve("release", manifest.name + "-" + manifest.version);
const { scripts, devDependencies, ...production } = manifest;
await mkdir(out, { recursive: true });
for (const path of ["cordis.patch.yml", "icon.svg", "locale", "dist/src"]) {
  await cp(path, join(out, path), { recursive: true });
}
await writeFile(join(out, "package.json"), JSON.stringify(production, null, 2) + "\n");
for (const path of Object.values(production.exports)) {
  for (const locale of ["zh", "en"]) await access(join(out, path.replace("*", locale)));
}
await import(pathToFileURL(join(out, production.exports["."])).href);
const client = await readFile(join(out, production.exports["./client"]), "utf8");
assert.match(client, /window\.__ModuleLoader__\.load/);
assert.doesNotMatch(client, /^export /m);
console.log("DSH local plugin directory:", out);
