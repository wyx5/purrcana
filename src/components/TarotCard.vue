<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { TarotCard as TarotCardType } from '../types';
import { cardFaceUrl } from '../utils/cardImage';

interface Props {
  card: TarotCardType;
  isFlipped?: boolean;
  isReversed?: boolean;
  showBack?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const props = withDefaults(defineProps<Props>(), {
  isFlipped: false,
  isReversed: false,
  showBack: false,
  size: 'md',
});

/**
 * sm / lg 给固定尺寸（解读页一排小牌、单张大牌）；
 * md 交给 CSS 变量决定 —— 牌桌在窄屏上会把它调小，好让一排骨牌不换行。
 */
const sizeStyle = computed<Record<string, string>>(() => {
  const fixed: Record<string, Record<string, string>> = {
    sm: { '--card-w': '104px', '--card-h': '162px' },
    lg: { '--card-w': '208px', '--card-h': '324px' },
  };
  return fixed[props.size] ?? {};
});

const imageFailed = ref(false);
watch(() => props.card.id, () => { imageFailed.value = false; });

const cardImageUrl = computed(() => cardFaceUrl(props.card.id));

const numeral = computed(() => {
  if (props.card.arcana === 'major') {
    const table = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X',
      'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI'];
    return table[props.card.id] ?? '';
  }
  return String(props.card.number ?? '');
});

/** 花色符号：无素材时用线稿 SVG 代替插图，避免 emoji 带来的廉价感 */
const suit = computed<'major' | 'wands' | 'cups' | 'swords' | 'pentacles'>(() => {
  if (props.card.arcana === 'major') return 'major';
  return props.card.suit ?? 'major';
});

// 牌面上的字号与图形尺寸都按 --card-w 换算，写死在 CSS 里：
// 牌桌在手机上把牌缩到 82px 时，字和线稿必须跟着缩，否则会挤出牌外
</script>

