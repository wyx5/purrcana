/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // 羊皮纸：暖米黄。不是白纸，是放了很久的书页，带一点奶油感
        paper: {
          50: '#FDF8E9',
          100: '#F8F1DD',
          200: '#F2E8CE',
          300: '#E9DCBC',
          400: '#DCCBA6',
          500: '#C9B68C',
        },
        // 墨：偏橄榄的深绿褐。压在羊皮纸上像旧墨，不发黑
        ink: {
          900: '#2E3627',
          800: '#3A4430',
          700: '#4C5940',
          600: '#65705A',
          500: '#7E8872',
          400: '#9BA48E',
          300: '#B9BFAD',
          200: '#D3D7C5',
          100: '#E6E8DA',
        },
        // 苔绿：主色。深绿给按钮与框线，浅绿给底纹
        moss: {
          900: '#2B3624',
          800: '#37452E',
          700: '#445439',
          600: '#556645',
          500: '#687853',
          400: '#88976C',
          300: '#A9B78E',
          200: '#C9D2B4',
          100: '#E3E8D4',
          50: '#F0F3E5',
        },
        // 金：旧金。细线、星芒、小字，是这套版的"镶边"
        gold: {
          800: '#846A33',
          700: '#977C3C',
          600: '#AC8E4A',
          500: '#C0A05E',
          400: '#CFB47C',
          300: '#DECBA0',
          200: '#EBDCC0',
          100: '#F4EAD6',
          50: '#FAF4E7',
        },
        // 陶土：逆位与提醒
        rust: {
          700: '#7E3B2C',
          600: '#984B37',
          500: '#AC5E45',
          300: '#D3A48E',
          100: '#F4E7DE',
        },
      },
      fontFamily: {
        display: ['Constantia', 'Cambria', 'Georgia', 'Times New Roman', 'serif'],
        serif: ['Songti SC', 'Source Han Serif SC', 'Noto Serif CJK SC', 'SimSun', 'STSong', 'Georgia', 'serif'],
        body: ['Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', 'system-ui', 'sans-serif'],
      },
      maxWidth: {
        prose: '38rem',
        book: '54rem',
        wide: '68rem',
      },
      letterSpacing: {
        wider2: '0.18em',
        widest2: '0.32em',
      },
      boxShadow: {
        paper: '0 1px 2px rgba(46, 54, 39, 0.05)',
        lift: '0 3px 14px rgba(46, 54, 39, 0.09)',
        panel: '0 1px 2px rgba(46, 54, 39, 0.05), 0 22px 44px -34px rgba(46, 54, 39, 0.55)',
      },
      animation: {
        'float': 'float 5s ease-in-out infinite',
        'breathe': 'breathe 4s ease-in-out infinite',
        'tail': 'tail 2s ease-in-out infinite',
        'fade-up': 'fadeUp 0.6s ease-out both',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
        breathe: {
          '0%, 100%': { opacity: '0.55' },
          '50%': { opacity: '1' },
        },
        tail: {
          '0%, 100%': { transform: 'rotate(-14deg)' },
          '50%': { transform: 'rotate(14deg)' },
        },
        fadeUp: {
          from: { opacity: '0', transform: 'translateY(10px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
}
