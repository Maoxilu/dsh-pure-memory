import { layers, type Binding, type Layer, type Route } from "../types.js";
import { isVaultId, workspaceKey } from "./path-norm.js";

const closed: Route = Object.freeze({ profile: null, recent: null, archive: null });
function record(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

function bind(value: unknown): Binding | null | undefined {
  if (value === null || value === "off") return null;
  // Legacy bare names are read-only until the owner explicitly opts into writes.
  if (typeof value === "string") value = { vault: value, mode: "ro" };
  if (!record(value)) return undefined;
  if (value.mode === "off") return null;
  if (!isVaultId(value.vault) || (value.mode !== "ro" && value.mode !== "rw")) return undefined;
  return Object.freeze({ vault: value.vault, mode: value.mode });
}

export function resolveWorkspace(matrix: unknown, cwd: unknown, platform = process.platform): Route {
  const key = workspaceKey(cwd, platform);
  if (!key || !record(matrix) || !record(matrix.workspaces)) return closed;
  const matches = Object.entries(matrix.workspaces).filter(([p]) => workspaceKey(p, platform) === key);
  const row = matches[0]?.[1];
  if (matches.length !== 1 || !record(row) || row.enabled !== true) return closed;
  const whole = row.vault === undefined ? null : bind({ vault: row.vault, mode: row.mode ?? "ro" });
  if (whole === undefined || row.mode === "off") return closed;
  const result = { ...closed };
  for (const layer of layers) {
    const binding = Object.hasOwn(row, layer) ? bind(row[layer]) : whole;
    if (binding === undefined) return closed;
    result[layer] = binding;
  }
  return Object.freeze(result);
}

export function canWrite(route: Route, layer: Layer): boolean {
  return route[layer]?.mode === "rw";
}
