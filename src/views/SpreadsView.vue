<script setup lang="ts">
import { useRouter } from 'vue-router';
import { spreadTypes } from '../data/tarotCards';
import { spreadMeta } from '../data/spreadMeta';
import { useTarotStore } from '../stores/tarot';

const router = useRouter();
const store = useTarotStore();

function selectSpread(spreadId: string) {
  store.resetDivination();
  router.push({ name: 'divination', params: { spreadId } });
}
</script>

<template>
  <div class="spreads-view page-shell relative z-10">
    <section class="w-full max-w-[68rem] mx-auto px-5 sm:px-6 py-2">
      <header class="text-center">
        <p class="eyebrow">Choose a Spread</p>
        <h1 class="mt-3.5 font-display italic text-[28px] leading-[1.15] tracking-[-0.005em] text-ink-900
                   sm:text-[34px] md:text-[40px] lg:text-[44px]">
          What would you like to discover?
        </h1>
        <p class="mt-2.5 font-serif-cn text-[12.5px] tracking-[0.24em] text-ink-600">
          选 一 副 牌 阵 · 让 猫 替 你 摊 开
        </p>

        <div class="mt-4 flex items-center justify-center gap-2.5">
          <span class="orn-line right"></span>
          <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 text-gold-600" fill="none" aria-hidden="true">
            <path d="M12 2.5 L13.6 10.4 L21.5 12 L13.6 13.6 L12 21.5 L10.4 13.6 L2.5 12 L10.4 10.4 Z"
                  stroke="currentColor" stroke-width="0.9" stroke-linejoin="round" />
          </svg>
          <span class="orn-line"></span>
        </div>
      </header>

      <div class="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <button
          v-for="spread in spreadTypes"
          :key="spread.id"
          class="group relative text-center rounded-[2px] px-2 pt-2 pb-3.5
                 border border-gold-500/40 bg-paper-50/45
                 transition-all duration-300
                 hover:-translate-y-1 hover:border-gold-500/80 hover:bg-paper-50/80
                 hover:shadow-[0_16px_30px_-20px_rgba(46,54,39,0.5)]"
          @click="selectSpread(spread.id)"
        >
          <div
            class="arch art-frame relative mx-auto w-full h-[150px] sm:h-[178px] lg:h-[206px]
                   border border-gold-500/45
                   transition-colors duration-300 group-hover:border-gold-500/75"
            :style="{ background: spreadMeta[spread.id]?.tint }"
          >
            <img
              :src="spreadMeta[spread.id]?.art"
              :alt="spread.name"
              :class="spreadMeta[spread.id]?.fit === 'cover' ? 'art-cover' : 'art-contain'"
            />
          </div>

          <div class="mt-3 font-serif-cn text-[13px] tracking-[0.08em] text-ink-800 whitespace-nowrap">
            {{ spread.name }}
          </div>
          <div class="mt-1 font-display italic text-[10.5px] leading-tight text-gold-700">
            {{ spreadMeta[spread.id]?.en }}
          </div>

          <div class="mt-2 pt-1.5 mx-2 border-t border-gold-500/25
                      text-[9.5px] tracking-[0.14em] text-ink-400 whitespace-nowrap">
            {{ spread.cardCount }} 张
          </div>
        </button>
      </div>

      <p class="mt-7 text-center font-display italic text-[13px] tracking-[0.06em] text-ink-600">
        Take a deep breath…
        <span class="ml-1.5 font-serif-cn text-[11.5px] tracking-[0.14em] not-italic text-ink-500">想好了就点下去</span>
      </p>
    </section>
  </div>
</template>
