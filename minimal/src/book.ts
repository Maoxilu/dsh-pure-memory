import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const layers = ["profile", "recent", "archive"] as const;
export type Layer = typeof layers[number];
export type Mode = "profile" | "private" | "off";
export interface Note { id: string; date: string; addedAt?: string; text: string; manual: boolean }
type Notes = Record<Layer, Note[]>;
export type Page = Notes & { mode: Mode };
type Local = Notes & { mode: Mode | "follow" };
export interface Book { shared: Note[]; spaces: Record<string, Local>; version: string; defaultMode?: Mode }
export type Change = { layer: Layer; text: string; replace?: string };

export function note(text: string, manual: boolean, previous?: Note): Note {
  const date = new Date();
  const local = new Date(+date - date.getTimezoneOffset() * 60000).toISOString();
  // Keep the day of the latest update for recall. Older notes only know their date.
  const addedAt = previous?.addedAt ?? previous?.date ?? local.slice(0,16).replace("T"," ");
  return { id: randomUUID(), date: local.slice(0,10), addedAt, text, manual };
}

export function valid(text: unknown): text is string {
  return typeof text === "string" && Boolean(text.trim()) && [...text].length <= 240
    && !/[\p{Cc}\p{Cf}]|\{\{|\}\}|<\/?(system|assistant|user)\b/iu.test(text.normalize("NFKC"));
}

const isMode = (m: unknown): m is Mode => m==="profile" || m==="private" || m==="off";
const empty = (): Notes => ({profile:[], recent:[], archive:[]});

// Every saved min.1/2 mode is fixed, including "profile". Reads never register a space.
export function binding(book: Book, key: string) {
  const local = book.spaces[key];
  if (!local || local.mode==="follow") return {mode:book.defaultMode ?? "profile", follow:true};
  return {mode:local.mode, follow:false};
}

export function view(book: Book, key: string) {
  const {mode,follow} = binding(book,key);
  const local = mode==="off" ? empty() : book.spaces[key] ?? empty();
  return {mode, follow, defaultMode:book.defaultMode ?? "profile", version:book.version,
    profile:mode==="profile" ? book.shared : local.profile, recent:local.recent, archive:local.archive};
}

// A single writer per plugin instance. Write a complete replacement beside the original.
export class Store {
  private queue = Promise.resolve();
  private closed = false;
  private readonly file: string;
  constructor(private dir: string) { this.file = join(dir, "memory.json"); }

  private async load(): Promise<Book> {
    try {
      const book: Book = JSON.parse(await readFile(this.file, "utf8"));
      if (!Array.isArray(book.shared) || typeof book.version !== "string" ||
          !book.spaces || typeof book.spaces !== "object" || Array.isArray(book.spaces) ||
          (book.defaultMode!==undefined && !isMode(book.defaultMode)) ||
          Object.values(book.spaces).some(p=>!p || (p.mode!=="follow" && !isMode(p.mode))))
        throw Error("Invalid memory file");
      return book;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      return {shared:[], spaces:{}, version:"0"};
    }
  }

  // Serialize reads too, so a pending connection can't finish with pre-switch permissions.
  private run(job: () => Promise<Book>) {
    if (this.closed) return Promise.reject<Book>(Error("closed"));
    const result = this.queue.then(job);
    this.queue = result.then(()=>{},()=>{});
    return result;
  }

  snapshot() { return this.run(()=>this.load()); }
  async read(key: string) { return view(await this.snapshot(), key); }
  close() { this.closed=true; return this.queue; }

  private write(change: (book: Book) => boolean) {
    return this.run(async () => {
      const book = await this.load();
      if (this.closed) throw Error("closed");
      if (!change(book)) return book;
      book.version = randomUUID();
      await mkdir(this.dir, {recursive:true, mode:0o700});
      const tmp = this.file + "." + book.version + ".tmp";
      try {
        await writeFile(tmp, JSON.stringify(book, null, 2) + "\n", { flag:"wx", mode:0o600 });
        if (this.closed) throw Error("closed");
        await rename(tmp, this.file);
      } catch (e) { await rm(tmp, {force:true}); throw e; }
      return book;
    });
  }

  async configure(key: string, action: "mode" | "default", mode: string, version: string) {
    let previous: Mode;
    const book = await this.write(b=>{
      if (version!==b.version) throw Error("stale");
      if (action==="default") {
        if (!isMode(mode)) throw Error("invalid");
        previous = b.defaultMode ?? "profile";
        b.defaultMode = mode;
      } else {
        if (!isMode(mode) && mode!=="follow") throw Error("invalid");
        previous = binding(b,key).mode;
        (b.spaces[key] ??= {...empty(),mode:"follow"}).mode = mode;
      }
      return true;
    });
    const changed = (k: string) => {
      const current = binding(book,k);
      return (action==="default" ? current.follow : k===key) && previous!==current.mode;
    };
    return {book, changed};
  }

  update(key: string, change: (p: Page, version: string) => boolean) {
    return this.write(book=>{
      book.spaces[key] ??= {...empty(),mode:"follow"};
      const p = view(book,key);
      if (!change(p, book.version)) return false;
      if (p.mode==="off") throw Error("invalid");
      // Recent notes leave the opening context, but remain searchable here.
      p.archive.unshift(...p.recent.splice(6));
      return true;
    });
  }
}

// Only the automatic entries that were shown to the model are eligible for correction.
export function merge(p: Page, changes: Change[]) {
  let changed = false;
  for (const {layer, text, replace} of changes) {
    const list = p[layer];
    if (list.some(n => n.text === text)) continue;
    let previous: Note | undefined;
    if (replace !== undefined) {
      const i = list.findIndex(n => !n.manual && n.id === replace);
      if (i < 0 || layer === "archive") continue;
      [previous] = list.splice(i, 1);
    }
    list.unshift(note(text, false, previous));
    changed = true;
  }
  return changed;
}

export function opening(p: Page) {
  // Limit what a new chat sees, not how much a user can keep.
  const profile: Note[] = [];
  let left = 800;
  for (const n of p.profile) {
    left -= [...n.text].length;
    if (left < 0) break;
    profile.push(n);
  }
  return {profile, recent:p.recent};
}

export function background(p: Pick<Page, "profile" | "recent">) {
  if (!p.profile.length && !p.recent.length) return "";
  return "以下是背景资料。过去的约定只属于当时的任务，以当前对话为准。\n" +
    JSON.stringify({profile:p.profile.map(n => n.text), recent:p.recent.map(({date,text}) => ({date,text}))});
}
