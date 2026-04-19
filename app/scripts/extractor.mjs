import { promises as fs } from "fs";
import path from "path";
import { projectRoot, SEARCH_DIRS } from "./constants.mjs";
import { walkDir } from "./fs-utils.mjs";
import { buildCodeMask } from "./mask.mjs";

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// (['"]) ((?:[^'"\\\n]|\\.)*)\1 — エスケープ対応の文字列リテラル
// eslint-disable-next-line no-useless-escape
const STR_VALUE_SRC = /(['"])((?:[^'"\\\n]|\\.)*)\1/.source;

/**
 * 文字列リテラル中のエスケープを最小限解釈する。
 * @param {string} s
 * @returns {string}
 */
const unescapeStringValue = (s) =>
  s
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\r/g, "\r")
    .replace(/\\(['"`\\])/g, "$1");

/**
 * ファイル内で `propName: 'value'` パターンの文字列値を収集する
 * @param {string} content
 * @param {Uint8Array | null} mask
 * @param {string} propName
 * @returns {string[]}
 */
const findPropertyValues = (content, mask, propName) => {
  const values = [];
  const pattern = new RegExp(
    `\\b${escapeRegex(propName)}\\s*:\\s*${STR_VALUE_SRC}`,
    "g",
  );
  let match;
  while ((match = pattern.exec(content)) !== null) {
    if (mask && !mask[match.index]) continue;
    values.push(unescapeStringValue(match[2]));
  }
  return values;
};

/**
 * ファイル内でオブジェクト変数 `const objName = { ... }` を見つけ、そのすべての文字列値を収集する
 *
 * @param {string} content
 * @param {Uint8Array | null} mask
 * @param {string} objName
 * @returns {string[]}
 */
const findObjectValues = (content, mask, objName) => {
  const values = [];
  const startPattern = new RegExp(
    `(?:const|let|var)\\s+${escapeRegex(objName)}(?:\\s*:[^=]*)?\\s*=\\s*\\{`,
    "g",
  );
  let startMatch;
  while ((startMatch = startPattern.exec(content)) !== null) {
    if (mask && !mask[startMatch.index]) continue;

    // 開き { の位置から対応する閉じ } までを取り出す（文字列内ブレースは無視）
    let depth = 1;
    let i = startMatch.index + startMatch[0].length;
    let body = "";
    while (i < content.length && depth > 0) {
      const ch = content[i];
      // 文字列リテラル / テンプレートリテラルはまるごとbodyに含めつつスキップ
      if (ch === "'" || ch === '"' || ch === "`") {
        const quote = ch;
        body += ch;
        i++;
        while (i < content.length) {
          const c = content[i];
          if (c === "\\" && i + 1 < content.length) {
            body += c + content[i + 1];
            i += 2;
            continue;
          }
          body += c;
          i++;
          if (c === quote) break;
          if (quote !== "`" && c === "\n") break;
        }
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) break;
      }
      body += ch;
      i++;
    }

    const valuePattern = new RegExp(`:\\s*${STR_VALUE_SRC}`, "g");
    let vMatch;
    while ((vMatch = valuePattern.exec(body)) !== null) {
      values.push(unescapeStringValue(vMatch[2]));
    }
  }
  return values;
};

/**
 * ファイル内で変数への文字列代入 `varName = 'value'` を収集する
 * @param {string} content
 * @param {Uint8Array | null} mask
 * @param {string} varName
 * @returns {string[]}
 */
const findVariableValues = (content, mask, varName) => {
  const values = [];
  const assignPattern = new RegExp(
    `\\b${escapeRegex(varName)}\\s*(?::[^=]*)?=\\s*${STR_VALUE_SRC}`,
    "g",
  );
  let match;
  while ((match = assignPattern.exec(content)) !== null) {
    if (mask && !mask[match.index]) continue;
    // Vue/HTML属性バインディング `:key="..."` / `v-bind:key="..."` を除外
    const prev = match.index > 0 ? content[match.index - 1] : "";
    if (prev === ":") continue;
    values.push(unescapeStringValue(match[2]));
  }
  return values;
};

/**
 * ファイル内で配列リテラル経由で反復される変数 `varName` の取りうる値を収集する
 * @param {string} content
 * @param {Uint8Array | null} mask
 * @param {string} varName
 * @returns {string[]}
 */
const findArrayIterationValues = (content, mask, varName) => {
  const values = [];
  const escName = escapeRegex(varName);

  const patterns = [
    // for (const|let|var varName of/in [...])
    new RegExp(
      `\\bfor\\s*\\(\\s*(?:const|let|var)\\s+${escName}\\b[^=]*?\\s+(?:of|in)\\s+(\\[[\\s\\S]*?\\])`,
      "g",
    ),
    // v-for="varName in [...]" / v-for="(varName, idx) in [...]"
    new RegExp(
      `v-for\\s*=\\s*"\\s*\\(?\\s*${escName}\\b[^"]*?\\bin\\s+(\\[[\\s\\S]*?\\])`,
      "g",
    ),
    // [...].map((varName) => ...) 等
    new RegExp(
      `(\\[[\\s\\S]*?\\])\\s*\\.(?:map|forEach|filter|flatMap|find|some|every|reduce)\\s*\\(\\s*\\(?\\s*${escName}\\b`,
      "g",
    ),
  ];

  for (const re of patterns) {
    let m;
    while ((m = re.exec(content)) !== null) {
      if (mask && !mask[m.index]) continue;
      const arr = m[1];
      const valRe = new RegExp(STR_VALUE_SRC, "g");
      let vm;
      while ((vm = valRe.exec(arr)) !== null) {
        values.push(unescapeStringValue(vm[2]));
      }
    }
  }

  return values;
};

/**
 * `??` `||` `&&` などで連結された複合式を部分式に分割する
 * @param {string} expr
 * @returns {string[]}
 */
const splitCompoundExpr = (expr) => {
  return expr
    .split(/\s*(?:\?\?|\|\||&&)\s*/)
    .map((e) => e.trim())
    .filter(Boolean);
};

/**
 * 動的t()呼び出しの引数式を解析しやすい形に正規化する
 * @param {string} raw
 * @returns {string}
 */
const normalizeExpr = (raw) => {
  let expr = raw.replace(/\s+/g, " ").trim();

  // as Type / satisfies Type を末尾から剥がす（括弧を含まない型のみ対象）
  let prev;
  do {
    prev = expr;
    expr = expr.replace(/\s+(?:as|satisfies)\s+[^()]*$/, "").trim();
  } while (expr !== prev);

  // 末尾の !
  expr = expr.replace(/!+$/, "").trim();

  // optional chaining
  expr = expr.replace(/\?\./g, ".");

  // 外側 ( ... )
  while (expr.startsWith("(") && expr.endsWith(")")) {
    let depth = 0;
    let canStrip = true;
    for (let k = 0; k < expr.length; k++) {
      if (expr[k] === "(") depth++;
      else if (expr[k] === ")") {
        depth--;
        if (depth === 0 && k < expr.length - 1) {
          canStrip = false;
          break;
        }
      }
    }
    if (!canStrip) break;
    expr = expr.slice(1, -1).trim();
  }

  return expr.trim();
};

/**
 * 単一の部分式から静的に取りうる文字列値を解析する
 * @param {string} content
 * @param {Uint8Array | null} mask
 * @param {string} expr
 * @returns {string[]}
 */
const resolveSingleExpr = (content, mask, expr) => {
  // 関数呼び出し・三項演算子・否定など複雑な式は対象外
  if (expr.includes("(") || expr.includes("?") || expr.startsWith("!"))
    return [];

  if (expr.includes("[")) {
    // obj[key] 形式 → オブジェクト全体の値を収集
    const objName = expr.split("[")[0].trim();
    if (/^[a-zA-Z_$][a-zA-Z0-9_$.]*$/.test(objName)) {
      return findObjectValues(content, mask, objName);
    }
  } else if (expr.includes(".")) {
    // obj.prop 形式 → プロパティ名で値を収集
    const propName = expr.split(".").pop()?.trim();
    if (propName && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(propName)) {
      return findPropertyValues(content, mask, propName);
    }
  } else if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(expr)) {
    // 単純な変数 → 変数代入と配列リテラル反復の両方から候補を集約
    return [
      ...findVariableValues(content, mask, expr),
      ...findArrayIterationValues(content, mask, expr),
    ];
  }

  return [];
};

/**
 * ファイル内の動的t()呼び出しを抽出し、静的解析で取りうるキー候補を収集する
 *
 * @param {string} content
 * @param {{ isVue?: boolean }} [options]
 * @returns {{
 *   dynamicCalls: Array<{expr: string, position: number, isDollarT: boolean, resolved: string[]}>,
 *   resolvedKeys: Set<string>
 * }}
 */
export const analyzeDynamicTCalls = (content, options = {}) => {
  const dynamicCalls = [];
  const resolvedKeys = new Set();
  const mask = options.mask ?? buildCodeMask(content, options.isVue);

  // t( または $t( に続く非リテラルの引数を検出
  // (?<![\w.$]) でメソッド呼び出し（obj.t() など）を除外
  const tCallPattern = /(?:\$t|(?<![\w.$])t)\s*\(\s*/g;
  const MAX_EXPR_LEN = 500;
  let match;

  while ((match = tCallPattern.exec(content)) !== null) {
    if (!mask[match.index]) continue;

    const startIdx = match.index + match[0].length;
    const firstChar = content[startIdx];

    // 文字列リテラルは静的パターンで処理済み → スキップ
    if (firstChar === "'" || firstChar === '"' || firstChar === "`") continue;
    if (firstChar === undefined || !/[a-zA-Z_$]/.test(firstChar)) continue;

    // 引数式を文字単位で取り出す（ネストした []() を考慮）
    let expr = "";
    let parenDepth = 0;
    let bracketDepth = 0;
    let i = startIdx;

    while (i < content.length && expr.length < MAX_EXPR_LEN) {
      const ch = content[i];
      if (ch === "(") parenDepth++;
      else if (ch === ")") {
        if (parenDepth === 0) break; // t() の閉じ
        parenDepth--;
      } else if (ch === "[") bracketDepth++;
      else if (ch === "]") bracketDepth--;
      else if (ch === "," && parenDepth === 0 && bracketDepth === 0) break;

      expr += ch;
      i++;
    }

    expr = normalizeExpr(expr);
    if (!expr || !/^[a-zA-Z_$]/.test(expr)) continue;

    const resolved = [];
    for (const part of splitCompoundExpr(expr)) {
      resolved.push(...resolveSingleExpr(content, mask, part));
    }

    dynamicCalls.push({
      expr,
      position: match.index,
      isDollarT: match[0].trimStart().startsWith("$t"),
      resolved,
    });

    resolved.forEach((k) => resolvedKeys.add(k));
  }

  return { dynamicCalls, resolvedKeys };
};

/**
 * 1ファイル分のcontentからi18nキー使用情報を抽出する
 *
 * @param {string} content
 * @param {boolean} [isVueFile=false]
 * @returns {{
 *   usedKeys: Set<string>,
 *   usedKeysWithLocation: Array,
 *   tVueCount: number,
 *   tTsCount: number,
 *   dollarTCount: number,
 *   dynamicCallCount: number,
 *   unresolvedDynamicCount: number,
 * }}
 */
export const extractKeysFromContent = (content, isVueFile = false) => {
  const usedKeys = new Set();
  const usedKeysWithLocation = [];
  let tVueCount = 0;
  let tTsCount = 0;
  let dollarTCount = 0;
  let dynamicCallCount = 0;
  let unresolvedDynamicCount = 0;

  const mask = buildCodeMask(content, isVueFile);

  const lineOffsets = [0];
  for (let i = 0; i < content.length; i++) {
    if (content[i] === "\n") lineOffsets.push(i + 1);
  }
  const lineOf = (pos) => {
    let lo = 0,
      hi = lineOffsets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineOffsets[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  // パターン1: $t('key') または t('key') — シングル/ダブルクォート
  const staticQuotePattern = /(?:\$t|(?<![\w.$])t)\s*\(\s*(['"])([\s\S]*?)\1/g;
  let match;
  while ((match = staticQuotePattern.exec(content)) !== null) {
    if (!mask[match.index]) continue;

    if (match[0].startsWith("$t")) dollarTCount++;
    else if (isVueFile) tVueCount++;
    else tTsCount++;

    const key = unescapeStringValue(match[2]);
    usedKeys.add(key);
    usedKeysWithLocation.push({
      key,
      line: lineOf(match.index),
      fullMatch: match[0].trim(),
    });
  }

  // パターン2: $t(`key`) または t(`key`) — バッククォート（動的変数なし）
  const staticBacktickPattern = /(?:\$t|(?<![\w.$])t)\s*\(\s*`([\s\S]*?)`/g;
  while ((match = staticBacktickPattern.exec(content)) !== null) {
    if (!mask[match.index]) continue;
    if (match[1].includes("${")) continue;

    if (match[0].startsWith("$t")) dollarTCount++;
    else if (isVueFile) tVueCount++;
    else tTsCount++;

    const key = unescapeStringValue(match[1]);
    usedKeys.add(key);
    usedKeysWithLocation.push({
      key,
      line: lineOf(match.index),
      fullMatch: match[0].trim(),
    });
  }

  // パターン3: 動的引数の t() — 静的解析でキー候補を収集
  const { dynamicCalls } = analyzeDynamicTCalls(content, {
    isVue: isVueFile,
    mask,
  });

  for (const call of dynamicCalls) {
    dynamicCallCount++;
    if (call.resolved.length === 0) {
      unresolvedDynamicCount++;
    }

    const lineNumber = lineOf(call.position);

    for (const key of call.resolved) {
      usedKeys.add(key);
      usedKeysWithLocation.push({
        key,
        line: lineNumber,
        fullMatch: `t(${call.expr})`,
        isDynamic: true,
        expr: call.expr,
      });
    }

    if (call.resolved.length === 0) {
      usedKeysWithLocation.push({
        key: null,
        line: lineNumber,
        fullMatch: `t(${call.expr})`,
        isDynamic: true,
        expr: call.expr,
        unresolved: true,
      });
    }
  }

  return {
    usedKeys,
    usedKeysWithLocation,
    tVueCount,
    tTsCount,
    dollarTCount,
    dynamicCallCount,
    unresolvedDynamicCount,
  };
};

/**
 * ソースファイル内で使用されている i18n キーを収集する
 * @returns {Promise<{
 *   usedKeys: Set<string>,
 *   usedKeysWithLocation: Array,
 *   tVueCount: number,
 *   tTsCount: number,
 *   dollarTCount: number,
 *   dynamicCallCount: number,
 *   unresolvedDynamicCount: number,
 * }>}
 */
export const findUsedKeys = async () => {
  const usedKeys = new Set();
  const usedKeysWithLocation = [];
  const files = [];
  let tVueCount = 0;
  let tTsCount = 0;
  let dollarTCount = 0;
  let dynamicCallCount = 0;
  let unresolvedDynamicCount = 0;

  // SEARCH_DIRS を並列に走査（files への push はシングルスレッドなので安全）
  await Promise.all(SEARCH_DIRS.map((dir) => walkDir(dir, files)));

  console.log(`Scanning ${files.length} files...`);

  for (const file of files) {
    let raw;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch (error) {
      console.warn(`Warning: Failed to read file ${file}:`, error.message);
      continue;
    }

    const isVueFile = file.endsWith(".vue");
    const relFile = path.relative(projectRoot, file);
    const result = extractKeysFromContent(raw, isVueFile);

    result.usedKeys.forEach((k) => usedKeys.add(k));
    for (const entry of result.usedKeysWithLocation) {
      usedKeysWithLocation.push({ ...entry, file: relFile });
    }
    tVueCount += result.tVueCount;
    tTsCount += result.tTsCount;
    dollarTCount += result.dollarTCount;
    dynamicCallCount += result.dynamicCallCount;
    unresolvedDynamicCount += result.unresolvedDynamicCount;
  }

  return {
    usedKeys,
    usedKeysWithLocation,
    tVueCount,
    tTsCount,
    dollarTCount,
    dynamicCallCount,
    unresolvedDynamicCount,
  };
};
