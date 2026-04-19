import { promises as fs } from "fs";
import path from "path";
import { IGNORE_DIRS, SOURCE_EXTENSIONS } from "./constants.mjs";

/**
 * JSONファイルを読み込む
 *
 * @param {string} filePath
 * @returns
 */
export const loadJson = async (filePath) => {
  let raw;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (err) {
    throw new Error(`Failed to read JSON file ${filePath}: ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to parse JSON file ${filePath}: ${err.message}`);
  }
};

/**
 * JSONオブジェクトから葉ノードのキーを再帰的に収集する
 *
 * @param {any} value
 * @param {string} prefix
 * @returns {string[]}
 */
export const collectLeafKeys = (value, prefix = "") => {
  if (typeof value !== "object" || value === null) {
    return [];
  }

  return Object.entries(value).flatMap(([key, nested]) => {
    const next = prefix ? `${prefix}.${key}` : key;
    if (typeof nested === "object" && nested !== null) {
      return collectLeafKeys(nested, next);
    }
    return [next];
  });
};

/**
 * ディレクトリを再帰的に走査してソースファイルのパスを収集する
 *
 * @param {string} dir
 * @param {string[]} fileList
 * @param {string[]} ignoreNames 無視するディレクトリ名（デフォルト: IGNORE_DIRS）
 * @returns {Promise<string[]>}
 */
export const walkDir = async (
  dir,
  fileList = [],
  ignoreNames = IGNORE_DIRS,
) => {
  let files;
  try {
    files = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn(`Warning: Failed to read directory ${dir}:`, error.message);
    }
    return fileList;
  }

  for (const file of files) {
    const filePath = path.join(dir, file.name);

    if (file.isDirectory()) {
      if (ignoreNames.includes(file.name)) continue;
      await walkDir(filePath, fileList, ignoreNames);
    } else if (file.isFile()) {
      if (SOURCE_EXTENSIONS.some((ext) => file.name.endsWith(ext))) {
        fileList.push(filePath);
      }
    }
  }

  return fileList;
};
