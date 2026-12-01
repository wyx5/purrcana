/**
 * 生日推星座，只用于填写时即时预览。
 *
 * 真正落库的 zodiac 由服务端 `server/lib/user.ts` 的同名函数计算，
 * 这里不做时区校正、也不接受 2 月 30 日这种不存在的日期——
 * 浏览器 date 控件本身就会挡掉，服务端还有一层校验。
 */
const EDGES = [20, 19, 21, 20, 21, 22, 23, 23, 23, 24, 23, 22];

const SIGNS = [
  '摩羯座', '水瓶座', '双鱼座', '白羊座', '金牛座', '双子座',
  '巨蟹座', '狮子座', '处女座', '天秤座', '天蝎座', '射手座', '摩羯座',
];

export function zodiacOf(birthDate: string | null | undefined): string | null {
  if (!birthDate) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return SIGNS[day < EDGES[month - 1] ? month - 1 : month];
}
