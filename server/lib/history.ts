import { db } from '../db/client';
import { cardById } from './draw';
import type { HistoryItem } from '../prompts/interpret';
import type { DrawnCard } from '../../src/types';

export const MAX_HISTORY = 5;

export function fmtDate(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 取同一线索下的历史摘要（不含本次），最多 5 条，按时间正序。
 * 只回传 memory_line 而不是整篇解读——这是控制 token 预算的关键。
 */
export function loadHistory(
  threadId: string | null,
  excludeId: string,
  limit = MAX_HISTORY,
): HistoryItem[] {
  if (!threadId) return [];

  const rows = db
    .prepare(
      `SELECT created_at, question, cards, memory_line, outcome
         FROM readings
        WHERE thread_id = ? AND id != ? AND memory_line IS NOT NULL
        ORDER BY created_at DESC LIMIT ?`,
    )
    .all(threadId, excludeId, limit) as {
    created_at: number;
    question: string;
    cards: string;
    memory_line: string | null;
    outcome: string | null;
  }[];

  return rows.reverse().map((r) => {
    const cards = JSON.parse(r.cards) as DrawnCard[];
    return {
      date: fmtDate(r.created_at),
      question: r.question,
      cardNames: cards.map((c) => {
        const card = cardById(c.cardId);
        return card ? `${card.nameZh}${c.isReversed ? '(逆)' : ''}` : String(c.cardId);
      }),
      memoryLine: r.memory_line,
      outcome: r.outcome,
    };
  });
}
