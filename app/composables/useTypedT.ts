import { i18nKeys, type I18nKey } from "~/locales/generated/i18n-keys";

/**
 * 型安全な i18n composable
 * useI18n().t() は vue-i18n の型設計上 string を何でも受け入れてしまうため、
 * このラッパーを使うことで第1引数を I18nKey に制限し、エディタがエラーを出せるようにする。
 *
 * また、JSON 側で `"人": { "singular": "person", "plural": "people" }` のように
 * 独自の singular/plural 形式で書かれている場合、第2引数に number を渡すと
 * 自動で `"人.singular"` / `"人.plural"` を引く。
 *
 * @example
 * const { t } = useTypedT()
 * t('ホーム')                                  // OK
 * t('存在しないキー')                          // 型エラー
 * t('こんにちは、{name}さん', { name: 'World' }) // 変数埋め込み
 * t('人', 1) // en: 'person'
 * t('人', 3) // en: 'people'
 */
type TypedT = {
  (key: I18nKey): string;
  (key: I18nKey, count: number): string;
  (key: I18nKey, params: Record<string, unknown>): string;
};

export function useTypedT() {
  const { t: _t, locale, locales, setLocale } = useI18n();

  // vue-i18n の t() は実際にはオブジェクトを返すこともあるため、unknown 経由でアクセスする
  const tString = _t as (
    key: string,
    params?: Record<string, unknown>,
  ) => string;
  const t: TypedT = (
    key: I18nKey,
    countOrParams?: number | Record<string, unknown>,
  ): string => {
    // 変数埋め込みの場合は素直に委譲
    // 例: t('こんにちは、{name}さん', { name: 'World' })
    if (typeof countOrParams === "object") {
      return tString(key, countOrParams);
    }

    // 第2引数なしは素のキーを引くだけ
    if (countOrParams === undefined) {
      return tString(key);
    }

    // count あり：i18nKeys に "${key}.singular" があれば singular/plural 形式
    // 例: t('人', 1) => 'person'(en) / '人'(ja), t('人', 3) => 'people'(en) / '人'(ja)
    if ((i18nKeys as readonly string[]).includes(`${key}.singular`)) {
      const form = countOrParams === 1 ? "singular" : "plural";
      return tString(`${key}.${form}`);
    }

    return tString(key);
  };

  return { t, locale, locales, setLocale };
}
