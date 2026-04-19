import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { projectRoot, localeDir } from "./utils.mjs";

/**
 * オブジェクトのキーを再帰的にソートする
 * @param {object} obj ソートするオブジェクト
 *
 * @returns {object} キーがソートされた新しいオブジェクト
 */
export const sortObject = (obj) => {
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
    return obj;
  }

  const sorted = {};
  const keys = Object.keys(obj).sort((a, b) => a.localeCompare(b, "en"));

  for (const key of keys) {
    sorted[key] = sortObject(obj[key]);
  }
  return sorted;
};

// check mode では元のコンテンツ文字列との比較が必要なため loadJson は使わず直接読み込む
async function processLocaleFile(filePath, isCheckMode = false) {
  const content = await fs.readFile(filePath, "utf8");
  const sortedContent =
    JSON.stringify(sortObject(JSON.parse(content)), null, 2) + "\n";
  const relPath = path.relative(projectRoot, filePath);

  if (isCheckMode) {
    if (content !== sortedContent) {
      console.error(`❌ ソートされていません: ${relPath}`);
      return false;
    }
    console.log(`✅ ソート済み: ${relPath}`);
    return true;
  }

  await fs.writeFile(filePath, sortedContent, "utf8");
  console.log(`✅ ソートしました: ${relPath}`);
  return true;
}

export async function sortLocales(options = {}) {
  const isCheckMode = options.check || false;
  const localeFiles = (await fs.readdir(localeDir)).filter((f) =>
    f.endsWith(".json"),
  );

  let allGood = true;
  for (const locale of localeFiles) {
    const filePath = path.resolve(localeDir, locale);
    const success = await processLocaleFile(filePath, isCheckMode);
    if (!success) allGood = false;
  }
  return allGood;
}

// 直接実行された場合のみ main を動かす
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const isCheckMode = process.argv.includes("--check");
  sortLocales({ check: isCheckMode })
    .then((allGood) => {
      if (isCheckMode && !allGood) {
        console.log(
          "\n💡 `pnpm run i18n:fix-sort` を実行するとソートを修正できます",
        );
        process.exitCode = 1;
      }
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
