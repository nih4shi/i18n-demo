import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  analyzeDynamicTCalls,
  extractKeysFromContent,
  findUsedKeys,
} from "../extractor.mjs";

// =============================================================================
// analyzeDynamicTCalls
// =============================================================================

test("analyzeDynamicTCalls: t(varName) は const 代入から解決される", () => {
  const code = `
const message = 'hello';
function f() {
  return t(message);
}
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.deepEqual([...resolvedKeys].sort(), ["hello"]);
});

test("analyzeDynamicTCalls: t(obj.prop) はプロパティ名で解決される", () => {
  const code = `
const config = { label: 'home', other: 'about' };
t(config.label);
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.ok(resolvedKeys.has("home"));
});

test("analyzeDynamicTCalls: t(obj[key]) はオブジェクト全値で解決される", () => {
  const code = `
const labelMap = { a: 'first', b: 'second' };
const k = 'a';
t(labelMap[k]);
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.ok(resolvedKeys.has("first"));
  assert.ok(resolvedKeys.has("second"));
});

test("analyzeDynamicTCalls: ?? の各部分式が個別解析される", () => {
  const code = `
const map = { a: 'A' };
const k = 'a';
t(map[k] ?? k);
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.ok(resolvedKeys.has("A"));
  assert.ok(resolvedKeys.has("a"));
});

test("analyzeDynamicTCalls: 多行 t() を解析できる（改行打ち切りなし）", () => {
  const code = `
const config = { greeting: 'hi' };
t(
  config.greeting
);
`;
  const { resolvedKeys, dynamicCalls } = analyzeDynamicTCalls(code);
  assert.equal(dynamicCalls.length, 1);
  assert.ok(resolvedKeys.has("hi"));
});

test("analyzeDynamicTCalls: as Type アサーションを剥がす", () => {
  const code = `
const k = 'foo';
t(k as any);
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.ok(resolvedKeys.has("foo"));
});

test("analyzeDynamicTCalls: as I18nKey 等の名前付き型も剥がす", () => {
  const code = `
const k = 'bar';
t(k as I18nKey);
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.ok(resolvedKeys.has("bar"));
});

test("analyzeDynamicTCalls: optional chaining ?. を解析できる", () => {
  const code = `
const obj = { name: 'tag' };
t(obj?.name);
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.ok(resolvedKeys.has("tag"));
});

test("analyzeDynamicTCalls: v-for 配列リテラル経由で解決される", () => {
  const code = `<template>
<tr v-for="key in ['ようこそ', 'ホーム', '読み込み中...']" :key="key">
  <td>{{ t(key as any) }}</td>
</tr>
</template>`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.ok(resolvedKeys.has("ようこそ"));
  assert.ok(resolvedKeys.has("ホーム"));
  assert.ok(resolvedKeys.has("読み込み中..."));
});

test("analyzeDynamicTCalls: for-of 配列リテラルで解決される", () => {
  const code = `
for (const key of ['save', 'cancel']) {
  console.log(t(key));
}
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.deepEqual([...resolvedKeys].sort(), ["cancel", "save"]);
});

test("analyzeDynamicTCalls: [...].map((key) => t(key)) で解決される", () => {
  const code = `
['edit', 'delete'].map((key) => t(key));
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.deepEqual([...resolvedKeys].sort(), ["delete", "edit"]);
});

test("analyzeDynamicTCalls: メソッド呼び出し obj.t(...) は無視", () => {
  const code = `
const k = 'foo';
service.t(k);
`;
  const { dynamicCalls } = analyzeDynamicTCalls(code);
  assert.equal(dynamicCalls.length, 0);
});

test("analyzeDynamicTCalls: 文字列リテラル内の t(...) は無視", () => {
  const code = `const example = "calls t(varname) for dynamic keys";
const varname = 'real';
`;
  const { dynamicCalls } = analyzeDynamicTCalls(code);
  assert.equal(dynamicCalls.length, 0);
});

test("analyzeDynamicTCalls: 行コメント内の t(...) は無視", () => {
  const code = `// usage: t(varname)
const varname = 'real';
`;
  const { dynamicCalls } = analyzeDynamicTCalls(code);
  assert.equal(dynamicCalls.length, 0);
});

test("analyzeDynamicTCalls: ブロックコメント内の t(...) は無視", () => {
  const code = `/* example: t(varname) */
const varname = 'real';
`;
  const { dynamicCalls } = analyzeDynamicTCalls(code);
  assert.equal(dynamicCalls.length, 0);
});

test("analyzeDynamicTCalls: オブジェクト値に } を含んでも以降の値が拾える", () => {
  const code = `
const labelMap = { greet: 'hello }', bye: 'goodbye' };
const k = 'greet';
t(labelMap[k]);
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  assert.ok(resolvedKeys.has("hello }"));
  assert.ok(resolvedKeys.has("goodbye"));
});