<template>
  <div
    class="tarot-card"
    :class="{ flipped: isFlipped && !showBack, reversed: isReversed }"
    :style="sizeStyle"
  >
    <div class="tarot-card-inner">
      <!-- 牌背：图片自带完整纹样，不再叠 SVG -->
      <div class="tarot-card-face tarot-card-back card-back-image" />

      <!-- 牌面 -->
      <div class="tarot-card-face tarot-card-front" v-if="!showBack || isFlipped">
        <div class="flex-1 relative overflow-hidden">
          <img
            v-if="!imageFailed"
            :src="cardImageUrl"
            :alt="card.nameZh"
            class="w-full h-full object-cover"
            @error="imageFailed = true"
          />

          <!-- 无素材时的排版牌面：细双线框 + 数字 + 花色符号 + 竖排牌名 -->
          <div v-else class="card-typographic">
            <div class="card-typographic-frame" aria-hidden="true" />

            <div class="card-typographic-numeral">
              {{ numeral }}
            </div>

            <div class="card-typographic-glyph" aria-hidden="true">
              <svg
                v-if="suit === 'cups'"
                viewBox="0 0 48 48" fill="none"
              >
                <path d="M14 12h20v9c0 6-4.5 10-10 10s-10-4-10-10v-9z" stroke="currentColor" stroke-width="0.9" />
                <path d="M24 31v7M18 38h12" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" />
                <path d="M34 15c4 0 5 3 4 6-1 2-3 3-4 3" stroke="currentColor" stroke-width="0.7" />
              </svg>
              <svg
                v-else-if="suit === 'swords'"
                viewBox="0 0 48 48" fill="none"
              >
                <path d="M14 34L34 14M34 14l-1.5 6M34 14l-6 1.5" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" />
                <path d="M34 34L14 14M14 14l1.5 6M14 14l6 1.5" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" />
              </svg>
              <svg
                v-else-if="suit === 'wands'"
                viewBox="0 0 48 48" fill="none"
              >
                <path d="M16 38L32 12" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" />
                <path d="M28 16l6-6M32 20l6-6" stroke="currentColor" stroke-width="0.7" stroke-linecap="round" />
                <path d="M14 32l4 4" stroke="currentColor" stroke-width="0.7" stroke-linecap="round" />
              </svg>
              <svg
                v-else-if="suit === 'pentacles'"
                viewBox="0 0 48 48" fill="none"
              >
                <circle cx="24" cy="24" r="14" stroke="currentColor" stroke-width="0.9" />
                <path
                  d="M24 12l3.4 8.6L36 24l-8.6 3.4L24 36l-3.4-8.6L12 24l8.6-3.4z"
                  stroke="currentColor" stroke-width="0.7"
                />
              </svg>
              <svg
                v-else
                viewBox="0 0 48 48" fill="none"
              >
                <path d="M24 8l3.8 12.2L40 24l-12.2 3.8L24 40l-3.8-12.2L8 24l12.2-3.8z"
                  stroke="currentColor" stroke-width="0.9" stroke-linejoin="round" />
                <circle cx="24" cy="24" r="2.2" stroke="currentColor" stroke-width="0.7" />
              </svg>
            </div>

            <div class="card-typographic-name">
              {{ card.nameZh }}
            </div>

            <div class="card-typographic-mark">
              PURRCANA
            </div>
          </div>
        </div>

        <!-- 底部：牌名（韦特译名）+ 正逆位 -->
        <div class="card-foot">
          <span class="card-foot-name">
            {{ card.nameZh }}
          </span>
          <span class="card-foot-state" :class="{ 'is-reversed': isReversed }">
            {{ isReversed ? '逆位' : '正位' }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.card-typographic {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7%;
  background:
    radial-gradient(circle at 50% 38%, rgba(240, 232, 208, 0.55), transparent 70%),
    var(--paper-card);
  color: var(--gold);
}

.card-typographic-frame {
  position: absolute;
  inset: 5px;
  border: 0.5px solid rgba(192, 160, 94, 0.42);
}

.card-typographic-frame::after {
  content: '';
  position: absolute;
  inset: 3px;
  border: 0.5px solid rgba(192, 160, 94, 0.22);
}

.card-typographic-numeral {
  position: absolute;
  top: 9%;
  font-family: Constantia, Cambria, Georgia, serif;
  font-size: calc(var(--card-w, 144px) * 0.058);
  letter-spacing: 0.24em;
  color: var(--gold);
}

.card-typographic-glyph {
  opacity: 0.62;
  line-height: 0;
}

/* 线稿尺寸跟着牌宽走：小牌上不糊成一团，大牌上也不显小 */
.card-typographic-glyph svg {
  width: calc(var(--card-w, 144px) * 0.36);
  height: auto;
}

.card-typographic-name {
  font-family: 'Songti SC', 'Source Han Serif SC', 'Noto Serif CJK SC', SimSun, STSong, Georgia, serif;
  writing-mode: vertical-rl;
  font-size: clamp(10px, calc(var(--card-w, 144px) * 0.115), 26px);
  letter-spacing: 0.3em;
  color: var(--ink);
  line-height: 1;
  /* 竖排文字的可视高度就是元素高度：被 flex 压缩会折成好几列，
     字序看起来就倒了 —— 所以禁止收缩，让牌名始终是一列 */
  flex: 0 0 auto;
  max-height: 66%;
  overflow: hidden;
}

.card-typographic-mark {
  position: absolute;
  bottom: 7.5%;
  font-family: Constantia, Cambria, Georgia, serif;
  font-size: calc(var(--card-w, 144px) * 0.046);
  letter-spacing: 0.3em;
  color: rgba(192, 160, 94, 0.55);
}

.card-foot {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 5px 4px 6px;
  border-top: 0.5px solid rgba(221, 205, 169, 0.9);
  background: var(--paper-card);
  font-size: clamp(7.5px, calc(var(--card-w, 144px) * 0.068), 10.5px);
}

/* 牌名比角色名长一两个字，字距收窄一点，四字牌名才不会被省略号截掉 */
.card-foot-name {
  font-family: 'Songti SC', 'Source Han Serif SC', 'Noto Serif CJK SC', SimSun, STSong, Georgia, serif;
  color: var(--ink-soft);
  letter-spacing: 0.04em;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-foot-state {
  flex: none;
  letter-spacing: 0.16em;
  color: var(--gold);
}

.card-foot-state.is-reversed {
  color: var(--shu);
}

.tarot-card.reversed .card-typographic-name {
  color: var(--shu);
}

.tarot-card.reversed .card-typographic-glyph {
  opacity: 0.45;
  color: var(--shu);
}
</style>
