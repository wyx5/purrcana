/**
 * 用户画像 → prompt 片段。
 *
 * 为什么单独一个文件：解读（pipeline）、解读（agent）、追问三条链路都要用，
 * 各写一遍必然漂移。这里只负责「把已知的稳定信息写成一小段话」，
 * 不负责取数据（调用方自己查 users 表）。
 *
 * 两条硬规则：
 * 1. 没填的字段一个字都不写。模型看到「称呼：null」会当事实用。
 * 2. 背景是参照，不是前提。否则它会把你三个月前说的「最近在换工作」
 *    硬套进今天问的「要不要和家里人和解」。
 */

export interface ProfileFacts {
  preferredName?: string | null;
  zodiac?: string | null;
  tone?: string | null;
  focusAreas?: string[];
  background?: string | null;
}

const FOCUS_LABEL: Record<string, string> = {
  relationship: '感情关系',
  career: '工作与事业的走向',
  finance: '钱和现实的取舍',
  health: '身心状态',
  growth: '自我成长',
};

/** 语气不是标签，是给模型的写法指令 */
const TONE_HINT: Record<string, string> = {
  gentle: '温柔但诚实，可以缓和，不要把结论软化掉',
  direct: '直接，先给判断再给理由，少铺垫',
  mystical: '意象化，多用比喻和画面，但不装神弄鬼',
};

/** 只认这五个，和路由层、数据库里的枚举保持一致 */
const FOCUS_KEYS = new Set(Object.keys(FOCUS_LABEL));

export function buildProfileBlock(profile: ProfileFacts | null | undefined): string {
  if (!profile) return '';

  const name = profile.preferredName?.trim();
  const zodiac = profile.zodiac?.trim();
  const background = profile.background?.trim();
  const focus = (profile.focusAreas ?? [])
    .filter((f) => FOCUS_KEYS.has(f))
    .map((f) => FOCUS_LABEL[f]);

  // tone 有默认值 gentle，不能拿它当「填过画像」的证据，
  // 否则每个空账号都会多出一段没有信息量的话。
  const toneChanged = Boolean(profile.tone && profile.tone !== 'gentle');
  const hasContent = Boolean(name || zodiac || background || focus.length || toneChanged);
  if (!hasContent) return '';

  const lines: string[] = [];
  if (name) lines.push(`称呼：${name}。解读里可以这样叫他/她，不要用「您」一类的空泛敬称。`);
  if (zodiac) lines.push(`星座：${zodiac}。`);
  if (focus.length) lines.push(`平时更在意：${focus.join('、')}。`);
  if (background) lines.push(`长期背景：${background}`);
  if (profile.tone && TONE_HINT[profile.tone]) {
    lines.push(`表达偏好：${TONE_HINT[profile.tone]}。`);
  }

  return `【关于提问的人】
${lines.join('\n')}

以上是他长期稳定的信息，用来决定怎么称呼、从哪个角度切入、什么对他是重要的。
只作参照：不要把背景当成本次问题的前提，也不要主动提起他没有问的事。`;
}
