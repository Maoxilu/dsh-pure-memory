import { appendFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Layer, Memory, RecentEntry, Route, VectorIndex } from "../types.js";
import { atomicWrite, names, readText, withVaultLock } from "./files.js";
import { auditEvent, rejectReason, validNote } from "./gatekeeper.js";
import { resolveWorkspace } from "./matrix.js";

export { withVaultLock };
export const defaultDataDir = join(homedir(), ".dsh", "pure-memory");
const profileLimit = 800;
const recentLimit = 500;
const lengthOf = (s: string) => Array.from(s).length;
const cut = (s: string, limit: number) => Array.from(s).slice(0, limit).join("").trimEnd();
const validId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
function validDate(date: string) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
}

function checkedMemory(item: Memory, seen: Set<string>): Memory {
  if (!item || !validId(item.id) || seen.has(item.id) || !validDate(item.date)
      || typeof item.text !== "string" || !item.text.trim() || /[\r\n]/u.test(item.text)
      || (item.source !== undefined && !validId(item.source))
      || !Array.isArray(item.supersedes) || item.supersedes.some(id => !seen.has(id))
      || new Set(item.supersedes).size !== item.supersedes.length
      || (item.retired !== undefined && item.retired !== true)) throw new Error("Invalid archive record or reference");
  seen.add(item.id);
  return { id: item.id, date: item.date, text: item.text.trim(), supersedes: [...item.supersedes],
    ...(item.source ? { source: item.source } : {}),
    ...(item.retired ? { retired: true } : {}) };
}

function parseArchive(raw: string): Memory[] {
  const seen = new Set<string>();
  return raw.split(/\r?\n/).filter(Boolean).map((line, i) => {
    try { return checkedMemory(JSON.parse(line), seen); }
    catch { throw new Error("Invalid archive line " + (i + 1)); }
  });
}

export function activeMemories(rows: readonly Memory[]): Memory[] {
  const stale = new Set(rows.flatMap(item => item.supersedes));
  return rows.filter(item => !item.retired && !stale.has(item.id));
}

const heading = /^## (基础环境|兴趣偏好|人际背景|带日期项目|项目记录|项目)$/u;
function checkProfile(text: string) {
  const lines = text.split("\n");
  if (!text.trim() || !lines.some(s => s.startsWith("- ")) || lengthOf(text) > profileLimit
      || lines.some(s => !heading.test(s) && !/^- \S/u.test(s))) throw new Error("Invalid profile");
}

function parseRecent(text: string): RecentEntry[] {
  if (!text) return [];
  const list = text.trimEnd().split(/\r?\n/).map(line => {
    const match = /^- (\d{4}-\d\d-\d\d) (.+)$/u.exec(line);
    if (!match || !validDate(match[1]!)) throw new Error("Invalid recent summary");
    return { date: match[1]!, text: match[2]! };
  });
  if (list.length > 3 || lengthOf(text) > recentLimit) throw new Error("Recent summary too large");
  return list;
}

function fitRecent(items: RecentEntry[]): string {
  const lines: string[] = [];
  for (const item of [...items].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3)) {
    const line = "- " + item.date + " " + item.text.trim();
    if (lengthOf([...lines, line].join("\n")) > recentLimit) {
      if (!lines.length) lines.push(cut(line, recentLimit));
      break;
    }
    lines.push(line);
  }
  if (!lines.length) throw new Error("Empty recent summary");
  return lines.join("\n");
}

/** Bound to one workspace. Public operations never accept a vault ID or a file path. */
export class MemoryStore {
  readonly route: Route;
  readonly #root: string;

  constructor(matrix: unknown, cwd: string | undefined, dataDir = defaultDataDir) {
    this.route = resolveWorkspace(matrix, cwd);
    this.#root = resolve(dataDir, "vaults");
  }

  async #access<T>(layer: Layer, write: boolean, fn: (dir: string) => Promise<T>): Promise<T> {
    const binding = this.route[layer];
    if (!binding || (write && binding.mode !== "rw")) throw new Error("Layer access denied");
    return withVaultLock(binding.vault, async () => {
      const dir = join(this.#root, binding.vault);
      if (write) await mkdir(dir, { recursive: true, mode: 0o700 });
      return fn(dir);
    });
  }

