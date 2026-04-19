<script setup lang="ts">
const { t, locale, locales, setLocale } = useTypedT();
</script>

<template>
  <UContainer class="py-10 max-w-xl">
    <UCard>
      <template #header>
        <h1 class="text-xl font-bold">i18n Demo</h1>
      </template>

      <!-- 言語切り替え -->
      <div class="mb-6">
        <p class="text-sm text-muted mb-2">{{ t("言語") }}</p>
        <div class="flex gap-2">
          <UButton
            v-for="loc in locales"
            :key="loc.code"
            :variant="locale === loc.code ? 'solid' : 'outline'"
            @click="setLocale(loc.code as 'ja' | 'en')"
          >
            {{ loc.name }}
          </UButton>
        </div>
      </div>

      <!-- 基本的な翻訳 -->
      <div>
        <p class="text-sm font-semibold mb-2">useTypedT()</p>
        <UTable
          :data="[
            { key: `t('ようこそ')`, result: t('ようこそ') },
            {
              key: `t('こんにちは、{name}さん', { name: 'World' })`,
              result: t('こんにちは、{name}さん', { name: 'World' }),
            },
            { key: `t('人', 1)`, result: t('人', 1) },
            { key: `t('人', 3)`, result: t('人', 3) },
          ]"
          :columns="[
            { accessorKey: 'key', header: 'コード' },
            { accessorKey: 'result', header: '結果' },
          ]"
        />
      </div>
    </UCard>
  </UContainer>
</template>