test("analyzeDynamicTCalls: エスケープクォートを含む変数値でも以降が破綻しない", () => {
  const code = `
const k = 'it\\'s';
const next = 'safe';
t(next);
`;
  const { resolvedKeys } = analyzeDynamicTCalls(code);
  // エスケープ対応の値正規表現により 'safe' が確実に拾える
  assert.ok(resolvedKeys.has("safe"));
});

test("analyzeDynamicTCalls: 引数式 500 文字超過は安全に打ち切る", () => {
  const longExpr = "x".repeat(600);
  const code = `t(${longExpr});`;
  // クラッシュせず動作することを確認
  const { dynamicCalls } = analyzeDynamicTCalls(code);
  assert.ok(Array.isArray(dynamicCalls));
});

test("analyzeDynamicTCalls: t(123) など数値・記号開始は無視", () => {
  const code = `t(123); t(!flag); t(-1);`;
  const { dynamicCalls } = analyzeDynamicTCalls(code);
  assert.equal(dynamicCalls.length, 0);
});

// =============================================================================
// extractKeysFromContent
// =============================================================================

test("extractKeysFromContent: 静的 t('key') / $t('key') を検出してカウント", () => {
  const code = `
const greeting = t('hello');
const farewell = $t("bye");
`;
  const { usedKeys, tTsCount, dollarTCount } = extractKeysFromContent(
    code,
    false,
  );
  assert.ok(usedKeys.has("hello"));
  assert.ok(usedKeys.has("bye"));
  assert.equal(tTsCount, 1);
  assert.equal(dollarTCount, 1);
});

test("extractKeysFromContent: 静的 t(`key`) を検出（${} 含むものはスキップ）", () => {
  const code = `
const a = t(\`static\`);
const b = t(\`dyn-\${name}\`);
`;
  const { usedKeys } = extractKeysFromContent(code, false);
  assert.ok(usedKeys.has("static"));
  assert.ok(!usedKeys.has("dyn-${name}"));
});

test("extractKeysFromContent: vue ファイルの属性内 t() も検出", () => {
  const code = `<template>
  <button :title="t('action')">{{ t('label') }}</button>
</template>
<script setup lang="ts">
const { t } = useTypedT();
</script>
`;
  const { usedKeys } = extractKeysFromContent(code, true);
  assert.ok(usedKeys.has("action"));
  assert.ok(usedKeys.has("label"));
});

test("extractKeysFromContent: vue script 内文字列の t('foo') は検出されない", () => {
  const code = `<template>
  <p>{{ t('shown') }}</p>
</template>
<script setup lang="ts">
const example = "snippet: t('foo')";
const real = t('real');
</script>
`;
  const { usedKeys } = extractKeysFromContent(code, true);
  assert.ok(usedKeys.has("shown"));
  assert.ok(usedKeys.has("real"));
  assert.ok(!usedKeys.has("foo"));
});

test("extractKeysFromContent: vue HTML コメント内の t('skipme') は検出されない", () => {
  const code = `<template>
  <!-- example: t('skipme') -->
  <p>{{ t('shown') }}</p>
</template>
`;
  const { usedKeys } = extractKeysFromContent(code, true);
  assert.ok(usedKeys.has("shown"));
  assert.ok(!usedKeys.has("skipme"));
});

test("extractKeysFromContent: vue v-for 配列で動的 t(key as any) を解決", () => {
  const code = `<template>
  <tr v-for="key in ['ようこそ', 'ホーム']" :key="key">
    <td>{{ t(key as any) }}</td>
  </tr>
</template>
`;
  const { usedKeys, dynamicCallCount, unresolvedDynamicCount } =
    extractKeysFromContent(code, true);
  assert.ok(usedKeys.has("ようこそ"));
  assert.ok(usedKeys.has("ホーム"));
  assert.equal(dynamicCallCount, 1);
  assert.equal(unresolvedDynamicCount, 0);
});

test("extractKeysFromContent: 解決できない動的呼び出しは unresolved として記録", () => {
  const code = `
function f(key) {
  return t(key);
}
`;
  const { usedKeysWithLocation, unresolvedDynamicCount } =
    extractKeysFromContent(code, false);
  assert.equal(unresolvedDynamicCount, 1);
  const unresolved = usedKeysWithLocation.find((u) => u.unresolved);
  assert.ok(unresolved);
  assert.equal(unresolved.key, null);
  assert.equal(unresolved.expr, "key");
});

test("extractKeysFromContent: line 番号が正確", () => {
  const code = `// header\nconst a = t('A');\n\nconst b = t('B');\n`;
  const { usedKeysWithLocation } = extractKeysFromContent(code, false);
  const a = usedKeysWithLocation.find((u) => u.key === "A");
  const b = usedKeysWithLocation.find((u) => u.key === "B");
  assert.equal(a.line, 2);
  assert.equal(b.line, 4);
});