  async #check(dir: string, layer: Layer, text: string) {
    const reason = rejectReason(text);
    if (!reason) return;
    await appendFile(join(dir, "audit.jsonl"), JSON.stringify(auditEvent(layer, reason)) + "\n",
      { encoding: "utf8", mode: 0o600 });
    throw new Error("Candidate rejected: " + reason);
  }

  async readProfile() {
    if (!this.route.profile) return "";
    return this.#access("profile", false, dir => readText(join(dir, "profile.md")));
  }

  async writeProfile(input: string) {
    return this.#access("profile", true, async dir => {
      const result: string[] = [];
      let section = "";
      for (const raw of input.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        if (heading.test(line)) { section = line; continue; }
        const fact = line.replace(/^[-*]\s+/u, "");
        await this.#check(dir, "profile", fact);
        const block = (section ? section + "\n" : "") + "- " + fact;
        if (lengthOf([...result, block].join("\n")) > profileLimit) {
          if (!result.length) result.push(cut(block, profileLimit));
          break;
        }
        result.push(block);
        section = "";
      }
      await atomicWrite(join(dir, "profile.md"), result.join("\n"), checkProfile, true);
    });
  }

  async readRecent() {
    if (!this.route.recent) return [];
    return this.#access("recent", false, async dir => parseRecent(await readText(join(dir, "recent.md"))));
  }

  async writeRecent(items: readonly RecentEntry[]) {
    return this.#access("recent", true, async dir => {
      for (const item of items) {
        if (!validDate(item.date)) throw new Error("Invalid date");
        await this.#check(dir, "recent", item.text);
      }
      await atomicWrite(join(dir, "recent.md"), fitRecent([...items]), parseRecent, true);
    });
  }

  async readArchive(options: { history?: boolean } = {}): Promise<Memory[]> {
    if (!this.route.archive) return [];
    return this.#access("archive", false, async dir => {
      if (await readText(join(dir, ".forget.json"))) throw new Error("Deletion pending");
      const rows = parseArchive(await readText(join(dir, "archive.jsonl")));
      return options.history ? rows : activeMemories(rows);
    });
  }

  async appendMemory(item: Memory, manual = false) {
    return this.#access("archive", true, async dir => {
      if (await readText(join(dir, ".forget.json"))) throw new Error("Deletion pending");
      const path = join(dir, "archive.jsonl");
      const raw = await readText(path);
      const rows = parseArchive(raw);
      const record = checkedMemory(item, new Set(rows.map(r => r.id)));
      if (record.retired) throw new Error("Cannot append a retired record");
      if (!manual) await this.#check(dir, "archive", record.text);
      else if (!validNote(record.text) || record.source) throw new Error("Invalid note");
      const separator = raw && !raw.endsWith("\n") ? "\n" : "";
      await appendFile(path, separator + JSON.stringify(record) + "\n", { encoding: "utf8", mode: 0o600 });
    });
  }

  /** Purge derived data first. If that fails the original row still identifies what to retry. */
  async deleteMemory(id: string, singleLayer = false): Promise<boolean> {
    return this.#access("archive", true, async dir => {
      const path = join(dir, "archive.jsonl");
      const journal = join(dir, ".forget.json");
      const pending = await readText(journal);
      if (pending && JSON.parse(pending).id !== id) throw new Error("Deletion pending");
      const rows = parseArchive(await readText(path));
      const target = rows.find(r => r.id === id);
      if (!target) {
        if (pending) await rm(journal, { force: true });
        return false;
      }
      const copies = (["profile", "recent"] as const).filter(layer => {
        const binding = this.route[layer];
        return binding?.mode === "rw" && binding.vault === this.route.archive?.vault;
      });
      const plan: { id: string; copies: ("profile" | "recent")[] } = pending
        ? JSON.parse(pending) : { id, copies: singleLayer ? [] : copies };
      if (!plan.copies.every(layer => copies.includes(layer))) throw new Error("Deletion needs original access");
      if (!pending) await atomicWrite(journal, JSON.stringify(plan), JSON.parse);
      const retired = new Set(target.supersedes);
      const kept = rows.filter(r => r.id !== id);
      for (const row of kept) {
        row.supersedes = row.supersedes.filter(ref => ref !== id);
        if (retired.has(row.id)) row.retired = true;
      }
      await rm(join(dir, "vectors.json"), { force: true });
      const backups = join(dir, ".backups");
      for (const folder of [dir, backups]) {
        for (const name of await names(folder)) {
          if (/^(archive\.jsonl|vectors\.json)(?:\..*)?\.(?:bak|tmp)$/.test(name)) {
            await rm(join(folder, name));
          }
        }
      }
      for (const layer of plan.copies) await scrubCopies(dir, layer, target.text);
      const raw = kept.map(row => JSON.stringify(row) + "\n").join("");
      await atomicWrite(path, raw, parseArchive);
      await rm(journal, { force: true });
      return true;
    });
  }

  /** Only a torn final append after a valid prefix is recoverable without user input. */
  async recover(): Promise<"ok" | "deletion" | "tail"> {
    if (!this.route.archive) return "ok";
    return this.#access("archive", false, async dir => {
      const pending = await readText(join(dir, ".forget.json"));
      if (pending) {
        await this.deleteMemory(JSON.parse(pending).id);
        return "deletion";
      }
      if (this.route.archive?.mode !== "rw") return "ok";
      const path = join(dir, "archive.jsonl");
      const bytes = await readFile(path).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== "ENOENT") throw err;
        return Buffer.alloc(0);
      });
      if (!bytes.length || bytes.at(-1) === 10) return "ok";
      const split = bytes.lastIndexOf(10) + 1;
      const decoder = new TextDecoder("utf8", { fatal: true });
      const prefix = decoder.decode(bytes.subarray(0, split));
      if (!parseArchive(prefix).length) return "ok";
      try { JSON.parse(decoder.decode(bytes.subarray(split))); return "ok"; }
      catch {
        await writeFile(join(dir, "archive.jsonl." + randomUUID() + ".bak"), bytes.subarray(split),
          { flag: "wx", mode: 0o600 });
        await atomicWrite(path, prefix, parseArchive);
        return "tail";
      }
    });
  }

  // Metadata contains hashes and provenance only. An unmatched or old file is
  // treated as protected, never as automatically disposable.
  async metadata(layer: "profile" | "recent"): Promise<Record<string, NoteMeta>> {
    if (!this.route[layer]) return {};
    return this.#access(layer, false, async dir => {
      const raw = await readText(join(dir, layer + ".meta.json"));
      if (!raw) return {};
      const meta: Record<string, NoteMeta> = JSON.parse(raw);
      if (!meta || typeof meta !== "object" || Array.isArray(meta)) throw new Error("Invalid note metadata");
      for (const [digest, entry] of Object.entries(meta)) {
        if (!/^[a-f0-9]{64}$/.test(digest) || !validId(entry?.key)
            || (entry.date !== "" && !validDate(entry.date))
            || (entry.source !== undefined && !validId(entry.source))) throw new Error("Invalid note identity");
      }
      return meta;
    });
  }

  async saveNotes(layer: "profile" | "recent", raw: string, meta: Record<string, NoteMeta>) {
    return this.#access(layer, true, async dir => {
      const file = join(dir, layer + ".md");
      const check = layer === "profile" ? checkProfile : parseRecent;
      if (raw) check(raw);
      const index = join(dir, layer + ".meta.json");
      // Write identity first: if interrupted, missing identities stay protected.
      await atomicWrite(index, JSON.stringify(meta), JSON.parse);
      if (raw) await atomicWrite(file, raw, check, true);
      else await rm(file, { force: true });
    });
  }

  async removeCopy(layer: "profile" | "recent", text: string) {
    await this.#access(layer, true, dir => scrubCopies(dir, layer, text));
  }

  async readIndex(): Promise<unknown> {
    if (!this.route.archive) return undefined;
    return this.#access("archive", false, async dir => {
      const raw = await readText(join(dir, "vectors.json"));
      return raw ? JSON.parse(raw) as unknown : undefined;
    });
  }

  /** A slow model must not republish a deleted record or replace a newer archive snapshot. */
  async saveIndex(snapshot: Memory[], index: VectorIndex): Promise<boolean> {
    if (this.route.archive?.mode !== "rw") return false;
    return this.#access("archive", true, async dir => {
      if (await readText(join(dir, ".forget.json"))) return false;
      const current = activeMemories(parseArchive(await readText(join(dir, "archive.jsonl"))));
      if (JSON.stringify(current) !== JSON.stringify(snapshot)) return false;
      await atomicWrite(join(dir, "vectors.json"), JSON.stringify(index), JSON.parse);
      return true;
    });
  }
}

