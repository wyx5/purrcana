<script setup lang="ts">
import { computed } from 'vue';

interface Props {
  size?: 'sm' | 'md' | 'lg';
  mood?: 'idle' | 'happy' | 'thinking' | 'sleepy' | 'excited';
  message?: string;
}

const props = withDefaults(defineProps<Props>(), {
  size: 'md',
  mood: 'idle',
  message: '',
});

const px = computed(() => {
  switch (props.size) {
    case 'sm': return 68;
    case 'lg': return 190;
    default: return 116;
  }
});

/** 情绪符号只在非 idle 时出现在右上角 */
const showMoodMark = computed(() => props.mood !== 'idle' && props.mood !== 'happy');
</script>

<template>
  <div class="tarot-cat relative flex flex-col items-center select-none">
    <!-- 淡水彩暹罗猫：白底靠 multiply 融进纸面，像直接画在和纸上 -->
    <div class="relative" :style="{ width: px + 'px', height: px + 'px' }">
      <img
        src="/cat/siamese.webp"
        alt=""
        aria-hidden="true"
        class="cat-wash w-full h-full object-contain"
        draggable="false"
      />

      <!-- 情绪符号：极细线，压在画面右上角 -->
      <svg
        v-if="showMoodMark"
        class="absolute right-[8%] top-[10%] w-[24%] h-[24%]"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <g stroke="var(--gold)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
          <template v-if="mood === 'sleepy'">
            <path d="M7 8 h6 l-6 6 h6" stroke-width="1.2" opacity="0.85" />
            <path d="M15 4 h3.5 l-3.5 3.5 h3.5" stroke-width="1" opacity="0.6" />
          </template>
          <template v-else-if="mood === 'thinking'">
            <circle cx="8" cy="12" r="1.05" fill="var(--gold)" stroke="none" opacity="0.85" />
            <circle cx="12" cy="10" r="1.05" fill="var(--gold)" stroke="none" opacity="0.6" />
            <circle cx="16" cy="8" r="1.05" fill="var(--gold)" stroke="none" opacity="0.4" />
          </template>
          <template v-else-if="mood === 'excited'">
            <path d="M12 6 v7 M8.5 9.5 h7" stroke-width="1.1" opacity="0.9" />
            <path d="M17 15 v3 M15.5 16.5 h3" stroke-width="0.9" opacity="0.55" />
          </template>
        </g>
      </svg>
    </div>

    <!-- 对话：绝对定位，不参与垂直对齐，猫才能和旁边的牌堆居中对齐 -->
    <p
      v-if="message"
      class="absolute top-full left-1/2 -translate-x-1/2 mt-4 w-max max-w-[15rem]
             font-serif-cn text-[12.5px] leading-relaxed text-ink-500
             text-center tracking-wide"
    >
      {{ message }}
    </p>
  </div>
</template>

<style scoped>
/* 背景已在离线处理时抠成透明，这里只做轻微调色，让它更贴和纸 */
.cat-wash {
  filter: saturate(0.94) contrast(1.02);
  user-select: none;
}
</style>
