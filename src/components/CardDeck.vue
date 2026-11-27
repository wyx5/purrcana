<script setup lang="ts">
import { computed } from 'vue';

interface Props {
  count?: number;
  isShuffling?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  count: 3,
  isShuffling: false,
});

const layers = computed(() => {
  const n = Math.min(props.count, 5);
  return Array.from({ length: n }, (_, i) => i);
});

defineEmits<{
  (e: 'click'): void;
}>();
</script>

<template>
  <div
    class="card-deck relative w-[140px] h-[220px] cursor-pointer group"
    :class="{ 'deck-shuffle': isShuffling }"
    @click="$emit('click')"
  >
    <!-- 堆叠层：只露出边缘，用卡背的米色，像真的叠了一沓牌 -->
    <div
      v-for="layer in layers"
      :key="layer"
      class="absolute w-32 h-52 rounded-[3px]
             bg-[#EFE8D2] border border-[#D9CFB4]
             shadow-[0_1px_2px_rgba(35,44,39,0.06)]
             transition-transform duration-300 group-hover:-translate-y-0.5"
      :style="{
        top: `${layer * 3}px`,
        left: `${layer * 3}px`,
        zIndex: 10 - layer,
        transform: `rotate(${layer * 1.1 - 2.2}deg)`,
      }"
    />

    <!-- 顶牌：复古花卉星象卡背 -->
    <div
      class="absolute w-32 h-52 rounded-[3px] overflow-hidden card-back-image
             transition-all duration-300
             group-hover:-translate-y-1 group-hover:shadow-lift"
      :style="{ top: `${layers.length * 3}px`, left: `${layers.length * 3}px`, zIndex: 20 }"
    />
  </div>
</template>
