import { tool } from 'langchain';
import { z } from 'zod';
import { cardById, getSpread, listSpreads } from '../lib/draw';
import { db } from '../db/client';
import { getUsageToday } from '../lib/cost';
import { loreForCards, searchLore } from '../lib/lore';
import { LOCAL_USER_ID } from '../lib/user';
import type { DrawnCard } from '../../src/types';

/** 查询单张牌的完整牌义（正/逆位 × 五个领域） */
export const getCardMeaning = tool(
  async ({ cardId, reversed, domain }) => {
    // 越界不靠 schema 拦：schema 校验失败会抛异常，模型看不到错误原因，无法自我纠正。
    // 这里返回可读的错误字符串，模型读到后会用正确参数重试。
    if (!Number.isInteger(cardId) || cardId < 0 || cardId > 77) {
      return `错误：cardId 必须是 0 到 77 之间的整数，收到的是 ${cardId}`;
    }

    const card = cardById(cardId);
    if (!card) return `错误：不存在编号为 ${cardId} 的牌`;

    const m = reversed ? card.reversed : card.upright;
    const base = {
      card: card.nameZh,
      nameEn: card.nameEn,
      reversed,
      keywords: m.keywords,
      general: m.general,
    };

    if (domain === 'all') {
      return {
        ...base,
        love: m.love,
        career: m.career,
        finance: m.finance,
        health: m.health,
      };
    }
    return { ...base, [domain]: m[domain] };
  },
  {
    name: 'get_card_meaning',
    description:
      '查询一张塔罗牌的完整牌义，包含关键词与爱情/事业/财运/健康/综合五个领域的具体解读。' +
      '当需要判断牌义在某个具体领域（如感情、工作）下的细节时调用。' +
      'cardId 是牌的编号（0-77），reversed 表示是否逆位。',
    schema: z.object({
      cardId: z.number().int().min(0).describe('牌的编号，0-77'),
      reversed: z.boolean().describe('true 为逆位，false 为正位'),
      domain: z
        .enum(['love', 'career', 'finance', 'health', 'general', 'all'])
        .default('all')
        .describe('要查看的领域。问题涉及感情用 love，工作用 career，钱用 finance，健康用 health'),
    }),
  },
);

/** 查询牌阵的位置结构 */
export const getSpreadGuide = tool(
  async ({ spreadId }) => {
    const spread = getSpread(spreadId);
    if (!spread) {
      const all = listSpreads()
        .map((s) => `${s.id}（${s.name}，${s.cardCount} 张）`)
        .join('、');
      return `错误：未知牌阵 ${spreadId}。可用牌阵：${all}`;
    }
    return {
      spread: spread.name,
      cardCount: spread.cardCount,
      description: spread.description,
      positions: spread.positions.map((p) => ({
        index: p.index,
        meaning: p.meaning,
      })),
    };
  },
  {
    name: 'get_spread_guide',
    description:
      '查询一个牌阵的结构：总张数、每个位置编号对应的含义。' +
      '当需要确认某个位置在该牌阵里的语义（例如凯尔特十字第 9 位是什么）时调用。',
    schema: z.object({
      spreadId: z.string().describe('牌阵 id，例如 single / three / yesno / celtic'),
    }),
  },
);

/** 查询同一线索下的历史占卜摘要 */
export const getThreadHistory = tool(
  async ({ threadId, excludeReadingId, limit }) => {
    const rows = db
      .prepare(
        `SELECT id, created_at, question, cards, memory_line, outcome
           FROM readings
          WHERE thread_id = ? AND id != ? AND memory_line IS NOT NULL
          ORDER BY created_at DESC LIMIT ?`,
      )
      .all(threadId, excludeReadingId ?? '', Math.min(limit, 10)) as {
      id: string;
      created_at: number;
      question: string;
      cards: string;
      memory_line: string | null;
      outcome: string | null;
    }[];

    if (rows.length === 0) {
      return '这个线索下没有更早的占卜记录，本次是第一次。';
    }

    return rows.reverse().map((r) => {
      const drawn = JSON.parse(r.cards) as DrawnCard[];
      const names = drawn
        .map((d) => {
          const c = cardById(d.cardId);
          return c ? `${c.nameZh}${d.isReversed ? '(逆)' : ''}` : String(d.cardId);
        })
        .join(' / ');
      return {
        date: new Date(r.created_at).toISOString().slice(0, 10),
        question: r.question,
        cards: names,
        conclusion: r.memory_line,
        actualOutcome: r.outcome,
      };
    });
  },
  {
    name: 'get_thread_history',
    description:
      '查询同一线索（thread）下更早的占卜记录，最多返回 10 条，按时间正序。' +
      '每条包含当时的提问、抽到的牌、当时的结论摘要，以及用户事后回填的实际结果。' +
      '当需要判断「这件事和上次相比有什么变化」时调用。如果没有 threadId，不要调用此工具。',
    schema: z.object({
      threadId: z.string().describe('线索 id，12 位字符串'),
      excludeReadingId: z
        .string()
        .optional()
        .describe('要排除的当前这次占卜 id，避免把本次自己当成历史'),
      limit: z.number().int().min(1).default(5).describe('返回条数，默认 5，超过 10 按 10 处理'),
    }),
  },
);

