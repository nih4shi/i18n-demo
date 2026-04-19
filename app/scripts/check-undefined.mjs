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

const baseLocale = process.env.I18N_BASE_LOCALE || "ja";

async function main() {
  console.log(`未定義のi18nキーを確認します`);

  const localeFiles = (await fs.readdir(localeDir)).filter((f) =>
    f.endsWith(".json"),
  );

  // 各locale fileをパースし、定義済みキーのSetを構築
  const localeData = {};
  for (const file of localeFiles) {
    const filePath = path.resolve(localeDir, file);
    const json = await loadJson(filePath);
    localeData[file] = {
      path: filePath,
      json: json,
      keys: new Set(collectLeafKeys(json)),
    };
  }

  // 使用中のi18nキーを収集
  let {
    usedKeys,
    usedKeysWithLocation,
    tVueCount,
    tTsCount,
    dollarTCount,
    dynamicCallCount,
    unresolvedDynamicCount,
  } = await findUsedKeys();
  console.log(`${usedKeys.size} 個のキーを検出しました`);

  // locale file毎に「使用されているが定義されていないキー」を抽出
  const undefinedResults = {};
  let totalUndefinedCount = 0;

  for (const file of localeFiles) {
    const definedKeys = localeData[file].keys;
    const undefinedKeys = usedKeysWithLocation.filter(({ key, unresolved }) => {
      // 動的呼び出しで静的解析できなかったキー・null キーは除外
      if (unresolved || key === null) return false;
      // 定義済みキーは除外
      if (definedKeys.has(key)) return false;

      // useTypedT() の自動補完ロジックを考慮:
      // singular / plural の子キーが存在する場合、親キー自体は有効として扱う
      if (
        definedKeys.has(`${key}.singular`) ||
        definedKeys.has(`${key}.plural`)
      ) {
        return false;
      }

      return true;
    });

    undefinedResults[file] = undefinedKeys;
    totalUndefinedCount += undefinedKeys.length;
  }

  if (totalUndefinedCount === 0) {
    console.log(
      "\n✅ 使用中のすべての i18n キーがロケールファイルに定義されています",
    );
  } else {
    // 未定義キーをロケールファイルごとに表示
    for (const file of localeFiles) {
      const undefinedKeys = undefinedResults[file];
      if (undefinedKeys.length === 0) {
        console.log(`\n✅ ${file}: すべてのキーが定義されています`);
        continue;
      }

      const uniqueKeys = [...new Set(undefinedKeys.map((k) => k.key))].sort();
      console.log(
        `\n❌ ${file}: 未定義キーが ${uniqueKeys.length} 個あります:`,
      );
      console.log(uniqueKeys.map((key) => `  - ${key}`).join("\n"));
    }

    // --fix / -f フラグが指定された場合、不足キーをロケールファイルに自動追加
    const shouldFix =
      process.argv.includes("--fix") || process.argv.includes("-f");

    if (shouldFix) {
      console.log("\n🛠 不足しているキーを追加しています…");
      for (const file of localeFiles) {
        const undefinedKeys = undefinedResults[file];
        if (undefinedKeys.length === 0) continue;

        const json = localeData[file].json;
        const uniqueKeys = [...new Set(undefinedKeys.map((k) => k.key))];

        uniqueKeys.forEach((key) => {
          // ja.json はキーを値として使用、それ以外は空文字列（翻訳待ち）
          // singular/plural が必要なキーは --fix では対応できないため手動で追加すること
          json[key] = file === `${baseLocale}.json` ? key : "";
        });

        const filePath = localeData[file].path;
        await fs.writeFile(
          filePath,
          JSON.stringify(json, null, 2) + "\n",
          "utf8",
        );
        console.log(`✅ ${file}: ${uniqueKeys.length} キーを追加しました`);
      }

      console.log(
        "\n⚠️ singular/plural が必要なキーは自動追加されません。該当キーは手動でネスト形式で追加してください",
      );

      // キー追加後にソートと型定義ファイルの再生成を実行
      console.log("\n🔄 ソートとキー定義ファイルの再生成を実行しています…");
      await sortLocales();
      await generateI18nKeys();
    } else {
      console.log(
        "\n💡 `-- --fix` オプションを付けて実行すると不足キーを自動追加できます",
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
