import { allTarotCards, spreadTypes } from '../../src/data/tarotCards';
import type { DrawnCard, SpreadType } from '../../src/types';

/**
 * 确定性伪随机数生成器（mulberry32）。
 * 抽牌必须可复现：同一个 seed 永远抽出同一组牌、同样的正逆位，
 * 否则历史记录回看时牌会变。
 */
function mulberry32(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getSpread(spreadId: string): SpreadType | undefined {
  return spreadTypes.find((s) => s.id === spreadId);
}

export function listSpreads(): SpreadType[] {
  return spreadTypes;
}

/**
 * 从 78 张牌中按 seed 抽 spread.cardCount 张。
 * 注意：isReversed 必须复用同一个 rand 实例，
 * 否则同 seed 抽出的牌相同但正逆位会漂移。
 */
export function drawCards(spread: SpreadType, seed: number): DrawnCard[] {
  const rand = mulberry32(seed);
  const deck = allTarotCards.map((c) => c.id);

  // Fisher-Yates
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  return deck.slice(0, spread.cardCount).map((cardId, positionIndex) => ({
    cardId,
    positionIndex,
    positionMeaning: spread.positions[positionIndex]?.meaning ?? `位置 ${positionIndex + 1}`,
    isReversed: rand() < 0.3,
  }));
}

export function cardById(id: number) {
  return allTarotCards.find((c) => c.id === id);
}
