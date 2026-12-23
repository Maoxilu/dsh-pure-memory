import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const {scripts, devDependencies, ...pkg}=JSON.parse(await readFile("package.json","utf8"));
assert.equal(pkg.name,"dsh-pure-memory");
assert.match(pkg.version,/^\d+\.\d+\.\d+-min\.\d+$/);
const out=resolve("release",pkg.name+"-"+pkg.version);
await mkdir(join(out,"dist/src"),{recursive:true});
for(const name of ["book","collect","host","index","client"]){
  const file="dist/src/"+name+".js";
  await cp(file,join(out,file));
}
for(const file of ["icon.svg","cordis.patch.yml","locale"])await cp(file,join(out,file),{recursive:true});
await writeFile(join(out,"package.json"),JSON.stringify(pkg,null,2)+"\n");
await import(pathToFileURL(join(out,pkg.exports["."])).href);
const client=await readFile(join(out,pkg.exports["./client"]),"utf8");
assert.match(client,/window\.__ModuleLoader__\.load/);
assert.doesNotMatch(client,/^export /m);
console.log("Built",pkg.name,pkg.version);
