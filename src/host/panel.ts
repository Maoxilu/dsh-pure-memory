import { realpath } from "node:fs/promises";
import { layers, type Binding, type Layer, type WorkspaceConfig } from "../types.js";
import { isVaultId, workspaceKey } from "../core/path-norm.js";
import { validNote } from "../core/gatekeeper.js";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { names } from "../core/files.js";
import { MemoryStore } from "../core/store.js";
import { resolveWorkspace } from "../core/matrix.js";
import type { Matrix, Preset } from "../types.js";
import { defaultPolicy, discover, displayName, initial, personal, presets } from "./defaults.js";
import type { Runtime } from "./runtime.js";
import { forget, items, remember, routeVaults } from "./storage.js";
import { hash } from "./extract.js";

export const endpoint = "/api/pure-memory.settings";
function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
function readBinding(raw: unknown): Binding | null {
  if (raw === null) return null;
  const b = raw as Partial<Binding>;
  if (!isVaultId(b?.vault) || (b.mode !== "ro" && b.mode !== "rw")) throw new Error("Invalid binding");
  return { mode: b.mode, vault: b.vault };
}

/** Registered only on DSH's owner-only exact Fetch endpoint. No arbitrary file paths. */
export async function panel(runtime: Runtime, request: Request) {
  if (request.method !== "POST" || request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return reply({ error: "invalid" }, 400);
  try {
    const input = await request.json() as Input;
    if (["dashboard","setup","configure","create","browse","page","write","remove"].includes(input.action))
      return await runtime.serial(() => dashboard(runtime, input));

    const registry = runtime.ctx.workspaceRegistry.list();
    if (input.action === "list") return reply(registry.map(({ path, title }) => ({
      path, title, suggested: "ws-" + hash(workspaceKey(path) ?? path).slice(0, 12),
    })));
    const workspace = registry.find(w => w.path === input.cwd);
    if (!workspace || !workspaceKey(workspace.path)) return reply({ error: "invalid" }, 400);
    const cwd = await realpath(workspace.path);
    if (workspaceKey(cwd) !== workspaceKey(workspace.path)) return reply({ error: "invalid" }, 400);
    return await runtime.serial(async () => {
      const { store, tag, automatic, preferences } = await runtime.state.binding(cwd);
      if (input.action === "read") {
        const archive = store.route.archive;
        const recovery = await store.recover().catch(() => "error");
        if (recovery === "deletion") await runtime.invalidate(routeVaults(store.route));
        const health = recovery === "ok" ? runtime.health.get(cwd) ?? "ready" : recovery;
        return reply({ route: preferences, tag, automatic, health, enabled: !!(archive || store.route.profile || store.route.recent) });
      }
      if (input.tag !== tag) return reply({ error: "changed" }, 409);
      if (input.action === "save") {
        if (typeof input.enabled !== "boolean") return reply({ error: "invalid" }, 400);
        const row: WorkspaceConfig = { enabled: input.enabled, automatic: input.enabled && input.automatic === true };
        for (const layer of layers) row[layer] = readBinding(input.route?.[layer]);
        await runtime.configure(cwd, row);
        return reply({ ok: true });
      }
      const layer = input.layer;
      if (!layer || !layers.includes(layer) || !store.route[layer]) return reply({ error: "denied" }, 403);
      if (input.action === "items") return reply(await items(store, layer));
      if (store.route[layer]?.mode !== "rw") return reply({ error: "denied" }, 403);
      if (input.action === "forget" && typeof input.key === "string") {
        await runtime.invalidate(new Set([store.route[layer]!.vault]), layer);
        await forget(store, layer, input.key);
        return reply({ ok: true });
      }
      if (input.action === "add" && typeof input.text === "string") {
        const text = input.text.trim();
        if (!validNote(text) || [...text].length > 300) return reply({ error: "filtered" }, 422);
        const key = await remember(store, layer, text, input.key ? { replaces: input.key } : {});
        if (key) await runtime.refresh(store.route[layer]!.vault, layer);
        return key ? reply({ ok: true }) : reply({ error: "duplicate" }, 409);
      }
      return reply({ error: "invalid" }, 400);
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Capacity") return reply({error:"full"}, 422);
    if (error instanceof Error && error.message === "Stale correction") return reply({error:"changed"},409);
    return reply({ error: "failed" }, 400);
  }
}

interface Input {
  action: string; cwd?: string; layer?: Layer; tag?: string; key?: string; text?: string;
  enabled?: boolean; automatic?: boolean; route?: Record<Layer, unknown>;
  policy?: Preset | "follow" | "custom" | "off";
  page?: number; query?: string; history?: boolean;
  vault?: string; preset?: Preset | "off"; version?: string; name?: string;
}

async function catalog(root: string, matrix: Matrix) {
  const result = new Map([["main", "共享记忆"]]);
  for (const [id, title] of Object.entries(matrix.names ?? {}))
    if (isVaultId(id)) result.set(id, title);
  for (const [cwd, row] of Object.entries(matrix.workspaces)) {
    const route = resolveWorkspace({workspaces:{[cwd]:{...row, enabled:true}}}, cwd);
    for (const id of routeVaults(route)) if (!result.has(id)) result.set(id, id);
  }
  for (const id of await names(join(root, "vaults"))) if (isVaultId(id) && !result.has(id)) result.set(id, id);
  return result;
}

async function dashboard(runtime: Runtime, input: Input) {
  const {state} = runtime;
  const matrix = await state.matrix();
  const registry = runtime.ctx.workspaceRegistry.list();
  await discover(runtime, matrix);
  const banks = await catalog(state.root, matrix);
  const version = hash(JSON.stringify(matrix));
  if (input.action === "dashboard") {
    const legacyNames = new Map(registry.map(w => [personal(w.path), displayName(w.title)]));
    const used = new Set<string>();
    let anonymous = 0;
    const labels = [...banks].map(([id,label]) => {
      let name = legacyNames.get(id) || displayName(label);
      if (/^ws-[a-f0-9]{12}$/i.test(name)) name = "旧记忆库 " + (++anonymous);
      let unique = name;
      for (let n = 2; used.has(unique); n++) unique = name + " (" + n + ")";
      used.add(unique);
      return {id, name:unique};
    });
    const spaces = registry.map(({path, title}) => {
      const row = Object.entries(matrix.workspaces).find(([p]) => workspaceKey(p) === workspaceKey(path))?.[1];
      const route = resolveWorkspace({workspaces:{[path]:{...row, enabled:true}}}, path);
      const active = resolveWorkspace(matrix, path);
      return { path, title: displayName(title) || path, configured: !!row, enabled: !!routeVaults(active).size,
        policy: row?.policy ?? (row?.enabled ? "custom" : "off"),
        health: runtime.health.get(path), route: Object.fromEntries(layers.map(l => {
          const target = route[l];
          return [l, target && {vault:target.vault, mode:row?.automatic ? target.mode : "ro"}];
        })) };
    });
    return reply({version, spaces, banks: labels, preset: defaultPolicy(matrix)});
  }
  if (input.version !== version) return reply({error:"changed"},409);
  const invalid = () => reply({error:"invalid"},400);
  if (input.action === "setup") {
    const preset = input.preset;
    if (!preset || (preset !== "off" && !presets.includes(preset))) return invalid();
    // Update every follower in a single matrix replacement. Never move a note.
    const changes: {path: string; tag: string; enabled: boolean}[] = [];
    for (const [path,row] of Object.entries(matrix.workspaces)) {
      if (row.policy !== "follow" || defaultPolicy(matrix) === preset) continue;
      const {tag} = await state.binding(path, matrix);
      const next = initial(path, preset, true);
      matrix.workspaces[path] = next;
      changes.push({path, tag, enabled:next.enabled});
    }
    if (preset === "off") delete matrix.preset;
    else matrix.preset = preset;
    matrix.known = registry.flatMap(w => workspaceKey(w.path) ?? []);
    await state.publish(matrix);
    for (const change of changes) await runtime.rebind(change.path, change.tag, change.enabled);
    return reply({ok:true});
  }
  if (input.action === "create") {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!validNote(name) || name.length > 24 || [...banks.values()].includes(name)) return reply({error:"name"},422);
    const id = "v-" + randomUUID();
    (matrix.names ??= {})[id] = name;
    await state.publish(matrix);
    return reply({id});
  }
  if (input.action === "configure") {
    const space = registry.find(w => w.path === input.cwd);
    if (!space || !workspaceKey(space.path) || typeof input.enabled !== "boolean") return invalid();
    const cwd = await realpath(space.path);
    if (workspaceKey(cwd) !== workspaceKey(space.path)) return invalid();
    let row: WorkspaceConfig = {enabled:input.enabled, automatic:true, policy:"custom"};
    const policy = input.policy ?? (input.route ? "custom" : input.enabled ? "follow" : "off");
    if (policy === "follow" || policy === "off" || presets.includes(policy as Preset)) {
      row = initial(cwd, policy === "follow" ? defaultPolicy(matrix) : policy as Preset | "off", policy === "follow");
    } else if (policy === "custom") {
      for (const layer of layers) {
        const b = readBinding(input.route?.[layer]);
        if (b && !banks.has(b.vault)) return invalid();
        row[layer] = b;
      }
      if (!layers.some(l => row[l])) row.enabled = false;
    } else return invalid();
    await runtime.configure(cwd, row);
    return reply({ok:true});
  }
  // The owner manages the vault itself. Model tools never receive this store.
  const {layer, vault} = input;
  if (!layer || !layers.includes(layer) || !vault || !banks.has(vault)) return invalid();
  const base = resolve(state.root);
  const store = new MemoryStore({workspaces:{[base]:{enabled:true, vault, mode:"rw"}}}, base, base);
  if (layer === "archive" && await store.recover() === "deletion") await runtime.invalidate(new Set([vault]));
  if (input.action === "page") {
    const chunk = 4;
    const query = typeof input.query === "string" ? input.query.trim().toLowerCase() : "";
    const rows = await items(store,layer);
    const visible = rows.filter(item => !item.old || input.history === true);
    const hits = query ? visible.filter(item => item.text.toLowerCase().includes(query)) : visible;
    const pages = Math.ceil(hits.length / chunk);
    const page = Math.max(0, Math.min(Number.isSafeInteger(input.page) ? input.page! : 0, pages-1));
    return reply({page, pages, count:visible.length, hasHistory:visible.length !== rows.length || rows.some(item=>item.old),
      total:hits.length, rows:hits.slice(page*chunk, (page+1)*chunk).map(({source,...item})=>({...item,auto:!!source}))});
  }
  if (input.action === "browse") {
    return reply((await items(store,layer)).map(({source, ...item}) => ({...item, auto:!!source})));
  }
  if (input.key !== undefined && (typeof input.key !== "string" || !input.key)) return invalid();
  if (input.action === "remove" && input.key) {
    if (!await forget(store,layer,input.key)) return reply({error:"changed"},409);
    await runtime.invalidate(new Set([vault]),layer);
  } else if (input.action === "write" && typeof input.text === "string") {
    const text = input.text.trim();
    if (!validNote(text) || [...text].length > 300) return reply({error:"filtered"},422);
    const key = await remember(store,layer,text,input.key ? {replaces:input.key} : {});
    if (!key) return reply({error:"duplicate"},409);
  } else return invalid();
  await runtime.refresh(vault,layer);
  return reply({ok:true});
}
