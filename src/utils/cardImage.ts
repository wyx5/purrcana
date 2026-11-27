/**
 * 牌面素材路径与预加载。
 * 文件名是补零的牌号（00.webp … 77.webp），由 scripts/build-cards.mjs 从 picture/ 生成。
 * 换素材目录或格式时只改这里的两个常量，TarotCard 与预加载会同时生效。
 */
export const CARD_IMAGE_DIR = '/cards';
export const CARD_IMAGE_EXT = 'webp';

export function cardFaceUrl(cardId: number): string {
  return `${CARD_IMAGE_DIR}/${String(cardId).padStart(2, '0')}.${CARD_IMAGE_EXT}`;
}

const preloaded = new Set<string>();

/**
 * 抽牌是一次性拿到整副牌、再逐张揭示的。
 * 不预先拉图的话，翻牌那一刻才开始下载，牌面会先白一下再出现。
 */
export function preloadCardFaces(cardIds: number[]): void {
  for (const id of cardIds) {
    const url = cardFaceUrl(id);
    if (preloaded.has(url)) continue;
    preloaded.add(url);
    const img = new Image();
    img.src = url;
  }
}
