import { promises as fs } from "fs";
import path from "path";
import {
  collectLeafKeys,
  findUsedKeys,
  loadJson,
  localeDir,
} from "./utils.mjs";
import { sortLocales } from "./fix-sort.mjs";
import { generateI18nKeys } from "./generate-keys.mjs";

/**
 * オブジェクトからキーを削除し、空になった親オブジェクトも再帰的に削除する
 * @param {object} obj - 対象のオブジェクト
 * @param {string} keyPath - 削除するキーのパス（例: "person.singular"）
 */
const deleteKey = (obj, keyPath) => {
  // キー自体がトップレベルに存在する場合はそのまま削除（"読み込み中..." のようにドットを含むキーに対応）
  if (Object.prototype.hasOwnProperty.call(obj, keyPath)) {
    delete obj[keyPath];
    return;
  }

  const keys = keyPath.split(".");
  const lastKey = keys.pop();
  let current = obj;
  const stack = [];

  for (const key of keys) {
    if (!current[key]) return;
    stack.push({ obj: current, key });
    current = current[key];
  }

  delete current[lastKey];

  while (stack.length > 0) {
    const { obj, key } = stack.pop();
    if (
      typeof obj[key] === "object" &&
      obj[key] !== null &&
      Object.keys(obj[key]).length === 0
    ) {
      delete obj[key];
    } else {
      break;
    }
  }
};

async function main() {
  console.log(`未使用のi18nキーを確認します`);

  const localeFiles = (await fs.readdir(localeDir)).filter((f) =>
    f.endsWith(".json"),
  );

  const allDefinedKeysSet = new Set();
  for (const file of localeFiles) {
    const filePath = path.resolve(localeDir, file);
    const json = await loadJson(filePath);
    collectLeafKeys(json).forEach((key) => allDefinedKeysSet.add(key));
  }

  const allDefinedKeys = [...allDefinedKeysSet].sort();
  const logicalDefinedKeyCount = new Set(
    allDefinedKeys.map((key) => key.replace(/\.(singular|plural)$/, "")),
  ).size;
  console.log(`合計で ${logicalDefinedKeyCount} 個のキーが定義されています`);

  const {
    usedKeys,
    usedKeysWithLocation,
    tVueCount,
    tTsCount,
    dynamicCallCount,
    unresolvedDynamicCount,
  } = await findUsedKeys();
  console.log(`${usedKeys.size} 個のキーが使用されています`);

  const unusedKeys = allDefinedKeys.filter((key) => {
    if (usedKeys.has(key)) return false;

    // useTypedT() の自動補完ロジックを考慮
    // 例: JSON側が 'person.singular' で、ソース内で 'person' が使われていれば使用済みとみなす
    if (key.endsWith(".singular") || key.endsWith(".plural")) {
      const parentKey = key.replace(/\.(singular|plural)$/, "");
      if (usedKeys.has(parentKey)) return false;
    }

    return true;
  });

  if (unusedKeys.length === 0) {
    console.log("\n✅ 定義されているすべての i18n キーが使用されています");
  } else {
    console.log(`\n⚠️ 未使用の i18n キーが ${unusedKeys.length} 個あります:`);

    console.log(
      unusedKeys
        .sort()
        .map((key) => `  - ${key}`)
        .join("\n"),
    );

    console.log(`\n💡 合計: ${unusedKeys.length} キー`);

    const shouldDelete =
      process.argv.includes("--delete") || process.argv.includes("-d");

    if (shouldDelete) {
      for (const file of localeFiles) {
        if (!file.endsWith(".json")) continue;
        const filePath = path.resolve(localeDir, file);
        const json = await loadJson(filePath);

        const keysInFile = new Set(collectLeafKeys(json));
        let removedCount = 0;

        unusedKeys.forEach((key) => {
          if (keysInFile.has(key)) {
            deleteKey(json, key);
            removedCount++;
          }
        });

        await fs.writeFile(
          filePath,
          JSON.stringify(json, null, 2) + "\n",
          "utf8",
        );
        console.log(`✅ ${file}: ${removedCount} 個の未使用キーを削除しました`);
      }

      console.log("\n🔄 ソートとキー定義ファイルの再生成を実行しています…");
      await sortLocales();
      await generateI18nKeys();

      process.exitCode = 0;
    } else {
      console.log(
        "\n💡 `-- --delete` オプションを付けて実行すると未使用キーを自動削除できます",
      );
      process.exitCode = 1;
    }
  }

  // $t / t の使用状況サマリーを表示
  console.log(`\n📊 使用状況:`);
  console.log(`  - t() in .vue:            ${tVueCount}`);
  console.log(`  - t() in .ts/.tsx:        ${tTsCount}`);

  // 動的 t() 呼び出しがある場合は解析結果を詳細表示
  if (dynamicCallCount > 0) {
    console.log(
      `\n🔍 動的 t() 呼び出し（静的解析済み）: ${dynamicCallCount} 件`,
    );
    if (unresolvedDynamicCount > 0) {
      console.log(
        `  ⚠️  ${unresolvedDynamicCount} 件は静的解析で解決できませんでした — 手動で確認してください`,
      );
    }
    const resolvedCount = dynamicCallCount - unresolvedDynamicCount;
    if (resolvedCount > 0) {
      console.log(`  ✅ ${resolvedCount} 件はキーチェックに含まれています`);
    }

    // 静的解析で解決できなかった動的呼び出しの一覧を表示
    const unresolvedCalls = usedKeysWithLocation.filter((u) => u.unresolved);
    for (const u of unresolvedCalls) {
      console.log(`  - ${u.file}:${u.line}: t(${u.expr})`);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
