import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { TestContext } from "node:test";
import type { Memory, WorkspaceConfig } from "../src/types.js";
import { MemoryStore } from "../src/core/store.js";

export function fact(id: string, text = "用户使用 Windows 系统", supersedes: string[] = []): Memory {
  return { id, date: "2026-12-13", text, supersedes };
}
export async function fixture(t: TestContext) {
  const base = resolve(".scratch");
  await mkdir(base, { recursive: true });
  const root = await mkdtemp(join(base, "unit-"));
  t.after(async () => { await rm(root, { recursive: true, force: true }); });
  const dir = join(root, "vaults", "main");
  const open = (row: WorkspaceConfig) => new MemoryStore({ workspaces: { [root]: row } }, root, root);
  const store = open({ enabled: true, vault: "main", mode: "rw" });
  return { root, dir, open, store };
}
