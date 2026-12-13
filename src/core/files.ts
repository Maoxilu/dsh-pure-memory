import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { isVaultId } from "./path-norm.js";

const tails = new Map<string, Promise<void>>();
type Lease = { id: string; active: boolean; nested?: Promise<void> };
const owner = new AsyncLocalStorage<Lease>();

/** One FIFO per vault. An outer read/merge/write can call the store without deadlocking. */
export async function withVaultLock<T>(vaultId: string, fn: () => Promise<T>): Promise<T> {
  if (!isVaultId(vaultId)) throw new Error("Invalid vault ID");
  const context = owner.getStore();
  const parent = context?.active ? context : undefined;
  if (parent && parent.id !== vaultId) throw new Error("Do not nest locks for different vaults");
  // Siblings started with Promise.all share an owner but still need a FIFO of their own.
  const previous = parent ? parent.nested : tails.get(vaultId);
  let release!: () => void;
  const next = new Promise<void>(resolve => { release = resolve; });
  if (parent) parent.nested = next;
  else tails.set(vaultId, next);
  const lease: Lease = { id: vaultId, active: true };
  await previous;
  try {
    return await owner.run(lease, fn);
  } finally {
    lease.active = false;
    await lease.nested;
    if (tails.get(vaultId) === next) tails.delete(vaultId);
    release();
  }
}

function missing(err: unknown) {
  return (err as NodeJS.ErrnoException)?.code === "ENOENT";
}

export async function readText(path: string): Promise<string> {
  try {
    const bytes = await readFile(path);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (err) {
    if (missing(err)) return "";
    throw err;
  }
}

export async function names(path: string): Promise<string[]> {
  try { return await readdir(path); }
  catch (err) { if (missing(err)) return []; throw err; }
}

async function backup(path: string) {
  const previous = await readText(path);
  if (!previous) return;
  const dir = join(dirname(path), ".backups");
  const prefix = basename(path) + ".";
  const existing = (await names(dir)).filter(n => n.startsWith(prefix) && n.endsWith(".bak")).sort();
  // Increment even if multiple writes finish in one millisecond or the clock moves back.
  const last = Number(existing.at(-1)?.slice(prefix.length, -4)) || 0;
  const stamp = Math.max(Date.now(), last + 1).toString().padStart(16, "0");
  await atomicWrite(join(dir, prefix + stamp + ".bak"), previous);
  for (const stale of existing.slice(0, Math.max(0, existing.length - 4))) {
    await rm(join(dir, stale));
  }
}

export async function atomicWrite(
  path: string,
  value: string,
  validate?: (s: string) => void,
  keepBackup = false,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = path + "." + randomUUID() + ".tmp";
  try {
    const file = await open(tmp, "wx", 0o600);
    try {
      await file.writeFile(value, "utf8");
      await file.sync();
    } finally { await file.close(); }
    const check = await readText(tmp);
    if (check !== value || value.startsWith("\uFEFF")) throw new Error("Failed UTF-8 round trip");
    validate?.(check);
    if (keepBackup) await backup(path);
    await rename(tmp, path);
  } finally { await rm(tmp, { force: true }); }
}
