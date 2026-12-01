// Purrcana · 普尔卡纳 类型定义

export type Arcana = 'major' | 'minor';
export type Suit = 'wands' | 'cups' | 'swords' | 'pentacles';

export interface TarotMeaning {
  keywords: string[];
  love: string;
  career: string;
  finance: string;
  health: string;
  general: string;
}

export interface TarotCard {
  id: number;
  nameZh: string;
  nameEn: string;
  catName: string;           // 小猫角色名
  catEmoji: string;           // 小猫 emoji 占位
  arcana: Arcana;
  suit?: Suit;
  number: number;             // 牌编号
  upright: TarotMeaning;
  reversed: TarotMeaning;
  imagePrompt: string;        // AI 绘图 prompt
}

export interface SpreadPosition {
  index: number;
  meaning: string;            // 位置含义：过去/现在/未来
}

export interface SpreadType {
  id: string;
  name: string;
  cardCount: number;
  positions: SpreadPosition[];
  description: string;
}

export interface DrawnCard {
  cardId: number;
  positionIndex: number;
  positionMeaning: string;
  isReversed: boolean;
}

export interface DivinationRecord {
  id: string;
  timestamp: number;
  question: string;
  spreadId: string;
  spreadName: string;
  drawnCards: DrawnCard[];
}

// ---------- 服务端 API 形状（与 server/routes 的响应保持一致） ----------

/** AI 解读的结构化结果，对应 server/prompts/interpret.ts 的 InterpretSchema */
export interface InterpretPayload {
  overall: {
    headline: string;
    summary: string;
    energy: 'rising' | 'stable' | 'declining';
  };
  per_card: {
    index: number;
    position: string;
    card: string;
    reversed: boolean;
    reading: string;
    link: string;
  }[];
  continuity: {
    has_history: boolean;
    trend: 'continuation' | 'turning' | 'repeating' | 'improving' | 'worsening';
    note: string;
  } | null;
  advice: string[];
  caution: string;
  keywords: string[];
  memory: { line: string; tags: string[] };
}

export interface ApiInterpretation {
  id: string;
  version: number;
  model: string;
  promptVersion: string;
  payload: InterpretPayload;
  tokensIn: number;
  tokensOut: number;
  costCny: number;
  latencyMs: number;
  createdAt: number;
}

/** 服务端的一条占卜记录 */
export interface ApiReading {
  id: string;
  threadId: string | null;
  spreadId: string;
  question: string;
  seed: number;
  cards: DrawnCard[];
  memoryLine: string | null;
  outcome: string | null;
  createdAt: number;
  hasInterpretation?: boolean;
}

export interface ApiUser {
  id: string;
  username: string | null;
  preferredName: string | null;
  birthDate: string | null;
  zodiac: string | null;
  gender: string | null;
  tone: string;
  focusAreas: string[];
  background: string | null;
  timezone: string;
  isAdmin: boolean;
  createdAt: number;
  updatedAt: number;
}

/** 画像洞察：从历次解读的关键词与标签聚合出来的「最近在问什么」 */
export interface InsightTheme {
  key: string;
  label: string;
  count: number;
  share: number;
}

export interface InsightRecent {
  id: string;
  question: string;
  createdAt: number;
  cards: string[];
  memoryLine: string | null;
}

export interface UserInsights {
  totalReadings: number;
  firstAt: number | null;
  lastAt: number | null;
  analyzed: number;
  activeDays: number;
  themes: InsightTheme[];
  keywords: { word: string; count: number }[];
  recent: InsightRecent[];
  pace: { last7: number; prev7: number };
}

export interface InsightPayload {
  insights: UserInsights;
  buckets: { key: string; label: string }[];
  drift: { declaredButQuiet: string[]; quietButLoud: string[] };
}

export interface UsageToday {
  day: string;
  calls: number;
  costCny: number;
  limitCny: number;
  remainingCny: number;
  exceeded: boolean;
}

/** 追问对话的一条消息（对应 server/lib/followups.ts 的 FollowupMessage） */
export interface FollowupMessage {
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}
