/**
 * 四种牌阵的视觉语言：插图 + 英文副名 + 拱窗底色。
 * 首页和「塔罗」页都要用，放在这里共用。
 */
export type SpreadMeta = {
  en: string;
  cn: string;
  art: string;
  tint: string;
  blend: boolean;
  fit: 'contain' | 'cover';
};

export const spreadMeta: Record<string, SpreadMeta> = {
  single: {
    en: 'Love & Relationships',
    cn: '爱情与关系',
    art: '/art/card-rose.webp',
    tint: 'linear-gradient(180deg, #FDF5EE 0%, #F6E2DB 100%)',
    blend: true,
    fit: 'contain',
  },
  three: {
    en: 'Career & Wealth',
    cn: '事业与财富',
    art: '/art/card-sun.webp',
    tint: 'linear-gradient(180deg, #FDF8E4 0%, #F1E4BE 100%)',
    blend: true,
    fit: 'contain',
  },
  yesno: {
    en: 'Future & Destiny',
    cn: '未来与命运',
    art: '/art/spread-moon.webp',
    tint: 'linear-gradient(180deg, #E6EAE4 0%, #C3CCCF 100%)',
    blend: false,
    fit: 'cover',
  },
  celtic: {
    en: 'Self Discovery',
    cn: '自我探索',
    art: '/art/card-lily.webp',
    tint: 'linear-gradient(180deg, #F8F7E8 0%, #E2EAD6 100%)',
    blend: true,
    fit: 'contain',
  },
};
