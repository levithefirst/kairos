<script setup lang="ts">
defineProps<{ v: string; l: string; href?: string }>()
</script>
<template>
  <div class="k-stat">
    <a v-if="href" :href="href" target="_blank" rel="noopener"><div class="v">{{ v }}</div><div class="l">{{ l }}</div></a>
    <template v-else><div class="v">{{ v }}</div><div class="l">{{ l }}</div></template>
  </div>
</template>
