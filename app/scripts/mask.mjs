/**
 * JSソース文字列に対し、各位置が「コード本体」かどうかのUint8Arrayを返す
 * 1=コード本体
 * 0=コメント/文字列/テンプレ本文
 *
 * テンプレートリテラルの内側はコード本体として扱う
 *
 * @param {string} content
 * @returns {Uint8Array}
 */
const buildJsCodeMask = (content) => {
  const len = content.length;
  const mask = new Uint8Array(len);
  let i = 0;

  while (i < len) {
    const ch = content[i];
    const next = content[i + 1];

    // /* ... */ ブロックコメント
    if (ch === "/" && next === "*") {
      const end = content.indexOf("*/", i + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }

    // // 行コメント
    if (ch === "/" && next === "/") {
      while (i < len && content[i] !== "\n") i++;
      continue;
    }

    // <!-- ... --> HTML コメント（vue テンプレート用）
    if (ch === "<" && content.startsWith("<!--", i)) {
      const end = content.indexOf("-->", i + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    // ' ... ' / " ... " 文字列
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      while (i < len) {
        const c = content[i];
        if (c === "\\" && i + 1 < len) {
          i += 2;
          continue;
        }
        if (c === quote) {
          i++;
          break;
        }
        if (c === "\n") break;
        i++;
      }
      continue;
    }

    // ` ... ` テンプレートリテラル（${}の内側はコードとして扱う）
    if (ch === "`") {
      i++;
      while (i < len) {
        const c = content[i];
        if (c === "\\" && i + 1 < len) {
          i += 2;
          continue;
        }
        if (c === "`") {
          i++;
          break;
        }
        if (c === "$" && content[i + 1] === "{") {
          i += 2;
          let depth = 1;
          while (i < len && depth > 0) {
            const cc = content[i];
            mask[i] = 1;
            if (cc === "{") {
              depth++;
              i++;
            } else if (cc === "}") {
              depth--;
              i++;
              if (depth === 0) break;
            } else if (cc === "'" || cc === '"' || cc === "`") {
              const q = cc;
              i++;
              while (i < len) {
                const ic = content[i];
                if (ic === "\\" && i + 1 < len) {
                  i += 2;
                  continue;
                }
                if (ic === q) {
                  i++;
                  break;
                }
                if (q !== "`" && ic === "\n") break;
                i++;
              }
            } else {
              i++;
            }
          }
          continue;
        }
        i++;
      }
      continue;
    }

    mask[i] = 1;
    i++;
  }

  return mask;
};

/**
 * Vueファイル用のコードマスクを構築する
 * `<script>` 内部はJSマスクを適用し、テンプレート部分はコード本体扱い（HTMLコメントだけは除外）
 *
 * @param {string} content
 * @returns {Uint8Array}
 */
const buildVueCodeMask = (content) => {
  const mask = new Uint8Array(content.length).fill(1);

  const scriptRe = /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi;
  const scriptRanges = [];
  let m;
  while ((m = scriptRe.exec(content)) !== null) {
    const openEnd = m.index + m[0].indexOf(">") + 1;
    const closeStart = m.index + m[0].length - "</script>".length;
    scriptRanges.push([openEnd, closeStart]);
  }

  // <script>内部のみJSマスクを適用
  for (const [start, end] of scriptRanges) {
    const slice = content.slice(start, end);
    const sliceMask = buildJsCodeMask(slice);
    for (let k = 0; k < sliceMask.length; k++) {
      mask[start + k] = sliceMask[k];
    }
  }

  // <script>の外側にあるHTMLコメントを0化
  const htmlCommentRe = /<!--[\s\S]*?-->/g;
  while ((m = htmlCommentRe.exec(content)) !== null) {
    const inScript = scriptRanges.some(([s, e]) => m.index >= s && m.index < e);
    if (inScript) continue;
    for (let k = m.index; k < m.index + m[0].length; k++) {
      mask[k] = 0;
    }
  }

  return mask;
};

/**
 * isVueフラグに応じたコードマスクを返す内部ユーティリティ
 * extractor.mjs から利用する
 *
 * @param {string} content
 * @param {boolean} [isVue=false]
 * @returns {Uint8Array}
 */
export const buildCodeMask = (content, isVue = false) =>
  isVue ? buildVueCodeMask(content) : buildJsCodeMask(content);

/**
 * contentと同じ長さの文字列を返し、コメント・文字列・テンプレートリテラル本文を空白に置換する（行番号は維持）
 *
 * @param {string} content
 * @param {{ isVue?: boolean }} [options]
 * @returns {string}
 */
export const maskNonCode = (content, options = {}) => {
  const mask = buildCodeMask(content, options.isVue);
  let out = "";
  for (let i = 0; i < content.length; i++) {
    if (mask[i]) {
      out += content[i];
    } else {
      out += content[i] === "\n" ? "\n" : " ";
    }
  }
  return out;
};
