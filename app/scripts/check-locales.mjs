import path from "path";
import { collectLeafKeys, loadJson, localeDir, projectRoot } from "./utils.mjs";

async function main() {
  const jaPath = path.resolve(localeDir, "ja.json");
  const enPath = path.resolve(localeDir, "en.json");

  console.log(`locale fileを比較します:`);
  console.log(`  - JA: ${path.relative(projectRoot, jaPath)}`);
  console.log(`  - EN: ${path.relative(projectRoot, enPath)}\n`);

  let jaJson, enJson;
  try {
    jaJson = await loadJson(jaPath);
    enJson = await loadJson(enPath);
  } catch (error) {
    console.error(`locale fileの読み込みに失敗しました: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const jaKeys = new Set(collectLeafKeys(jaJson));
  const enKeys = new Set(collectLeafKeys(enJson));

  const missingInEn = [...jaKeys].filter((key) => !enKeys.has(key)).sort();
  const missingInJa = [...enKeys].filter((key) => !jaKeys.has(key)).sort();

  if (missingInEn.length === 0 && missingInJa.length === 0) {
    console.log("✅ JA と EN のキーがすべて一致しています");
    return;
  }

  if (missingInEn.length > 0) {
    console.log(
      `❌ ${missingInEn.length} 個のキーがJAに存在しますが、ENに存在しません。両方のファイルでキー構造が一致するように修正してください`,
    );
    console.log(missingInEn.map((key) => `  - ${key}`).join("\n") + "\n");
  }

  if (missingInJa.length > 0) {
    console.log(
      `❌ ${missingInJa.length} 個のキーがENに存在しますが、JAに存在しません。両方のファイルでキー構造が一致するように修正してください`,
    );
    console.log(missingInJa.map((key) => `  - ${key}`).join("\n") + "\n");
  }

  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
