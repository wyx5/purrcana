<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useTarotStore } from '../stores/tarot';
import { getCardById, spreadTypes } from '../data/tarotCards';
import TarotCat from '../components/TarotCat.vue';

const router = useRouter();
const store = useTarotStore();
const busy = ref('');

function formatTime(ts: number) {
  const d = new Date(ts);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function spreadName(id: string) {
  return spreadTypes.find((s) => s.id === id)?.name ?? id;
}

async function deleteItem(id: string) {
  if (!confirm('确定删除这条记录吗？')) return;
  busy.value = id;
  try {
    await store.deleteHistoryItem(id);
  } catch (e) {
    alert(e instanceof Error ? e.message : '删除失败');
  } finally {
    busy.value = '';
  }
}

async function clearAll() {
  if (!confirm('确定清空所有历史记录吗？此操作不可恢复！')) return;
  busy.value = '__all__';
  try {
    await store.clearHistory();
  } catch (e) {
    alert(e instanceof Error ? e.message : '清空失败');
  } finally {
    busy.value = '';
  }
}

function backHome() {
  router.push('/');
}

function openReading(id: string) {
  router.push({ name: 'interpretation', query: { reading: id } });
}

onMounted(() => {
  store.refreshHistory();
});
</script>

<template>
  <div class="history-view relative z-10 px-4 sm:px-6 pb-16">
    <div class="max-w-book mx-auto">

      <!-- ============ 顶部 ============ -->
      <div class="flex items-center justify-between gap-4 pt-1 pb-5">
        <button @click="backHome" class="btn-text text-[12px]">
          ← 返回
        </button>
        <div class="text-center">
          <div class="font-display italic text-[11.5px] tracking-[0.2em] text-gold-700">
            Past Readings
          </div>
          <div class="mt-1 font-serif-cn text-[15px] tracking-[0.24em] text-ink-800">过往占卜</div>
        </div>
        <button
          v-if="store.history.length > 0"
          @click="clearAll"
          :disabled="busy === '__all__'"
          class="text-[11.5px] text-ink-400 hover:text-rust-600 transition-colors
                 disabled:opacity-40 border-b border-transparent hover:border-rust-500/40 pb-0.5"
        >
          清空
        </button>
        <div v-else class="w-8" />
      </div>

      <!-- ============ 加载 ============ -->
      <div v-if="store.historyLoading" class="text-center py-24">
        <div class="flex items-center justify-center gap-1.5 mb-5">
          <span class="w-1 h-1 rounded-full bg-gold-500 animate-breathe" style="animation-delay: 0s" />
          <span class="w-1 h-1 rounded-full bg-gold-500 animate-breathe" style="animation-delay: 0.22s" />
          <span class="w-1 h-1 rounded-full bg-gold-500 animate-breathe" style="animation-delay: 0.44s" />
        </div>
        <p class="text-[11px] tracking-[0.24em] text-ink-400">读取中</p>
      </div>

      <!-- ============ 出错 ============ -->
      <div v-else-if="store.error" class="text-center py-24">
        <p class="text-[12.5px] text-rust-600 mb-6">{{ store.error }}</p>
        <button @click="store.refreshHistory()" class="btn-line">重试</button>
      </div>

      <!-- ============ 空 ============ -->
      <div v-else-if="store.history.length === 0" class="text-center py-20">
        <TarotCat size="md" mood="sleepy" message="还没有占卜过，去抽一张吧" />
        <div class="mt-12">
          <button @click="backHome" class="btn-line">回到首页</button>
        </div>
      </div>

      <!-- ============ 列表：目录式 ============ -->
      <div v-else>
        <div class="flex items-baseline justify-between pt-10 pb-5">
          <span class="label-cn">共 {{ store.history.length }} 次占卜</span>
          <span class="text-[10px] tracking-[0.2em] text-ink-300">按时间倒序</span>
        </div>

        <div class="border-t border-paper-400/70">
          <article
            v-for="(record, idx) in store.history"
            :key="record.id"
            class="group border-b border-paper-400/70 py-6 px-3 -mx-3
                   hover:bg-paper-50/70 transition-colors duration-200"
            :class="{ 'opacity-40': busy === record.id }"
          >
            <!-- 问题行 -->
            <div class="flex items-baseline justify-between gap-4">
              <div class="flex items-baseline gap-3 min-w-0">
                <span class="font-display text-[11px] tracking-[0.18em] text-gold-600 shrink-0 pt-px">
                  {{ String(idx + 1).padStart(2, '0') }}
                </span>
                <h3 class="font-serif-cn text-[16px] text-ink-800 truncate tracking-wide">
                  「{{ record.question }}」
                </h3>
              </div>
              <div class="shrink-0 flex items-center gap-4">
                <!-- 触屏没有 hover，这两个动作在手机上一直显示 -->
                <button
                  @click="openReading(record.id)"
                  class="text-[11px] text-gold-700 md:opacity-0 md:group-hover:opacity-100
                         hover:text-gold-800 transition-all duration-200"
                >
                  查看解读
                </button>
                <button
                  @click="deleteItem(record.id)"
                  :disabled="busy === record.id"
                  class="text-[11px] text-ink-400 md:opacity-0 md:group-hover:opacity-100
                         hover:text-rust-600 transition-all duration-200"
                >
                  删除
                </button>
              </div>
            </div>

            <!-- 元信息 -->
            <div class="flex flex-wrap items-center gap-2 mt-2.5 pl-[29px]
                        text-[11px] tracking-[0.08em] text-ink-500">
              <span>{{ spreadName(record.spreadId) }}</span>
              <span class="w-[3px] h-[3px] rounded-full bg-ink-300"></span>
              <span class="font-display tracking-[0.1em]">{{ formatTime(record.createdAt) }}</span>
              <template v-if="record.hasInterpretation">
                <span class="w-[3px] h-[3px] rounded-full bg-ink-300"></span>
                <span class="text-gold-700">已解读</span>
              </template>
            </div>

            <!-- 摘要 -->
            <p
              v-if="record.memoryLine"
              class="mt-3 pl-[29px] text-[12.5px] leading-[1.95] text-ink-600 max-w-[46rem]"
            >
              {{ record.memoryLine }}
            </p>

            <!-- 牌名 -->
            <div class="flex flex-wrap items-baseline gap-x-5 gap-y-1 mt-3 pl-[29px]">
              <span
                v-for="(drawn, i2) in record.cards"
                :key="i2"
                class="text-[12.5px] text-ink-700"
              >
                {{ getCardById(drawn.cardId)?.nameZh }}
                <span v-if="drawn.isReversed" class="text-rust-500 text-[10px] ml-0.5">（逆）</span>
              </span>
            </div>
          </article>
        </div>
      </div>

    </div>
  </div>
</template>
