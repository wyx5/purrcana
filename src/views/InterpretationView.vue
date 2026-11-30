<script setup lang="ts">
import { computed, ref, onMounted, nextTick } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useTarotStore } from '../stores/tarot';
import { useUserStore } from '../stores/user';
import { getCardById } from '../data/tarotCards';
import * as api from '../api/client';
import type { FollowupMessage, InterpretPayload } from '../types';
import TarotCard from '../components/TarotCard.vue';
import TarotCat from '../components/TarotCat.vue';

const router = useRouter();
const route = useRoute();
const store = useTarotStore();
const user = useUserStore();

// 模型 Key 是全站共用的，没有 Key 时提示的语气按身份区分：
// 管理员自己能填，其他人只能等管理员配。
const keyHint = computed(() => (user.isAdmin ? '去填 Key →' : '等管理员配置 →'));

// 选中要查看详情的牌
const selectedIndex = ref<number | null>(0);

const payload = ref<InterpretPayload | null>(null);
const interpreting = ref(false);
const interpError = ref('');
const mocked = ref(false);
const engine = ref('');
const currentReadingId = ref<string | null>(null);

// 解读过程中的工具调用进度（SSE）
const progressLines = ref<string[]>([]);

// 追问对话
const chatMessages = ref<FollowupMessage[]>([]);
const chatInput = ref('');
const chatBusy = ref(false);
const chatError = ref('');
const chatListEl = ref<HTMLElement | null>(null);

const results = computed(() => {
  return store.drawnCards.map(d => ({
    ...d,
    card: getCardById(d.cardId)!,
  }));
});

const selectedResult = computed(() => {
  if (selectedIndex.value === null) return null;
  return results.value[selectedIndex.value];
});

/** 当前选中位置对应的 AI 解读 */
const aiCard = computed(() => {
  if (!payload.value || selectedIndex.value === null) return null;
  return (
    payload.value.per_card.find(c => c.index === selectedIndex.value) ??
    payload.value.per_card[selectedIndex.value] ??
    null
  );
});

const energyLabel: Record<string, string> = {
  rising: '能量上扬',
  stable: '能量平稳',
  declining: '能量回落',
};

/** 刷新后从 ?reading= 还原牌面，避免解读页一刷新就空 */
async function restoreFromQuery(id: string) {
  const detail = await api.getReading(id);
  store.restoreFromReading({
    id: detail.id,
    spreadId: detail.spreadId,
    question: detail.question,
    cards: detail.cards,
  });
}

onMounted(async () => {
  const queryId = typeof route.query.reading === 'string' ? route.query.reading : null;
  const targetId = store.readingId ?? queryId;
  if (!targetId) return;

  if (!store.readingId && queryId) {
    try {
      await restoreFromQuery(queryId);
    } catch (e) {
      interpError.value = e instanceof Error ? e.message : '读取占卜记录失败';
      return;
    }
  }

  currentReadingId.value = targetId;
  interpreting.value = true;
  interpError.value = '';
  try {
    const res = await api.interpretStream(targetId, {
      onProgress: (p) => {
        progressLines.value.push(p.detail);
        if (progressLines.value.length > 4) progressLines.value.shift();
      },
    });
    payload.value = res.interpretation.payload;
    mocked.value = Boolean(res.mocked);
    engine.value = res.engine ?? '';
    await loadChatHistory();
  } catch (e) {
    interpError.value = e instanceof Error ? e.message : '解牌失败';
  } finally {
    interpreting.value = false;
  }
});

async function loadChatHistory() {
  if (!currentReadingId.value || !payload.value) return;
  try {
    const res = await api.fetchFollowups(currentReadingId.value);
    chatMessages.value = res.items;
  } catch {
    chatMessages.value = [];
  }
}

function scrollChat() {
  nextTick(() => {
    chatListEl.value?.scrollTo({ top: chatListEl.value.scrollHeight, behavior: 'smooth' });
  });
}

/** 追问：用户消息立刻上屏，回答流式写入 */
async function sendFollowup() {
  if (!currentReadingId.value || chatBusy.value) return;
  const question = chatInput.value.trim();
  if (!question) return;

  chatInput.value = '';
  chatError.value = '';
  chatBusy.value = true;
  chatMessages.value.push({ role: 'user', content: question, createdAt: Date.now() });
  const placeholder: FollowupMessage = { role: 'assistant', content: '', createdAt: Date.now() };
  chatMessages.value.push(placeholder);
  scrollChat();

  try {
    const res = await api.sendFollowupStream(currentReadingId.value, question, {
      onProgress: (p) => {
        placeholder.content += `🐾 ${p.detail}\n`;
        scrollChat();
      },
      onDelta: (text) => {
        placeholder.content += text;
        scrollChat();
      },
    });
    placeholder.content = res.answer;
  } catch (e) {
    chatError.value = e instanceof Error ? e.message : '追问失败';
    if (!placeholder.content) chatMessages.value.pop();
  } finally {
    chatBusy.value = false;
    scrollChat();
  }
}

