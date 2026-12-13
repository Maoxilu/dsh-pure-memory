import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { workspaceKey } from "../core/path-norm.js";
import type { Matrix, Preset, WorkspaceConfig } from "../types.js";
import type { Runtime } from "./runtime.js";
import { hash } from "./extract.js";

export const presets: Preset[] = ["profile", "private", "shared"];
export const personal = (path: string) => "ws-" + hash(workspaceKey(path) ?? path).slice(0, 12);
export const displayName = (name: string) => name === "default-workspace" ? "默认工作区" : name;

// v0.2 wrote known without preset when the owner explicitly selected off.
export function defaultPolicy(matrix: Matrix): Preset | "off" {
  if (matrix.preset !== undefined) return presets.includes(matrix.preset) ? matrix.preset : "off";
  return matrix.known === undefined ? "profile" : "off";
}
export function initial(path: string, preset: Preset | "off", follow = false): WorkspaceConfig {
  const policy = follow ? "follow" : preset;
  if (preset === "off") return { enabled: false, policy, revision: randomUUID() };
  const vault = preset === "shared" ? "main" : personal(path);
  return { enabled: true, automatic: true, revision: randomUUID(), vault, mode: "rw", policy,
    profile: { vault: preset === "private" ? vault : "main", mode: "rw" } };
}

// Only materialize exact registered paths. Existing rows retain their original permissions.
export async function discover(runtime: Runtime, matrix: Matrix, only?: string) {
  const policy = defaultPolicy(matrix);
  const spaces = runtime.ctx.workspaceRegistry.list();
  const seen = new Set(Object.keys(matrix.workspaces).map(p => workspaceKey(p)));
  const counts = new Map<string, number>();
  for (const w of spaces) {
    const key = workspaceKey(w.path);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let changed = false;
  for (const w of spaces) {
    const key = workspaceKey(w.path);
    if (!key || counts.get(key) !== 1 || seen.has(key) || (only && workspaceKey(only) !== key)) continue;
    if (workspaceKey(await realpath(w.path).catch(() => "")) !== key) continue;
    matrix.workspaces[w.path] = initial(w.path, policy, true);
    if (policy !== "shared") (matrix.names ??= {})[personal(w.path)] ??= displayName(w.title) || personal(w.path);
    changed = true;
  }
  if (changed) await runtime.state.publish(matrix);
}
