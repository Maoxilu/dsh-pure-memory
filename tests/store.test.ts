import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { withVaultLock } from "../src/core/store.js";
import { atomicWrite } from "../src/core/files.js";
import { fact, fixture } from "./helpers.js";

test("画像按 Unicode 码点限长，三种文件都用 UTF-8 无 BOM", async t => {
  const { store, dir } = await fixture(t);
  await store.writeProfile("## 基础环境\n- 用户使用" + "🐉".repeat(900));
  const content = await store.readProfile();
  assert.equal([...content].length, 800);
  assert.ok(content.endsWith("🐉"));
  await store.writeRecent([fact("a", "用户最近阅读了《海底两万里》")]);
  await store.appendMemory(fact("b"));
  for (const name of ["profile.md", "recent.md", "archive.jsonl"]) {
    const bytes = await readFile(join(dir, name));
    assert.notEqual(bytes.subarray(0, 3).toString("hex"), "efbbbf");
    assert.match(new TextDecoder("utf-8", { fatal: true }).decode(bytes), /用户/);
  }
});

test("近期摘要按日期排序，只留最新三条并执行独立字符上限", async t => {
  const { store, dir } = await fixture(t);
  await store.writeRecent([10, 13, 11, 12].map(day => ({ date: "2026-12-" + day, text: "用户完成任务" + day })));
  assert.deepEqual((await store.readRecent()).map(x => x.date), ["2026-12-13", "2026-12-12", "2026-12-11"]);
  await store.writeRecent([fact("a", "用户的项目" + "蜗".repeat(600))]);
  assert.equal([...(await readFile(join(dir, "recent.md"), "utf8"))].length, 500);
  await assert.rejects(store.writeRecent([{ date: "2026-02-30", text: "用户喜欢苹果" }]), /date/);
  await assert.rejects(store.writeRecent([]), /Empty/);
  assert.equal((await store.readRecent()).length, 1);
});

test("临时文件校验失败时旧文件不动，不留临时文件或新备份", async t => {
  const { store, dir } = await fixture(t);
  await store.writeProfile("用户使用 Windows");
  const path = join(dir, "profile.md");
  await assert.rejects(store.writeProfile("## 基础环境"), /Invalid profile/);
  await assert.rejects(atomicWrite(path, "bad", value => {
    assert.equal(value, "bad");
    throw new Error("injected");
  }, true), /injected/);
  await assert.rejects(atomicWrite(path, "\uFEFFtest"), /round trip/);
  assert.equal(await store.readProfile(), "- 用户使用 Windows");
  assert.deepEqual(await readdir(dir), ["profile.md"]);
});

test("高频覆盖后两种文件各自只保留最近五份旧内容", async t => {
  const { store, dir } = await fixture(t);
  for (let i = 0; i < 9; i++) {
    await store.writeProfile("用户使用版本" + i);
    await store.writeRecent([fact("a", "用户完成任务" + i)]);
  }
  const folder = join(dir, ".backups");
  const names = await readdir(folder);
  assert.equal(names.length, 10);
  for (const layer of ["profile", "recent"]) {
    const selected = names.filter(n => n.startsWith(layer + ".md.") && n.endsWith(".bak")).sort();
    const content = await Promise.all(selected.map(n => readFile(join(folder, n), "utf8")));
    assert.deepEqual(content.map(v => v.at(-1)), ["3", "4", "5", "6", "7"]);
  }
});

test("整个读改写临界区按库串行，异常释放，允许调用已加锁的存储方法", async t => {
  const { store } = await fixture(t);
  await store.writeProfile("用户记录0");
  await assert.rejects(withVaultLock("main", async () => { throw new Error("failed"); }), /failed/);
  await Promise.all(Array.from({ length: 12 }, () => withVaultLock("main", async () => {
    const previous = await store.readProfile();
    await delay(2);
    await store.writeProfile("用户记录" + (Number(previous.slice(6)) + 1));
  })));
  assert.equal(await store.readProfile(), "- 用户记录12");
  await assert.rejects(withVaultLock("main", () => withVaultLock("qq", async () => 0)), /nest/);
});

