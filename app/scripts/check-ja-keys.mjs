import path from "path";
import { loadJson, localeDir, projectRoot } from "./utils.mjs";

const jaPath = path.resolve(localeDir, "ja.json");

/**
 * 再帰的にキーと値を比較する
 * @param {any} obj
 * @param {string} prefix
 * @returns {Array<{key: string, value: string}>}
 */
const findSameKeyValue = (obj, prefix = "") => {
  if (typeof obj !== "object" || obj === null) {
    return [];
  }

  const results = [];
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;

    if (typeof value === "object" && value !== null) {
      results.push(...findSameKeyValue(value, fullKey));
    } else if (typeof value === "string") {
      // singular, pluralの場合は親のキー（prefix）と比較する
      if (key === "singular" || key === "plural") {
        if (prefix !== value) {
          results.push({ key: fullKey, value, expected: prefix });
        }
        continue;
      }
      // JSON.parse を通じて読み込まれているため、バックスラッシュなどの特殊文字は正しく解釈されている
      if (key !== value) {
        results.push({ key: fullKey, value });
      }
    }
  }
  return results;
};

async function main() {
  console.log(`ja.jsonのキーと値の一致を確認します`);

  const jaJson = await loadJson(jaPath);

  const diffEntries = findSameKeyValue(jaJson);
  if (diffEntries.length === 0) {
    console.log("✅ キーと値が異なるエントリはありませんでした");
    return;
  }

  console.log(
    `❌ キーと値が異なるエントリが ${diffEntries.length} 件あります:`,
  );
  diffEntries.forEach(({ key, value, expected }) => {
    console.log(`  - キー: "${key}"`);
    console.log(`    値: "${value}"`);
    if (expected) {
      console.log(
        `    期待値: "${expected}" (親キーと一致している必要があります)`,
      );
    }
  });

  // 差分がある場合は終了コードを 1 に設定
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
