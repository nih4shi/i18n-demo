import { test } from "node:test";
import { strict as assert } from "node:assert";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { collectLeafKeys, loadJson } from "../fs-utils.mjs";

// =============================================================================
// collectLeafKeys
// =============================================================================

test("collectLeafKeys: フラットなオブジェクト", () => {
  const json = { a: "A", b: "B" };
  assert.deepEqual(collectLeafKeys(json).sort(), ["a", "b"]);
});

test("collectLeafKeys: ネストオブジェクトはドット結合", () => {
  const json = { a: { b: "B", c: { d: "D" } } };
  assert.deepEqual(collectLeafKeys(json).sort(), ["a.b", "a.c.d"]);
});

test("collectLeafKeys: null / プリミティブ / 空オブジェクト", () => {
  assert.deepEqual(collectLeafKeys(null), []);
  assert.deepEqual(collectLeafKeys("x"), []);
  assert.deepEqual(collectLeafKeys({}), []);
  // null 値は葉として扱う
  assert.deepEqual(collectLeafKeys({ a: null }).sort(), ["a"]);
});

// =============================================================================
// loadJson
// =============================================================================

test("loadJson: 存在しないファイルでパスを含むエラーを投げる", async () => {
  const fakePath = path.join(
    os.tmpdir(),
    "this-file-does-not-exist-" + Date.now() + ".json",
  );
  await assert.rejects(
    () => loadJson(fakePath),
    (err) => err.message.includes(fakePath),
  );
});

test("loadJson: 不正な JSON でパスを含むエラーを投げる", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "utils-test-"));
  const filePath = path.join(tmp, "bad.json");
  await fs.writeFile(filePath, "{ invalid json", "utf8");
  try {
    await assert.rejects(
      () => loadJson(filePath),
      (err) => err.message.includes(filePath),
    );
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test("loadJson: 正常な JSON はパースされる", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "utils-test-"));
  const filePath = path.join(tmp, "ok.json");
  await fs.writeFile(filePath, '{"a":1,"b":[2,3]}', "utf8");
  try {
    const obj = await loadJson(filePath);
    assert.deepEqual(obj, { a: 1, b: [2, 3] });
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