test("并发追加无丢行，重复 ID、前向引用和自引用拒绝", async t => {
  const { store } = await fixture(t);
  await Promise.all(Array.from({ length: 32 }, (_, i) => store.appendMemory(fact("m" + i))));
  await assert.rejects(store.appendMemory(fact("m1")), /Invalid/);
  await assert.rejects(store.appendMemory(fact("bad", undefined, ["later"])), /Invalid/);
  await assert.rejects(store.appendMemory(fact("bad", undefined, ["bad"])), /Invalid/);
  assert.equal((await store.readArchive()).length, 32);
});

test("三段纠正链删除中间项和末项都不会使旧事实复活", async t => {
  const { store, dir } = await fixture(t);
  await store.appendMemory(fact("a"));
  await store.appendMemory(fact("b", "用户使用 Linux", ["a"]));
  await store.appendMemory(fact("c", "用户使用 macOS", ["b"]));
  assert.deepEqual((await store.readArchive()).map(r => r.id), ["c"]);
  assert.equal((await store.readArchive({ history: true })).length, 3);
  assert.ok(await store.deleteMemory("b"));
  assert.deepEqual((await store.readArchive()).map(r => r.id), ["c"]);
  assert.ok(await store.deleteMemory("c"));
  assert.deepEqual(await store.readArchive(), []);
  const raw = await readFile(join(dir, "archive.jsonl"), "utf8");
  assert.doesNotMatch(raw, /"b"|"c"|Linux|macOS/);
  assert.match(raw, /"retired":true/);
  assert.equal(await store.deleteMemory("b"), false);
});

test("删除清理缓存、同库可写副本、相关备份与临时残留，保留其他事实", async t => {
  const { store, dir } = await fixture(t);
  const item = fact("gone", "用户的项目叫蓝海");
  const keep = fact("keep", "用户喜欢钢琴");
  await store.writeProfile(item.text);
  await store.writeProfile(item.text + "\n" + keep.text);
  await store.writeRecent([item]);
  await store.writeRecent([item, keep]);
  await store.appendMemory(item);
  await store.appendMemory(keep);
  for (const name of ["vectors.json", ".backups/archive.jsonl.012.bak", ".backups/vectors.json.bak", "archive.jsonl.old.tmp"]) {
    await writeFile(join(dir, name), item.text);
  }
  await store.deleteMemory(item.id);
  assert.deepEqual(await store.readArchive(), [keep]);
  assert.equal(await store.readProfile(), "- " + keep.text);
  assert.deepEqual(await store.readRecent(), [{ date: keep.date, text: keep.text }]);
  assert.deepEqual(await readdir(join(dir, ".backups")), []);
  assert.deepEqual((await readdir(dir)).sort(), [".backups", "archive.jsonl", "profile.md", "recent.md"]);
});

test("删除不会跨越只读画像权限", async t => {
  const { store, open } = await fixture(t);
  const item = fact("x");
  await store.writeProfile(item.text);
  await store.appendMemory(item);
  const shared = open({ enabled: true, profile: "main", archive: { vault: "main", mode: "rw" } });
  await shared.deleteMemory(item.id);
  assert.equal(await store.readProfile(), "- " + item.text);
});

test("同一个外层锁内并行提交相同 ID 仍然只有一个成功", async t => {
  const { store } = await fixture(t);
  const results = await withVaultLock("main", () => Promise.allSettled(
    Array.from({ length: 8 }, () => store.appendMemory(fact("single"))),
  ));
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  assert.equal((await store.readArchive()).length, 1);
});

test("删除短句不误删同前缀的另一条画像或近期摘要", async t => {
  const { store } = await fixture(t);
  const short = fact("old", "用户使用 Windows");
  const more = fact("new", "用户使用 Windows 11");
  await store.appendMemory(short);
  await store.writeProfile(short.text + "\n" + more.text);
  await store.writeRecent([short, more]);
  await store.deleteMemory(short.id);
  assert.equal(await store.readProfile(), "- " + more.text);
  assert.deepEqual(await store.readRecent(), [{ date: more.date, text: more.text }]);
});

test("损坏总账拒绝写入，保留损坏原件供恢复", async t => {
  const { store, dir } = await fixture(t);
  await mkdir(dir, { recursive: true });
  const path = join(dir, "archive.jsonl");
  await writeFile(path, '{"id":"broken"');
  await assert.rejects(store.appendMemory(fact("x")), /line 1/);
  await assert.rejects(store.deleteMemory("x"), /line 1/);
  assert.equal(await readFile(path, "utf8"), '{"id":"broken"');
});
