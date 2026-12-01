/**
 * 上下文预算与折叠。
 *
 * 追问链路往模型里塞的东西有三类：首轮的牌面事实、之前每一轮的问答、本轮提问。
 * 前两类都不受控——牌阵从 1 张到 10 张，追问可以从两句话聊到五十轮。
 * 不设上限的话迟早撞墙：轻则变贵变慢，重则请求直接被拒。
 *
 * 这里放三个确定性工具，都不调模型：
 *   estimateTokens  估算占用，用来决定什么时候该压
 *   clip            按句末标点截断，不把一句话切一半
 *   digestFollowups 抽取式折叠，把较早的问答压成要点
 *
 * 为什么折叠不用模型做摘要：这件事发生在服务重启后重放对话的那一刻，
 * 首要目标是别再慢一倍、别再花一次钱。而「用户问过什么、当时给了什么结论」
 * 本来就躺在原文里，只需要挑出来，不需要重写。
 */

/** 中日韩字符与全角标点 */
const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff01-\uff60]/;

/**
 * 粗略 token 估算。
 * 中文按 0.75 tok/字、其余按 0.28 tok/字符——都往多了算，
 * 宁可早一点触发压缩，也不要等到接口报上下文超限。
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  for (const ch of text) if (CJK.test(ch)) cjk++;
  const rest = text.length - cjk;
  return Math.ceil(cjk * 0.75 + rest * 0.28);
}

const SENTENCE_END = '。！？；!?;\n';

/**
 * 按句末标点截断。截断点落在前半段时退回硬切——
 * 一句话四十个字没有标点，硬切也比留一句残缺到不知所云的话强。
 */
export function clip(text: string, max: number): string {
  const t = (text ?? '').trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  let cut = -1;
  for (let i = head.length - 1; i >= 0; i--) {
    if (SENTENCE_END.includes(head[i])) {
      cut = i;
      break;
    }
  }
  const body = cut >= max * 0.45 ? head.slice(0, cut + 1) : head;
  return `${body.trimEnd()}…`;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface DigestOptions {
  maxChars?: number;
  questionChars?: number;
  answerChars?: number;
}

/**
 * 把一串问答折叠成要点。
 *
 * 保留的是「问什么」和「结论是什么」——这两样决定后续回答的连贯性；
 * 丢掉的是论证过程，需要时会重新调工具查，比留着一堆形容词有用。
 *
 * 分配策略是**先保证覆盖，再保证长度**：预算够就把每一轮都留一句短要点，
 * 而不是留几轮长要点、把开头整段丢掉。
 * 用户往往在第一轮就交代了关键事实（「其实我已经决定要走了」），
 * 后面的每轮都建立在那句话上——把它扔了，留再多细节也接不上。
 * 只有轮次多到每轮分不到一句完整意思时，才从最早开始丢。
 */
export function digestFollowups(turns: ChatTurn[], options: DigestOptions = {}): string {
  const { maxChars = 700, questionChars = 46, answerChars = 60 } = options;

  const pairs: { q: string; a: string | null }[] = [];
  for (const t of turns) {
    const text = (t.content ?? '').trim();
    if (!text) continue;
    if (t.role === 'user') {
      pairs.push({ q: text, a: null });
    } else if (pairs.length > 0 && pairs[pairs.length - 1].a === null) {
      pairs[pairs.length - 1].a = text;
    } else {
      // 没有对应提问的回答（例如截断后剩下的半轮），单独记一条
      pairs.push({ q: '', a: text });
    }
  }
  if (pairs.length === 0) return '';

  /** 一轮分不到这么多字，摘要就退化成省略号，不如干脆压缩轮次 */
  const MIN_PER_PAIR = 26;
  const fit = Math.max(1, Math.min(pairs.length, Math.floor(maxChars / MIN_PER_PAIR)));
  const kept = pairs.slice(-fit);
  const dropped = pairs.length - kept.length;

  const perPair = Math.max(MIN_PER_PAIR, Math.floor(maxChars / kept.length));
  const qChars = Math.max(10, Math.min(questionChars, Math.floor(perPair * 0.45)));
  const aChars = Math.max(8, Math.min(answerChars, perPair - qChars - 8));

  const lines: string[] = [];
  if (dropped > 0) lines.push(`（更早的 ${dropped} 轮已经省略）`);
  kept.forEach((p, i) => {
    if (p.q) lines.push(`${i + 1}. 问：${clip(p.q, qChars)}`);
    if (p.a) lines.push(`   答：${clip(p.a, aChars)}`);
  });

  return lines.join('\n');
}

/** 冷却期：同一个 thread 多久没动就认为可以丢掉内存里的对话状态 */
export const THREAD_TTL_MS = 2 * 60 * 60 * 1000;
