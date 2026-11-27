<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * 扇形牌堆：整副牌绕一个远心展开，用户自己挑一张。
 *
 * 每张牌只露出约 8px 的边缘，靠肉眼看准点的是哪一张并不现实，
 * 所以点击不绑在牌上，而是整个容器收一次指针事件、算点到哪个角度最近。
 * 手机上也不用去戳那道缝。
 */
interface Props {
  /** 视觉上的牌堆张数 */
  total?: number;
  /** 请求中：不吃点击 */
  busy?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  total: 78,
  busy: false,
});

const emit = defineEmits<{
  (e: 'pick'): void;
}>();

const wrap = ref<HTMLElement | null>(null);
const boxWidth = ref(1200);
const expanded = ref(false);
const hoverIndex = ref<number | null>(null);
const pickedIndex = ref<number | null>(null);
const taken = ref<Set<number>>(new Set());

let ro: ResizeObserver | null = null;

onMounted(() => {
  if (wrap.value) {
    boxWidth.value = wrap.value.clientWidth || window.innerWidth;
    ro = new ResizeObserver((entries) => {
      boxWidth.value = entries[0].contentRect.width || window.innerWidth;
      taken.value = new Set();
      hoverIndex.value = null;
    });
    ro.observe(wrap.value);
  }
  // 先叠成一摞，两帧后再展开：进场才有「把牌捻开」的动作
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      expanded.value = true;
    });
  });
});

onBeforeUnmount(() => {
  ro?.disconnect();
});

const layout = computed(() => {
  const narrow = boxWidth.value < 700;
  const cardW = narrow ? 74 : 100;
  const cardH = narrow ? 112 : 150;
  const radius = narrow ? 146 : 424;
  const spread = narrow ? 86 : 94;
  const count = narrow ? 26 : Math.min(props.total, 78);

  const halfRad = ((spread / 2) * Math.PI) / 180;
  // 牌是转着的：最外侧那张旋转后水平和垂直都会外扩，
  // 容器尺寸要按旋转后的投影算，否则会有一角顶出边界、扇形看着贴边
  const projW = cardW * Math.cos(halfRad) + cardH * Math.sin(halfRad);
  const projH = cardW * Math.sin(halfRad) + cardH * Math.cos(halfRad);

  const width = Math.round(2 * (radius * Math.sin(halfRad) + projW / 2));
  const height = Math.round(radius + cardH / 2 - radius * Math.cos(halfRad) + projH / 2 + 12);
  const cx = width / 2;
  const cy = radius + cardH / 2;

  const step = count > 1 ? spread / (count - 1) : 0;
  const slots = Array.from({ length: count }, (_, i) => {
    const angle = -spread / 2 + step * i;
    const rad = (angle * Math.PI) / 180;
    return {
      i,
      angle,
      x: cx + radius * Math.sin(rad) - cardW / 2,
      y: cy - radius * Math.cos(rad) - cardH / 2,
    };
  });

  return { narrow, cardW, cardH, radius, width, height, slots, cx, cy };
});

/** 把指针位置折算成「偏离中轴多少度」，再取最近的槽位 */
function nearestIndex(clientX: number, clientY: number, rect: DOMRect): number {
  const { slots, cx, cy } = layout.value;
  // 坐标系必须用扇形自身的矩形：外层是 flex 居中的容器，比扇形宽
  const deg = (Math.atan2(clientX - rect.left - cx, cy - (clientY - rect.top)) * 180) / Math.PI;

  let best = slots[0].i;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const s of slots) {
    const d = Math.abs(s.angle - deg);
    if (d < bestDist) {
      bestDist = d;
      best = s.i;
    }
  }
  return best;
}

function freeToPick(idx: number) {
  return !props.busy && pickedIndex.value === null && !taken.value.has(idx);
}

function handleMove(ev: MouseEvent) {
  const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
  const idx = nearestIndex(ev.clientX, ev.clientY, rect);
  hoverIndex.value = freeToPick(idx) ? idx : null;
}

function handleLeave() {
  hoverIndex.value = null;
}

function handleClick(ev: MouseEvent) {
  const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
  const idx = nearestIndex(ev.clientX, ev.clientY, rect);
  if (!freeToPick(idx)) return;

  pickedIndex.value = idx;
  taken.value.add(idx);
  // 先让这张「被抽出来」，再把牌交给父组件画到牌阵上
  window.setTimeout(() => {
    emit('pick');
    pickedIndex.value = null;
    hoverIndex.value = null;
  }, 240);
}

defineExpose({
  reset() {
    taken.value = new Set();
    hoverIndex.value = null;
    pickedIndex.value = null;
  },
});
</script>

<template>
  <div ref="wrap" class="card-fan-wrap">
    <div
      class="card-fan"
      :style="{ width: `${layout.width}px`, height: `${layout.height}px` }"
      @mousemove="handleMove"
      @mouseleave="handleLeave"
      @click="handleClick"
    >
      <div
        v-for="s in layout.slots"
        :key="s.i"
        class="fan-slot"
        :class="{
          'is-hover': hoverIndex === s.i,
          'is-taken': taken.has(s.i),
          'is-picked': pickedIndex === s.i,
        }"
        :style="{
          width: `${layout.cardW}px`,
          height: `${layout.cardH}px`,
          left: `${expanded ? s.x : layout.width / 2 - layout.cardW / 2}px`,
          top: `${expanded ? s.y : layout.radius - layout.cardH / 2}px`,
          zIndex: hoverIndex === s.i ? 200 : taken.has(s.i) ? 0 : 10 + s.i,
          transform: `rotate(${expanded ? s.angle : 0}deg)`,
          transitionDelay: expanded ? `${Math.min(s.i * 5, 260)}ms` : '0ms',
        }"
      >
        <div class="fan-card" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.card-fan-wrap {
  display: flex;
  justify-content: center;
  /* 留出 hover 抬升的高度，否则最上面那张会顶到牌阵区 */
  padding-top: 34px;
  touch-action: manipulation;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}

.card-fan {
  position: relative;
  cursor: pointer;
}

/* 外层只负责位置与角度：展开、抽走时的位移都在这一层 */
.fan-slot {
  position: absolute;
  border-radius: 3px;
  transform-origin: 50% 50%;
  transition:
    left 0.62s cubic-bezier(0.22, 0.85, 0.3, 1),
    top 0.62s cubic-bezier(0.22, 0.85, 0.3, 1),
    transform 0.62s cubic-bezier(0.22, 0.85, 0.3, 1),
    opacity 0.2s ease;
}

/* 内层只负责「被抽出来」的抬升 */
.fan-card {
  width: 100%;
  height: 100%;
  border-radius: 3px;
  background-image: url('/cards/back.jpg');
  background-size: cover;
  background-position: center;
  background-color: #efe8d2;
  border: 1px solid rgba(68, 84, 57, 0.22);
  box-shadow: 0 1px 2px rgba(46, 54, 39, 0.08);
  transition:
    transform 0.22s ease,
    box-shadow 0.22s ease,
    opacity 0.22s ease;
}

.fan-slot.is-hover .fan-card {
  transform: translateY(-24px);
  box-shadow: 0 14px 24px -14px rgba(46, 54, 39, 0.5);
}

.fan-slot.is-picked {
  opacity: 0;
}

.fan-slot.is-picked .fan-card {
  transform: translateY(-46px) scale(1.05);
  opacity: 0;
}

.fan-slot.is-taken {
  opacity: 0;
  pointer-events: none;
}
</style>