async function scrubCopies(dir: string, layer: "profile" | "recent", text: string) {
  const file = layer + ".md";
  const index = join(dir, layer + ".meta.json");
  const rawIndex = await readText(index);
  if (rawIndex) {
    const meta = JSON.parse(rawIndex);
    delete meta[createHash("sha256").update(text).digest("hex")];
    await atomicWrite(index, JSON.stringify(meta), JSON.parse);
  }
  // Match a whole stored item, not a substring of another, more specific fact.
  const matches = (line: string) => layer === "profile"
    ? line === "- " + text
    : /^- \d{4}-\d\d-\d\d /.test(line) && line.slice(13) === text;
  for (const folder of [dir, join(dir, ".backups")]) {
    for (const name of await names(folder)) {
      if (name.startsWith(file + ".") && /\.(bak|tmp)$/.test(name)) {
        const path = join(folder, name);
        if ((await readText(path)).split(/\r?\n/).some(matches)) await rm(path);
      }
    }
  }
  const path = join(dir, file);
  const raw = await readText(path);
  const lines = raw.split(/\r?\n/);
  if (!lines.some(matches)) return;
  const kept = lines.filter(line => !matches(line)).join("\n");
  if (!kept.split("\n").some(line => line.startsWith("- "))) await rm(path);
  else await atomicWrite(path, kept, layer === "profile" ? checkProfile : parseRecent);
}

export interface NoteMeta { key: string; date: string; source?: string }
