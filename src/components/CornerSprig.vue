<script setup lang="ts">
interface Props {
  /** 水平镜像，用来凑成对称的右上 / 右下角 */
  mirror?: boolean;
}

withDefaults(defineProps<Props>(), { mirror: false });
</script>

<template>
  <svg
    viewBox="0 0 240 240"
    fill="none"
    aria-hidden="true"
    :class="mirror ? '[transform:scaleX(-1)]' : ''"
  >
    <defs>
      <!-- 叶片：椭圆尖头 + 中脉，压在一根枝上就是一丛 -->
      <g id="moss-leaf">
        <path
          d="M0 0C11-8 27-7 38 0 27 7 11 8 0 0Z"
          fill="#A9B78E"
          fill-opacity="0.42"
          stroke="#88976C"
          stroke-width="0.8"
          stroke-opacity="0.6"
        />
        <path d="M3 0H33" stroke="#88976C" stroke-width="0.5" stroke-opacity="0.45" />
      </g>

      <!-- 五瓣小花 -->
      <g id="moss-bloom">
        <g fill="#FCF6E6" stroke="#C9AE79" stroke-width="0.7" stroke-opacity="0.85">
          <ellipse cx="0" cy="-7.2" rx="3.8" ry="5.8" />
          <ellipse cx="0" cy="-7.2" rx="3.8" ry="5.8" transform="rotate(72)" />
          <ellipse cx="0" cy="-7.2" rx="3.8" ry="5.8" transform="rotate(144)" />
          <ellipse cx="0" cy="-7.2" rx="3.8" ry="5.8" transform="rotate(216)" />
          <ellipse cx="0" cy="-7.2" rx="3.8" ry="5.8" transform="rotate(288)" />
        </g>
        <circle r="2.6" fill="#C0A05E" fill-opacity="0.7" />
      </g>
    </defs>

    <!-- 主枝：从书角斜伸进页面 -->
    <path
      d="M2 8C38 24 70 50 90 90c13 25 19 45 21 62"
      stroke="#88976C"
      stroke-width="1.1"
      stroke-linecap="round"
      stroke-opacity="0.6"
    />
    <!-- 侧枝 -->
    <path
      d="M40 30C27 56 25 82 32 110"
      stroke="#88976C"
      stroke-width="0.85"
      stroke-linecap="round"
      stroke-opacity="0.4"
    />

    <!-- 叶 -->
    <use href="#moss-leaf" transform="translate(13 15) rotate(-42) scale(0.86)" />
    <use href="#moss-leaf" transform="translate(23 21) rotate(118) scale(0.74)" />
    <use href="#moss-leaf" transform="translate(35 31) rotate(-46) scale(1)" />
    <use href="#moss-leaf" transform="translate(45 41) rotate(122) scale(0.82)" />
    <use href="#moss-leaf" transform="translate(57 53) rotate(-52) scale(0.94)" />
    <use href="#moss-leaf" transform="translate(68 66) rotate(118) scale(0.78)" />
    <use href="#moss-leaf" transform="translate(79 83) rotate(-56) scale(0.88)" />
    <use href="#moss-leaf" transform="translate(88 102) rotate(124) scale(0.72)" />
    <!-- 侧枝叶 -->
    <use href="#moss-leaf" transform="translate(36 52) rotate(104) scale(0.66)" />
    <use href="#moss-leaf" transform="translate(30 80) rotate(74) scale(0.6)" />

    <!-- 花 -->
    <use href="#moss-bloom" transform="translate(20 34) scale(1.05)" />
    <use href="#moss-bloom" transform="translate(52 78) scale(0.82)" />
    <use href="#moss-bloom" transform="translate(33 108) scale(0.68)" />

    <!-- 花苞与浆果 -->
    <path
      d="M70 74c3 3 2 8-1 10-3-2-4-7-1-10Z"
      fill="#C9AE79"
      fill-opacity="0.45"
      stroke="#C0A05E"
      stroke-width="0.5"
      stroke-opacity="0.6"
    />
    <circle cx="64" cy="96" r="1.5" fill="#C0A05E" fill-opacity="0.45" />
    <circle cx="60" cy="103" r="1.1" fill="#C0A05E" fill-opacity="0.35" />
  </svg>
</template>
