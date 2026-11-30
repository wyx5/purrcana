<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useTarotStore } from '../stores/tarot';
import { spreadTypes, getCardById } from '../data/tarotCards';
import TarotCat from '../components/TarotCat.vue';
import TarotCard from '../components/TarotCard.vue';
import CardFan from '../components/CardFan.vue';
import { preloadCardFaces } from '../utils/cardImage';

const route = useRoute();
const router = useRouter();
const store = useTarotStore();

const step = ref<'question' | 'draw' | 'complete'>('question');
const question = ref('');
const currentPosition = ref(0);
const flippedCards = ref<Set<number>>(new Set());
const starting = ref(false);

const spreadId = computed(() => route.params.spreadId as string);
const spread = computed(() => spreadTypes.find(s => s.id === spreadId.value));

const spreadEn: Record<string, string> = {
  single: 'Daily Draw',
  three: 'Three Card Spread',
  yesno: 'Yes or No',
  celtic: 'Celtic Cross',
};

// 还要挑几张：牌阵总张数减去已经抽出的
const remaining = computed(() => Math.max((spread.value?.cardCount ?? 0) - currentPosition.value, 0));

// 预设问题模板
const questionTemplates = [
  '我近期的感情运势如何？',
  '我的事业会有什么转机？',
  '这个决定是对的吗？',
  '我最近财运怎么样？',
  '我该怎么做才能更开心？',
];

onMounted(() => {
  if (!spread.value) {
    router.replace('/');
    return;
  }
  store.shuffleDeck();
});

async function startDivination() {
  if (!question.value.trim()) {
    question.value = '请给我指引';
  }
  if (starting.value) return;
  starting.value = true;
  try {
    // 抽牌在服务端完成并落库，前端拿回整副牌后逐张揭示
    const ok = await store.startDivination(spreadId.value, question.value.trim());
    if (ok) {
      // 整副牌已经到手，先把牌面图拉下来，翻牌那一刻才不会闪白
      preloadCardFaces(store.serverCards.map((c) => c.cardId));
      step.value = 'draw';
    }
  } finally {
    starting.value = false;
  }
}

function drawNextCard() {
  if (!spread.value) return;
  if (currentPosition.value >= spread.value.cardCount) return;

  // 先固定当前序号：后面会自增，闭包里不能再读 currentPosition
  const pos = currentPosition.value;
  store.drawCard(pos);

  // 延迟翻牌动画
  setTimeout(() => {
    flippedCards.value.add(pos);
  }, 400);

  // 检查是否完成
  if (pos === spread.value.cardCount - 1) {
    setTimeout(() => {
      step.value = 'complete';
    }, 1200);
  } else {
    currentPosition.value++;
  }
}

function flipExistingCard(posIndex: number) {
  flippedCards.value.add(posIndex);
}

function goToInterpretation() {
  // 把 readingId 带进 URL：刷新、回退、分享都能回到同一场解读
  router.push({
    name: 'interpretation',
    query: store.readingId ? { reading: store.readingId } : undefined,
  });
}

function restart() {
  store.resetDivination();
  step.value = 'question';
  question.value = '';
  currentPosition.value = 0;
  flippedCards.value = new Set();
  store.shuffleDeck();
}

function backHome() {
  store.resetDivination();
  // 首页现在只是一张封面，换牌阵直接回「塔罗」页
  router.push('/tarot');
}

watch(() => route.params.spreadId, () => {
  // 响应参数变化
});
</script>