function restart() {
  store.resetDivination();
  router.push('/tarot');
}
</script>

<template>
  <div class="interpretation-view relative z-10 px-4 sm:px-6 pb-20">
    <div class="max-w-[46rem] mx-auto">

      <!-- ============ 顶部 ============ -->
      <div class="flex items-center justify-between gap-4 pt-4 sm:pt-8 pb-5">
        <button @click="restart" class="btn-text text-[12px]">← 再抽一次</button>
      </div>

      <!-- ============ 报头 ============ -->
      <header class="text-center pt-4 sm:pt-8 pb-10 sm:pb-12">
        <p class="eyebrow mb-4">Your Reading</p>

        <h1 class="font-serif-cn text-[30px] md:text-[34px] tracking-[0.22em] text-ink-900 leading-none">
          占卜解读
        </h1>

        <div class="flex items-center justify-center gap-3 mt-7">
          <span class="orn-line right"></span>
          <span class="text-[10.5px] tracking-[0.26em] text-ink-500">
            {{ store.currentSpread?.name }}
            <template v-if="payload"> · {{ energyLabel[payload.overall.energy] }}</template>
            <template v-if="mocked"> · 模拟</template>
          </span>
          <span class="orn-line"></span>
        </div>

        <p class="mt-7 font-serif-cn text-[16px] md:text-[17px] leading-[1.9] text-ink-800 tracking-[0.04em]">
          「{{ store.currentQuestion || '未提问题' }}」
        </p>
      </header>

      <!-- ============ 模拟模式提示 ============ -->
      <div
        v-if="mocked && !interpreting"
        class="mb-9 flex items-start gap-3 rounded-[4px] px-4 py-3.5 sm:px-5"
        style="background: rgba(192, 160, 94, 0.07); border: 1px solid rgba(158, 131, 78, 0.32)"
      >
        <span class="mt-[7px] w-[6px] h-[6px] rounded-full bg-gold-500 shrink-0" />
        <div class="min-w-0 flex-1">
          <p class="text-[12px] leading-relaxed text-ink-800">
            这段解读是模拟的占位文本，不是模型写的。
          </p>
          <p class="mt-1 text-[11px] leading-relaxed text-ink-600">
            牌是真的、位置是真的、流程也是真的，只有文字是假的。
          </p>
        </div>
        <router-link
          to="/settings"
          class="btn-text shrink-0 !text-[11.5px] text-moss-700 mt-[3px]"
        >
          {{ keyHint }}
        </router-link>
      </div>

      <!-- ============ 加载中 ============ -->
      <div v-if="interpreting" class="py-14 text-center border-t border-paper-400/70">
        <div class="flex items-center justify-center gap-1.5 mb-6">
          <span class="w-1 h-1 rounded-full bg-gold-500 animate-breathe" style="animation-delay: 0s" />
          <span class="w-1 h-1 rounded-full bg-gold-500 animate-breathe" style="animation-delay: 0.22s" />
          <span class="w-1 h-1 rounded-full bg-gold-500 animate-breathe" style="animation-delay: 0.44s" />
        </div>
        <p class="font-serif-cn text-[15px] tracking-[0.16em] text-ink-700">正在解牌</p>
        <p class="mt-3 text-[11.5px] text-ink-500 leading-relaxed">
          首次需要几秒到十几秒，之后回看会直接读库
        </p>
        <div v-if="progressLines.length" class="mt-7 space-y-2 text-left max-w-[20rem] mx-auto">
          <p
            v-for="(line, i) in progressLines"
            :key="`${i}-${line}`"
            class="text-[11.5px] text-ink-500 flex items-center gap-2.5"
          >
            <span class="w-4 h-px bg-gold-400/70 shrink-0"></span>
            <span class="animate-pulse">{{ line }}</span>
          </p>
        </div>
      </div>

      <!-- ============ 整体解读 ============ -->
      <section v-else-if="payload" class="pt-10 border-t border-paper-400/70">
        <div class="chapter-head">
          <span class="chapter-no">一</span>
          <span class="chapter-title">整体</span>
          <span class="chapter-rule" />
        </div>

        <h2 class="font-serif-cn text-[22px] md:text-[24px] leading-[1.65] text-ink-900 tracking-[0.03em]">
          {{ payload.overall.headline }}
        </h2>

        <p class="mt-6 text-[15px] leading-[2.05] text-ink-700">
          {{ payload.overall.summary }}
        </p>

        <div v-if="payload.keywords?.length" class="flex flex-wrap items-center gap-x-4 gap-y-2 mt-8">
          <span
            v-for="kw in payload.keywords"
            :key="kw"
            class="text-[11px] tracking-[0.22em] text-gold-700"
          >
            {{ kw }}
          </span>
        </div>

        <div v-if="payload.continuity" class="mt-8 pl-5 border-l border-gold-400/60">
          <div class="text-[10px] tracking-[0.26em] text-ink-500 mb-2">与上次的联系</div>
          <p class="text-[14px] leading-[2] text-ink-700">{{ payload.continuity.note }}</p>
        </div>
      </section>

      <!-- ============ 解读失败 ============ -->
      <div v-else-if="interpError" class="pt-8 border-t border-rust-300">
        <div class="text-[10px] tracking-[0.26em] text-rust-600 mb-2.5">解读未完成</div>
        <p class="text-[14px] leading-[2] text-ink-700">{{ interpError }}</p>
        <p class="mt-2 text-[12px] text-ink-500">下方的静态牌义仍然可以查看。</p>
      </div>

      <!-- ============ 牌一览 ============ -->
      <div class="flex flex-wrap justify-center gap-x-4 gap-y-6 sm:gap-7 mt-12 sm:mt-14 mb-12">
        <button
          v-for="(r, idx) in results"
          :key="idx"
          @click="selectedIndex = idx"
          class="group transition-all duration-300 hover:-translate-y-1"
        >
          <div
            class="transition-opacity duration-300"
            :class="selectedIndex === idx ? 'opacity-100' : 'opacity-55 group-hover:opacity-85'"
          >
            <TarotCard
              :card="r.card"
              :is-flipped="true"
              :is-reversed="r.isReversed"
              size="sm"
            />
          </div>
          <div
            class="mt-3 pb-1 text-[10.5px] text-center tracking-[0.12em] max-w-[104px] truncate
                   border-b transition-colors duration-300"
            :class="selectedIndex === idx
              ? 'text-gold-700 border-gold-400'
              : 'text-ink-500 border-transparent'"
          >
            {{ r.positionMeaning }}
          </div>
        </button>
      </div>

      <!-- ============ 单张解读 ============ -->
      <section v-if="selectedResult" class="pt-10 border-t border-paper-400/70">
        <div class="flex flex-col md:flex-row gap-9 md:gap-12">

          <!-- 左：牌面 -->
          <div class="flex flex-col items-center gap-4 md:w-[15rem] shrink-0">
            <div class="p-3 bg-paper-50 border border-gold-500/35 shadow-paper">
              <TarotCard
                :card="selectedResult.card"
                :is-flipped="true"
                :is-reversed="selectedResult.isReversed"
                size="lg"
              />
            </div>
            <div class="text-center">
              <div class="text-[10px] tracking-[0.24em] text-ink-500 mb-1.5">
                第 {{ selectedResult.positionIndex + 1 }} 个位置
              </div>
              <div class="font-serif-cn text-[14px] text-ink-800 tracking-wide">
                {{ selectedResult.positionMeaning }}
              </div>
            </div>
          </div>

          <!-- 右：内容 -->
          <div class="flex-1 min-w-0">
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 pb-5 border-b border-paper-400/60">
              <h2 class="font-serif-cn text-[24px] text-ink-900 tracking-wide">
                {{ selectedResult.card.nameZh }}
              </h2>
              <span class="font-display italic text-[12px] text-ink-500">
                {{ selectedResult.card.nameEn }}
              </span>
              <span
                class="ml-auto text-[10.5px] tracking-[0.24em]"
                :class="selectedResult.isReversed ? 'text-rust-600' : 'text-gold-700'"
              >
                {{ selectedResult.isReversed ? '逆位' : '正位' }}
              </span>
            </div>

            <!-- AI 对这张牌的解读 -->
            <div v-if="aiCard" class="mt-6">
              <div class="text-[10px] tracking-[0.26em] text-ink-500 mb-3">在这个位置上的解读</div>
              <p class="text-[14.5px] leading-[2.05] text-ink-700 whitespace-pre-line">
                {{ aiCard.reading }}
              </p>
              <p
                v-if="aiCard.link"
                class="mt-5 pl-4 border-l border-gold-400/60 text-[13px] leading-[2] text-ink-600"
              >
                {{ aiCard.link }}
              </p>
            </div>

            <!-- 关键词 -->
            <div class="mt-7">
              <div class="text-[10px] tracking-[0.26em] text-ink-500 mb-2.5">关键词</div>
              <div class="flex flex-wrap gap-x-4 gap-y-1.5">
                <span
                  v-for="kw in (selectedResult.isReversed ? selectedResult.card.reversed : selectedResult.card.upright).keywords"
                  :key="kw"
                  class="text-[11.5px] tracking-[0.1em] text-ink-600"
                >
                  {{ kw }}
                </span>
              </div>
            </div>

            <!-- 静态牌义 -->
            <details class="group mt-7 pt-5 border-t border-paper-400/60">
              <summary class="cursor-pointer list-none text-[11.5px] text-ink-500
                              hover:text-gold-700 transition-colors select-none">
                <span class="inline-block transition-transform group-open:rotate-90 mr-1.5">›</span>
                展开静态牌义（分领域）
              </summary>
              <div class="space-y-4 mt-5">
                <div
                  v-for="(value, key) in (selectedResult.isReversed ? selectedResult.card.reversed : selectedResult.card.upright)"
                  :key="key"
                >
                  <div v-if="key !== 'keywords'" class="flex gap-4">
                    <span class="shrink-0 text-[10px] tracking-[0.16em] text-ink-500 w-14 pt-1.5">
                      {{ { love: '爱情', career: '事业', finance: '财运', health: '健康', general: '综合' }[key as string] }}
                    </span>
                    <p class="text-[13.5px] leading-[2] text-ink-700 flex-1">{{ value }}</p>
                  </div>
                </div>
              </div>
            </details>

            <!-- 角色 -->
            <div class="mt-7 pt-5 border-t border-paper-400/60 flex items-center gap-3">
              <span class="text-[18px]">{{ selectedResult.card.catEmoji }}</span>
              <div>
                <div class="text-[9.5px] tracking-[0.24em] text-ink-500 mb-0.5">这张牌的角色</div>
                <div class="font-serif-cn text-[13px] text-ink-700">{{ selectedResult.card.catName }}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ============ 建议与留意 ============ -->
      <div v-if="payload" class="mt-14 grid md:grid-cols-2 gap-x-12 gap-y-10">
        <div class="pt-6 border-t border-ink-300">
          <div class="text-[10px] tracking-[0.28em] text-ink-500 mb-5">可以做的事</div>
          <ul class="space-y-4">
            <li
              v-for="(a, i) in payload.advice"
              :key="i"
              class="flex gap-3.5 text-[13.5px] leading-[2] text-ink-700"
            >
              <span class="font-display text-[11px] text-gold-600 shrink-0 pt-1.5">
                {{ String(i + 1).padStart(2, '0') }}
              </span>
              <span>{{ a }}</span>
            </li>
          </ul>
        </div>

        <div class="pt-6 border-t border-rust-300">
          <div class="text-[10px] tracking-[0.28em] text-rust-600 mb-5">需要留意</div>
          <p class="text-[13.5px] leading-[2] text-ink-700">{{ payload.caution }}</p>
        </div>
      </div>

      <!-- ============ 追问对话 ============ -->
      <section v-if="payload" class="mt-16 pt-8 border-t border-paper-400/70">
        <div class="chapter-head">
          <span class="chapter-no">二</span>
          <span class="chapter-title">向解读师追问</span>
          <span class="chapter-rule" />
        </div>

        <div v-if="chatMessages.length" ref="chatListEl" class="space-y-5 max-h-[26rem] overflow-y-auto pr-1 mb-6">
          <div
            v-for="(m, i) in chatMessages"
            :key="`${m.createdAt}-${i}`"
            class="flex"
            :class="m.role === 'user' ? 'justify-end' : 'justify-start'"
          >
            <div
              class="max-w-[85%] px-4 py-3 text-[13.5px] leading-[2] whitespace-pre-line"
              :class="m.role === 'user'
                ? 'bg-ink-800 text-paper-50'
                : 'bg-paper-100 text-ink-700 border-l border-gold-400/60'"
            >
              {{ m.content }}
            </div>
          </div>
        </div>
        <p v-else class="text-[13px] text-ink-500 leading-[2] mb-6">
          解读看完了？可以就这个牌面继续问：某张牌的含义、两条建议怎么选、和上次占卜的联系……
        </p>

        <p v-if="chatError" class="text-[11.5px] text-rust-600 mb-3">{{ chatError }}</p>

        <div class="flex gap-3">
          <input
            v-model="chatInput"
            type="text"
            class="field flex-1"
            placeholder="就这个牌面问点什么……"
            maxlength="500"
            :disabled="chatBusy"
            @keydown.enter="sendFollowup"
          />
          <button class="btn-ink shrink-0 text-[12px]" :disabled="chatBusy || !chatInput.trim()" @click="sendFollowup">
            {{ chatBusy ? '思考中…' : '追问' }}
          </button>
        </div>
      </section>

      <!-- ============ 收尾 ============ -->
      <div class="mt-20 flex flex-col items-center">
        <TarotCat size="md" mood="happy" />
        <button @click="restart" class="btn-line mt-8">再来一次</button>
      </div>

    </div>
  </div>
</template>
