<script setup lang="ts">
import CornerSprig from './CornerSprig.vue';
</script>

<template>
  <div class="pointer-events-none fixed inset-0 z-0 hidden md:block" aria-hidden="true">
    <!-- 四角植物边饰：像一本书的压花边框，只露在页面边缘 -->
    <div class="absolute -left-10 -top-8 w-[300px] opacity-100">
      <CornerSprig class="w-full" />
    </div>
    <div class="absolute -right-10 -top-8 w-[300px] opacity-100">
      <CornerSprig class="w-full" :mirror="true" />
    </div>
    <div class="absolute -bottom-12 -left-12 w-[270px] opacity-75 [transform:scaleY(-1)]">
      <CornerSprig class="w-full" />
    </div>
    <div class="absolute -bottom-12 -right-12 w-[270px] opacity-75 [transform:scaleY(-1)]">
      <CornerSprig class="w-full" :mirror="true" />
    </div>
  </div>
</template>