/** 批量取「读法要点」：画面细节、常见误读、具体落点 */
export const getCardReadingNotes = tool(
  async ({ cardIds }) => {
    const ids = [...new Set(cardIds)].filter((id) => Number.isInteger(id) && id >= 0 && id <= 77);
    if (ids.length === 0) {
      return '错误：cardIds 需要 0 到 77 之间的整数编号，收到的是 ' + JSON.stringify(cardIds);
    }
    const hits = loreForCards(ids);
    if (hits.length === 0) {
      return `错误：语料库里没有 ${ids.join(', ')} 的读法。改用 get_card_meaning 拿基本牌义。`;
    }
    return hits.map((h) => ({ cardId: h.cardId, title: h.title, note: h.body }));
  },
  {
    name: 'get_card_reading_notes',
    description:
      '取若干张牌的「读法要点」：牌面图像里该看什么、最常被误读成什么、在具体问题里怎么落。' +
      '与 get_card_meaning 的分工——那个给结论（关键词与五个领域的断语），这个给过程（为什么这样读、哪里容易读错）。' +
      '写 per_card 之前先取这一层，解读才不会变成牌义复述。一次可传多张。',
    schema: z.object({
      cardIds: z
        .array(z.number().int().min(0).max(77))
        .min(1)
        .max(10)
        .describe('要取读法的牌编号（0-77），可一次传多张'),
    }),
  },
);

/** 按关键词检索方法论与象征体系 */
export const searchLoreChunks = tool(
  async ({ query, kind }) => {
    const hits = searchLore({ query, kind, limit: 3 });
    if (hits.length === 0) {
      return `没有检索到与「${query}」相关的语料。换更具体的关键词再试，例如「逆位 感情」「宫廷牌 指人」「凯尔特十字 读序」。`;
    }
    return hits.map((h) => ({ title: h.title, text: h.body }));
  },
  {
    name: 'search_lore',
    description:
      '检索解读方法与象征体系：逆位怎么读、宫廷牌指人还是指态度、花色比例说明什么、数字代表哪个阶段、' +
      '某个牌阵该按什么顺序读、画面里的颜色动物植物是什么意思。' +
      '不确定某种读法、或者要给解读补一层依据时调用。关键词用两到四个词，不要用整句。',
    schema: z.object({
      query: z
        .string()
        .min(1)
        .describe('检索关键词，两到四个词，例如「逆位 感情」「宫廷牌 指人」「凯尔特十字 读序」'),
      kind: z
        .enum(['method', 'symbol'])
        .optional()
        .describe('限定类型：method 方法论，symbol 象征体系。不确定就不传'),
    }),
  },
);

/** 查询今日预算使用情况（防止 agent 无限深挖） */
export function makeUsageTool(userId: string) {
  return tool(
    async () => {
      const usage = getUsageToday(userId);
      return {
        spentCny: usage.costCny,
        interpretationsToday: usage.calls,
        dailyBudgetCny: usage.limitCny,
        remainingCny: usage.remainingCny,
      };
    },
    {
      name: 'get_usage_status',
      description: '查询今天已经花了多少钱、跑了几次解读，以及每日预算上限。一般不需要调用。',
      schema: z.object({}),
    },
  );
}

/** 旧接口：默认用户的一套工具 */
export const getUsageStatus = makeUsageTool(LOCAL_USER_ID);

/** 按用户构造工具集：用量必须按用户隔离，否则会把别人的花费算进来 */
export function createTarotTools(userId: string = LOCAL_USER_ID) {
  return [
    getCardMeaning,
    getCardReadingNotes,
    getSpreadGuide,
    searchLoreChunks,
    getThreadHistory,
    makeUsageTool(userId),
  ];
}

export const tarotTools = createTarotTools();