<template>
  <div class="divination-view relative z-10 px-4 sm:px-6 pt-4 sm:pt-8 pb-16">
    <div class="max-w-wide mx-auto">

      <!-- ============ 顶部 ============ -->
      <div class="max-w-[62rem] mx-auto flex items-center justify-between gap-4 pt-1 pb-4">
        <button @click="backHome" class="btn-text text-[12px] whitespace-nowrap">
          ← 返回
        </button>
        <div class="text-center min-w-0" :class="{ 'lg:hidden': step === 'question' }">
          <div class="font-display italic text-[11.5px] tracking-[0.2em] text-gold-700">
            {{ spreadEn[spreadId] ?? '' }}
          </div>
          <div class="mt-1 font-serif-cn text-[15px] tracking-[0.24em] text-ink-800">{{ spread?.name }}</div>
        </div>
        <div class="w-14 shrink-0" />
      </div>

      <!-- ============ Step 1：提问 ============ -->
      <div v-if="step === 'question'" class="divination-ask pt-4 sm:pt-6">
        <!-- 宽屏在左、手机在上：猫与题词。宽屏时牌阵名也挪到这一栏，
             右栏就只剩"写问题 — 挑一个 — 开始"，一屏能装下 -->
        <div class="text-center lg:text-left">
          <div class="hidden lg:block">
            <p class="eyebrow">{{ spreadEn[spreadId] ?? '' }}</p>
            <h1 class="mt-3 font-serif-cn text-[27px] tracking-[0.28em] text-ink-900">
              {{ spread?.name }}
            </h1>
            <div class="mt-5 flex items-center gap-2.5 justify-center lg:justify-start">
              <span class="orn-line right"></span>
              <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 text-gold-600" fill="none" aria-hidden="true">
                <path d="M12 2.5 L13.6 10.4 L21.5 12 L13.6 13.6 L12 21.5 L10.4 13.6 L2.5 12 L10.4 10.4 Z"
                      stroke="currentColor" stroke-width="0.9" stroke-linejoin="round" />
              </svg>
              <span class="orn-line"></span>
            </div>
          </div>

          <div class="lg:mt-7">
            <TarotCat size="md" mood="thinking" class="lg:hidden" />
            <TarotCat size="lg" mood="thinking" class="hidden lg:flex lg:items-start" />
          </div>

          <p class="mt-4 font-display italic text-[13px] tracking-[0.14em] text-gold-700">
            Take a deep breath…
          </p>
          <p class="mt-2 font-serif-cn text-[12.5px] leading-[1.9] tracking-[0.08em] text-ink-500">
            闭上眼睛，深呼吸，把问题在心里说清楚
          </p>
        </div>

        <!-- 右侧：问题面板与开始按钮 -->
        <div>
          <div class="panel relative px-5 py-6 sm:px-8 sm:py-7">
            <label class="label-cn block mb-3 text-ink-500">你的问题</label>
            <textarea
              v-model="question"
              rows="3"
              placeholder="例如：我和他的关系会怎么发展？"
              class="field px-4 py-3.5 text-[14px] leading-[1.95] resize-none font-serif-cn"
            />

            <div class="mt-5 pt-4 border-t border-gold-500/25">
              <div class="text-[10px] tracking-[0.22em] text-ink-400 mb-2.5">或者，从这里挑一个</div>
              <div class="space-y-0.5">
                <button
                  v-for="q in questionTemplates"
                  :key="q"
                  @click="question = q"
                  class="group w-full flex items-center gap-3 py-1.5 text-left
                         text-[12.5px] text-ink-600
                         hover:text-moss-700 transition-colors duration-200"
                >
                  <span class="block w-4 h-px bg-gold-500/60 group-hover:bg-gold-600 transition-colors duration-200 shrink-0" />
                  <span>{{ q }}</span>
                </button>
              </div>
            </div>
          </div>

          <div class="mt-6 text-center lg:text-left">
            <!-- 手机上不铺满整行：右下角有个固定的账号爪印，铺满会被压住 -->
            <button @click="startDivination" :disabled="starting" class="btn-ink px-10 sm:px-12 py-3.5 text-[14px]">
              {{ starting ? '正在洗牌' : '开始占卜' }}
              <span class="text-gold-200 text-[11px]">✦</span>
            </button>
            <p v-if="store.error" class="mt-4 text-center lg:text-left text-[12px] text-rust-600">
              {{ store.error }}
            </p>
          </div>
        </div>
      </div>

      <!-- ============ Step 2：抽牌 ============ -->
      <div v-else-if="step === 'draw'" class="pt-6 sm:pt-10">
        <div class="text-center mb-7 sm:mb-10">
          <div class="label-cn mb-3">
            第 {{ currentPosition + 1 }} 张 · 共 {{ spread?.cardCount }} 张
          </div>
          <div class="font-serif-cn text-[18px] text-ink-800 tracking-[0.12em]">
            {{ spread?.positions[currentPosition]?.meaning }}
          </div>
        </div>

        <!-- 牌阵位置：铺一块苔绿桌布，像把牌摊在台面上 -->
        <div class="panel spread-table mx-auto w-fit max-w-full px-4 py-7 sm:px-8 sm:py-8">
          <div class="flex flex-wrap justify-center gap-4 sm:gap-5">
          <div
            v-for="(pos, idx) in spread?.positions"
            :key="pos.index"
            class="flex flex-col items-center gap-2.5"
          >
            <!-- 已抽到 -->
            <div v-if="store.drawnCards[idx]">
              <TarotCard
                v-if="flippedCards.has(idx)"
                :card="getCardById(store.drawnCards[idx].cardId)!"
                :is-flipped="true"
                :is-reversed="store.drawnCards[idx].isReversed"
              />
              <div
                v-else
                class="tarot-card"
                @click="flipExistingCard(idx)"
              >
                <div class="tarot-card-inner">
                  <div class="tarot-card-face tarot-card-back card-back-image" />
                </div>
              </div>
            </div>

            <!-- 当前待抽 -->
            <div
              v-else-if="idx === currentPosition"
              class="card-slot card-slot-active font-display text-[15px] text-gold-600"
            >
              {{ String(idx + 1).padStart(2, '0') }}
            </div>

            <!-- 未到 -->
            <div
              v-else
              class="card-slot card-slot-idle font-display text-[15px] text-ink-300"
            >
              {{ String(idx + 1).padStart(2, '0') }}
            </div>

            <div
              class="text-[11px] text-ink-500 tracking-[0.1em] text-center leading-tight"
              style="max-width: var(--card-w)"
            >
              {{ pos.meaning }}
            </div>
          </div>
          </div>
        </div>

        <!-- 抽牌入口：扇形展开，自己挑一张 -->
        <div class="mt-2 sm:mt-4">
          <CardFan :busy="store.isShuffling" @pick="drawNextCard" />
          <p class="text-center text-[10.5px] tracking-[0.24em] text-ink-400 mt-1">
            从牌堆里挑一张 · 还剩 {{ remaining }} 张
          </p>
        </div>
      </div>

      <!-- ============ Step 3：完成 ============ -->
      <div v-else class="pt-12 max-w-wide mx-auto text-center">
        <TarotCat size="md" mood="happy" message="牌都在这里了，接着把它们读成一段话" />

        <div class="panel spread-table mx-auto w-fit max-w-full px-4 py-7 sm:px-8 sm:py-8 my-10">
          <div class="flex flex-wrap justify-center gap-4 sm:gap-5">
          <div
            v-for="(drawn, idx) in store.drawnCards"
            :key="idx"
            class="flex flex-col items-center gap-2.5"
          >
            <TarotCard
              :card="getCardById(drawn.cardId)!"
              :is-flipped="true"
              :is-reversed="drawn.isReversed"
            />
            <div
              class="text-[11px] text-ink-500 tracking-[0.1em] text-center leading-tight"
              style="max-width: var(--card-w)"
            >
              {{ spread?.positions[idx]?.meaning }}
            </div>
          </div>
          </div>
        </div>

        <div class="flex flex-wrap gap-3 justify-center">
          <button @click="goToInterpretation" class="btn-ink">
            查看解读
          </button>
          <button @click="restart" class="btn-line">
            重新抽牌
          </button>
        </div>
      </div>

    </div>
  </div>
</template>
