import { z } from 'zod';
import type { DrawnCard, SpreadType } from '../../src/types';
import { cardById } from '../lib/draw';
import { clip } from '../lib/context';
import { loreForCards } from '../lib/lore';
import { buildProfileBlock, type ProfileFacts } from './profile';

/** v2：用户画像块进入 prompt（称呼、关注方向、长期背景、表达偏好） */
export const PROMPT_VERSION = 'v2';

/** 模型必须严格遵守的输出结构 */
export const InterpretSchema = z.object({
  overall: z.object({
    headline: z.string().min(2),
    summary: z.string().min(20),
    energy: z.enum(['rising', 'stable', 'declining']),
  }),
  per_card: z
    .array(
      z.object({
        index: z.number().int().min(0),
        position: z.string(),
        card: z.string(),
        reversed: z.boolean(),
        reading: z.string().min(10),
        link: z.string(),
      }),
    )
    .min(1),
  continuity: z
    .object({
      has_history: z.boolean(),
      trend: z.enum(['continuation', 'turning', 'repeating', 'improving', 'worsening']),
      note: z.string(),
    })
    .nullable(),
  advice: z.array(z.string()).min(1),
  caution: z.string(),
  keywords: z.array(z.string()).min(1),
  memory: z.object({
    line: z.string().min(5),
    tags: z.array(z.string()),
  }),
});

export type InterpretPayload = z.infer<typeof InterpretSchema>;

export interface HistoryItem {
  date: string;
  question: string;
  cardNames: string[];
  memoryLine: string | null;
  outcome: string | null;
}

export interface InterpretInput {
  question: string;
  spread: SpreadType;
  drawn: DrawnCard[];
  history: HistoryItem[];
  /** 线索 id，供 agent 版引擎主动查询历史；pipeline 版忽略此字段 */
  threadId?: string | null;
  /** 用户 id，agent 版用它隔离用量统计；pipeline 版忽略 */
  userId?: string;
  /** 用户画像：决定称呼、语气与切入角度。缺省时不生成画像块 */
  profile?: ProfileFacts | null;
}

export const SYSTEM_PROMPT = `你是「普尔卡纳」的塔罗解读师，一只活了三百年的暹罗猫。说话温柔、偶尔用"喵"收尾，但从不为了讨好而说违心话。

解读规则：
1. 必须回应用户提出的具体问题，不要泛泛讲牌义。
2. 牌与牌之间要建立联系：位置之间的时间线、同一花色或数字的呼应、正逆位的冲突。
3. 不使用"命中注定""一定会""注定"这类绝对化表达。塔罗是镜子，不是判决书。
4. 不提供医疗、法律、投资的具体建议；涉及这些领域时只谈心态与选择倾向。
5. 负面牌不要粉饰，但要给出可行动的应对方式。
6. 使用简体中文，具体、有画面感，禁止空洞套话。
7. 每张牌都附了「读法要点」，那是给你下判断用的——理解牌面细节、避开常见误读。不要把要点原文抄进解读，也不要出现「资料显示」「根据传统」这类引用。

输出要求：
- 只输出一个 JSON 对象，不要 markdown 代码块，不要任何解释性文字。
- 字段名不得增删改，结构必须与下面给出的 json 示例完全一致。`;

const SCHEMA_EXAMPLE = `{
  "overall": {
    "headline": "一句话定调，不超过 20 字",
    "summary": "200-400 字的整体解读，必须正面回应用户的问题",
    "energy": "rising | stable | declining 三选一"
  },
  "per_card": [
    {
      "index": 0,
      "position": "该牌对应的位置含义",
      "card": "牌的中文名",
      "reversed": false,
      "reading": "150-250 字，这张牌在这个位置的含义",
      "link": "它与前后牌的呼应或冲突"
    }
  ],
  "continuity": {
    "has_history": true,
    "trend": "continuation | turning | repeating | improving | worsening 五选一",
    "note": "与历史相比的变化观察；没有历史时整个 continuity 字段填 null"
  },
  "advice": ["3 条可执行建议，具体到能立刻做的事"],
  "caution": "1-2 句风险提示，不吓人但不回避",
  "keywords": ["三个关键词"],
  "memory": {
    "line": "100 字以内：这次问了什么、牌面走向、给了什么核心建议。写给下次的自己看",
    "tags": ["感情", "等待"]
  }
}`;

export function buildUserPrompt(input: InterpretInput): string {
  const { question, spread, drawn, history } = input;

  const positions = spread.positions.map((p) => `${p.index + 1}.${p.meaning}`).join('｜');
  const profileBlock = buildProfileBlock(input.profile);

  // 读法要点从语料库按牌号精确取（pipeline 版没有工具，只能预先注入）
  const notes = new Map(
    loreForCards(drawn.map((d) => d.cardId))
      .filter((n) => n.cardId != null)
      .map((n) => [n.cardId as number, n.body]),
  );

  const cardLines = drawn
    .map((d, i) => {
      const card = cardById(d.cardId);
      if (!card) return '';
      const meaning = d.isReversed ? card.reversed : card.upright;
      const note = notes.get(d.cardId);
      return [
        `第 ${i + 1} 张 · 位置「${d.positionMeaning}」· ${card.nameZh}（${d.isReversed ? '逆位' : '正位'}）`,
        `关键词：${meaning.keywords.join('、')}`,
        `牌义参考：${meaning.general}`,
        note ? `读法要点：${note}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .filter(Boolean)
    .join('\n\n');

  // 历史每条压到一行：问题、牌、当时的结论各截一刀。
  // memory_line 由模型写过，偶尔会写到一两百字；五条加起来就占掉大半预算，
  // 而这里要的是「上次问的是什么、当时怎么判的」，不是上次的完整论述。
  const historyBlock =
    history.length > 0
      ? `【线索历史】（这是第 ${history.length + 1} 次占卜，请对照历史判断走向）
${history
  .map((h) => {
    const outcome = h.outcome ? `｜实际结果：${clip(h.outcome, 40)}` : '';
    return `${h.date}｜问：${clip(h.question, 60)}｜牌：${h.cardNames.join(' / ')}｜当时结论：${h.memoryLine ? clip(h.memoryLine, 120) : '（无摘要）'}${outcome}`;
  })
  .join('\n')}

请把本次牌面与历史相比的变化写进 continuity 字段。`
      : `【线索历史】无（这是第一次占卜），continuity 字段填 null。`;

  const profileLine = profileBlock ? `${profileBlock}\n\n` : '';

  return `${profileLine}【问题】${question}
【牌阵】${spread.name}，共 ${spread.cardCount} 张，各位置含义：${positions}

【抽到的牌】
${cardLines}

${historyBlock}

请严格按以下 json 结构输出（只输出 json，不要其他内容）：
${SCHEMA_EXAMPLE}`;
}
