import path from "path";

export const SOURCE_EXTENSIONS = [".vue", ".ts", ".tsx"];

export const projectRoot = path.resolve(import.meta.dirname, "../..");
export const localeDir = path.resolve(projectRoot, "app/locales");
export const SEARCH_DIRS = [
  path.resolve(projectRoot, "app"),
  path.resolve(projectRoot, "server"),
];

export const IGNORE_DIRS = [
  "node_modules",
  "dist",
  ".nuxt",
  "generated",
  ".output",
  "test",
  "tests",
];

