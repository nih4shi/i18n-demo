export default defineNuxtConfig({
  future: { compatibilityVersion: 4 },
  compatibilityDate: "2024-11-01",
  css: ["~/assets/css/main.css"],
  modules: ["@nuxt/ui", "@nuxtjs/i18n"],
  i18n: {
    restructureDir: "app",
    locales: [
      { code: "ja", language: "ja-JP", name: "日本語", file: "ja.json" },
      { code: "en", language: "en-US", name: "English", file: "en.json" },
    ],
    defaultLocale: "ja",
    strategy: "no_prefix",
  },
});
