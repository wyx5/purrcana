import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { allTarotCards, getCardById, spreadTypes } from '../data/tarotCards';
import type { ApiReading, DrawnCard, SpreadType } from '../types';
import * as api from '../api/client';

/**
 * 抽牌改到了服务端：POST /api/readings 一次抽出整个牌阵并落库。
 * 前端只负责「逐张揭示」——这样刷新、换设备、回看历史时牌都能还原。
 */
export const useTarotStore = defineStore('tarot', () => {
  const currentSpread = ref<SpreadType | null>(null);
  const currentQuestion = ref('');
  /** 已揭示的牌（逐步追加，控制动画节奏） */
  const drawnCards = ref<DrawnCard[]>([]);
  const isShuffling = ref(false);

  /** 服务端这次抽好的全部牌 */
  const serverCards = ref<DrawnCard[]>([]);
  /** 服务端记录 id，解读和历史都靠它 */
  const readingId = ref<string | null>(null);

  const history = ref<ApiReading[]>([]);
  const historyLoading = ref(false);
  const error = ref('');

  const currentSpreadType = computed(() => currentSpread.value);

  function initDeck() {
    return allTarotCards.map((c) => c.id);
  }

  /** 只保留洗牌动画，真正的随机在服务端 */
  function shuffleDeck() {
    isShuffling.value = true;
    setTimeout(() => {
      isShuffling.value = false;
    }, 800);
  }

  async function startDivination(spreadId: string, question: string): Promise<boolean> {
    const spread = spreadTypes.find((s) => s.id === spreadId);
    if (!spread) return false;

    currentSpread.value = spread;
    currentQuestion.value = question;
    drawnCards.value = [];
    serverCards.value = [];
    readingId.value = null;
    error.value = '';
    shuffleDeck();

    try {
      const res = await api.createReading({ spreadId, question });
      readingId.value = res.id;
      serverCards.value = res.cards;
      return true;
    } catch (e) {
      error.value = e instanceof Error ? e.message : '抽牌失败';
      return false;
    }
  }

  /** 揭示下一张（牌已经抽好了，这里只是翻牌） */
  function drawCard(positionIndex: number): DrawnCard | null {
    const card = serverCards.value[positionIndex];
    if (!card) return null;
    if (!drawnCards.value.some((d) => d.positionIndex === positionIndex)) {
      drawnCards.value.push(card);
    }
    return card;
  }

  function isComplete() {
    if (!currentSpread.value) return false;
    return drawnCards.value.length === currentSpread.value.cardCount;
  }

  function getDrawnCardDetails() {
    return drawnCards.value.map((d) => ({
      ...d,
      card: getCardById(d.cardId)!,
    }));
  }

  async function refreshHistory() {
    historyLoading.value = true;
    try {
      const res = await api.listReadings(50);
      history.value = res.items;
    } catch (e) {
      error.value = e instanceof Error ? e.message : '读取历史失败';
    } finally {
      historyLoading.value = false;
    }
  }

  async function deleteHistoryItem(id: string) {
    await api.deleteReading(id);
    history.value = history.value.filter((h) => h.id !== id);
  }

  async function clearHistory() {
    await api.clearReadings();
    history.value = [];
  }

  function resetDivination() {
    currentSpread.value = null;
    currentQuestion.value = '';
    drawnCards.value = [];
    serverCards.value = [];
    readingId.value = null;
    error.value = '';
  }

  /**
   * 从已有占卜记录还原牌面（刷新解读页 / 从历史页进入时用）。
   * 牌是服务端抽好的事实，还原时直接全部视为已揭示。
   */
  function restoreFromReading(input: {
    id: string;
    spreadId: string;
    question: string;
    cards: DrawnCard[];
  }): boolean {
    const spread = spreadTypes.find((s) => s.id === input.spreadId);
    if (!spread) return false;

    currentSpread.value = spread;
    currentQuestion.value = input.question;
    serverCards.value = input.cards;
    drawnCards.value = [...input.cards];
    readingId.value = input.id;
    error.value = '';
    return true;
  }

  return {
    currentSpread,
    currentQuestion,
    drawnCards,
    isShuffling,
    serverCards,
    readingId,
    history,
    historyLoading,
    error,
    currentSpreadType,
    initDeck,
    shuffleDeck,
    startDivination,
    drawCard,
    isComplete,
    getDrawnCardDetails,
    refreshHistory,
    deleteHistoryItem,
    clearHistory,
    resetDivination,
    restoreFromReading,
  };
});
