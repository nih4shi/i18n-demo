import { test } from "node:test";
import { strict as assert } from "node:assert";
import { maskNonCode } from "../mask.mjs";

// =============================================================================
// maskNonCode
// =============================================================================

test("maskNonCode: 行コメントは空白化、長さは保持", () => {
  const input = "let x = 1; // t('foo')\nlet y = 2;";
  const out = maskNonCode(input);
  assert.equal(out.length, input.length);
  const commentStart = input.indexOf("//");
  const lineEnd = input.indexOf("\n");
  for (let i = commentStart; i < lineEnd; i++) {
    assert.equal(out[i], " ", `pos ${i}`);
  }
  assert.equal(out[lineEnd], "\n");
  // コメント外は維持
  assert.equal(out.slice(0, commentStart), "let x = 1; ");
  assert.equal(out.slice(lineEnd), "\nlet y = 2;");
});

test("maskNonCode: ブロックコメントは改行を維持して空白化", () => {
  const input = "a /* multi\nline */ b";
  const out = maskNonCode(input);
  assert.equal(out.length, input.length);
  // 改行位置が維持される
  assert.equal(out.indexOf("\n"), input.indexOf("\n"));
  // multi / line というコメント本文は空白化されている
  assert.doesNotMatch(out, /multi/);
  assert.doesNotMatch(out, /line/);
  // 外側の a / b は保持される
  assert.equal(out[0], "a");
  assert.equal(out[out.length - 1], "b");
});

test("maskNonCode: HTML コメントを空白化", () => {
  const input = "x <!-- t('y') --> z";
  const out = maskNonCode(input);
  assert.equal(out, "x                 z");
});

test("maskNonCode: シングル/ダブルクォート文字列を空白化", () => {
  const input = "const x = 'abc'; const y = \"def\";";
  const out = maskNonCode(input);
  assert.equal(out, "const x =      ; const y =      ;");
});

test("maskNonCode: 文字列中のエスケープクォートを跨いで終端を見つける", () => {
  const input = "let s = 'it\\'s'; t('y');";
  const out = maskNonCode(input);
  assert.equal(out.length, input.length);
  // 'it\'s' のあと `; t(` は維持される（エスケープを跨がないと t(...) を文字列内と誤認する）
  assert.match(out, /; t\(\s*\);/);
});

test("maskNonCode: テンプレートリテラルは ${} 内のみコード扱い", () => {
  const input = "let s = `pre ${ name } post`;";
  const out = maskNonCode(input);
  // name はコード扱いで残る
  assert.match(out, /name/);
  // pre / post はマスクされる
  assert.doesNotMatch(out, /pre/);
  assert.doesNotMatch(out, /post/);
});

test("maskNonCode: vue モードでは <script> 内のみマスク、テンプレ HTML は素通し", () => {
  const input = `<template>
  <p>{{ t('hello') }}</p>
</template>
<script setup lang="ts">
const x = "calls t('foo')";
const y = t('real');
</script>
`;
  const out = maskNonCode(input, { isVue: true });
  // テンプレ側の t('hello') はそのまま残る（HTML 領域はマスク対象外）
  assert.match(out, /t\('hello'\)/);
  // script 側の外側文字列 "calls t('foo')" は中身ごと空白化される
  assert.doesNotMatch(out, /calls/);
  assert.doesNotMatch(out, /t\('foo'\)/);
  // script 側の本物 t('real') は t( と ) は残るが 'real' はマスクされる
  assert.match(out, /t\(\s+\)/);
  assert.doesNotMatch(out, /'real'/);
});
