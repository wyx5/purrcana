<script setup lang="ts">
// 星空背景组件：随机生成星星
const starCount = 80;
const stars = Array.from({ length: starCount }, () => ({
  top: Math.random() * 100,
  left: Math.random() * 100,
  duration: 2 + Math.random() * 4,
  delay: Math.random() * 4,
  size: 1 + Math.random() * 2,
}));
</script>

<template>
  <div class="starfield" aria-hidden="true">
    <div
      v-for="(star, i) in stars"
      :key="i"
      class="star"
      :style="{
        top: star.top + '%',
        left: star.left + '%',
        width: star.size + 'px',
        height: star.size + 'px',
        '--duration': star.duration + 's',
        '--delay': star.delay + 's',
      }"
    />
    <!-- 一轮大月亮 -->
    <div class="absolute top-10 right-16 w-24 h-24 rounded-full bg-gradient-to-br from-moon-300 to-moon-500 opacity-20 blur-sm" />
  </div>
</template>

<style scoped>
.star {
  box-shadow: 0 0 4px rgba(232, 228, 240, 0.8);
}
</style>
