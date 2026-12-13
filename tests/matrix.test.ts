import test from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { workspaceKey } from "../src/core/path-norm.js";
import { canWrite, resolveWorkspace } from "../src/core/matrix.js";
import { fixture, fact } from "./helpers.js";

const path = "D:\\Work";
const all = { enabled: true, vault: "main", mode: "rw" };
const route = (config: unknown, p = path) => resolveWorkspace({ workspaces: { [path]: config } }, p, "win32");
const denied = { profile: null, recent: null, archive: null };

test("Windows 盘符、斜杠、UNC 和根目录，POSIX 区分大小写", () => {
  assert.equal(workspaceKey("D:/Work/../WORK//", "win32"), "d:\\work");
  assert.equal(workspaceKey("D:/", "win32"), "d:\\");
  assert.equal(workspaceKey("//Server/share/", "win32"), "\\\\server\\share\\");
  assert.equal(workspaceKey("//Server/share/Test/", "win32"), "\\\\server\\share\\test");
  for (const p of ["", "D:abc", "D:", "test", "\\only", "//?/C:/test", "//./drive", "C:/a:b"]) {
    assert.equal(workspaceKey(p, "win32"), null, p);
  }
  assert.equal(workspaceKey("/", "linux"), "/");
  assert.equal(workspaceKey("/Foo/", "linux"), "/Foo");
});

test("未登记、子目录、总开关关闭及归一后重复的配置均无权限", () => {
  assert.deepEqual(route(all, path + "\\child"), denied);
  assert.deepEqual(route(all, "D:/Work2"), denied);
  assert.deepEqual(route({ ...all, enabled: false }), denied);
  assert.deepEqual(route({ ...all, mode: "off", archive: "main" }), denied);
  assert.deepEqual(resolveWorkspace({}, undefined), denied);
  assert.deepEqual(resolveWorkspace({ workspaces: { [path]: all, "d:/work/": all } }, path, "win32"), denied);
});

test("整库绑定、跨库覆盖、旧版只读和明确关闭", () => {
  const one = { vault: "main", mode: "rw" };
  assert.deepEqual(route(all, "d:/work/"), { profile: one, recent: one, archive: one });
  const split = route({ ...all, profile: { vault: "shared", mode: "ro" }, recent: null });
  assert.deepEqual(split, { profile: { vault: "shared", mode: "ro" }, recent: null, archive: one });
  assert.equal(canWrite(split, "profile"), false);
  assert.equal(canWrite(split, "archive"), true);
  assert.equal(route({ ...all, recent: { mode: "off" } }).recent, null);
  assert.equal(route({ enabled: true, profile: "main" }).profile?.mode, "ro");
  assert.ok(Object.isFrozen(split) && Object.isFrozen(split.profile));
});

test("非法库名和未知权限不回退到可写默认库", () => {
  for (const vault of ["../main", "C:\\test", "/tmp", "", "nul", "MAIN", "qq.old", "con"]) {
    assert.deepEqual(route({ ...all, archive: { vault, mode: "rw" } }), denied);
  }
  assert.deepEqual(route({ ...all, recent: { vault: "main", mode: "admin" } }), denied);
});

test("未授权或只读的空库不会产生任何文件", async t => {
  const { root, open } = await fixture(t);
  for (const store of [open({ enabled: false }), open({ enabled: true, vault: "main", mode: "ro" })]) {
    assert.deepEqual(await store.readArchive(), []);
    assert.deepEqual(await store.readRecent(), []);
    assert.equal(await store.readProfile(), "");
    await assert.rejects(store.writeProfile("用户喜欢编程"), /denied/);
    await assert.rejects(store.writeRecent([fact("a")]), /denied/);
    await assert.rejects(store.appendMemory(fact("a")), /denied/);
    await assert.rejects(store.deleteMemory("a"), /denied/);
  }
  assert.deepEqual(await readdir(root), []);
});

test("QQ 共享只读画像，只写自己的摘要和档案", async t => {
  const { open, store } = await fixture(t);
  await store.writeProfile("用户喜欢深蓝色");
  const qq = open({ enabled: true, vault: "qq", mode: "rw", profile: { vault: "main", mode: "ro" } });
  assert.equal(await qq.readProfile(), "- 用户喜欢深蓝色");
  await assert.rejects(qq.writeProfile("用户喜欢红色"), /denied/);
  await qq.appendMemory(fact("qq"));
  await qq.writeRecent([fact("q")]);
  assert.equal((await qq.readArchive()).length, 1);
  assert.deepEqual(await store.readArchive(), []);
  assert.deepEqual(await store.readRecent(), []);
});
