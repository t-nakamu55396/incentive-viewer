/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./public/**/*.{html,js}'],
  safelist: [
    'bg-blue-50/50',
    'bg-blue-50',
    'bg-blue-100/70',
    'text-slate-200',
    'text-slate-700',
    'text-slate-800',
    'text-slate-900',
    'font-semibold',
    'bg-slate-50/40',
  ],
  theme: {
    extend: {
      colors: {
        // ダッシュベース（ダーク）
        ink: {
          900: '#0b0f1a',
          800: '#111827',
          700: '#1b2333',
          600: '#273349',
        },
        // 表彰メダルカラー
        gold: { DEFAULT: '#f5c518', light: '#ffe27a', dark: '#b8860b' },
        silver: { DEFAULT: '#c0c7d1', light: '#eef1f6', dark: '#8a93a3' },
        bronze: { DEFAULT: '#cd7f32', light: '#e8a96a', dark: '#8c531f' },
      },
      fontFamily: {
        sans: ['"Segoe UI"', '"Yu Gothic UI"', 'Meiryo', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 0 24px -4px rgba(245,197,24,0.45)',
        // ライトモード向けの柔らかな影
        card: '0 10px 30px -14px rgba(15,23,42,0.28)',
      },
      backgroundImage: {
        'grad-gold': 'linear-gradient(135deg,#ffe27a 0%,#f5c518 45%,#b8860b 100%)',
        'grad-silver': 'linear-gradient(135deg,#eef1f6 0%,#c0c7d1 45%,#8a93a3 100%)',
        'grad-bronze': 'linear-gradient(135deg,#e8a96a 0%,#cd7f32 45%,#8c531f 100%)',
        // 期待賞: 爽やかなティール→スカイ→インディゴ
        'grad-expect': 'linear-gradient(135deg,#5eead4 0%,#38bdf8 50%,#6366f1 100%)',
        // トップ賞: 光が流れるゴールド（shimmerアニメ用に幅広グラデ）
        'grad-top': 'linear-gradient(110deg,#b8860b 0%,#f5c518 25%,#fff6c2 50%,#f5c518 75%,#b8860b 100%)',
        // 画面全体の背景（ライトモード）。薄いゴールドの光をのせた明るいグレー。
        'grad-app': 'radial-gradient(1200px 600px at 20% -10%,#ffffff 0%,#eef1f6 55%,#e7ebf2 100%)',
      },
      keyframes: {
        'fade-in-up': {
          '0%': { opacity: '0', transform: 'translateY(16px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        'pulse-glow': {
          '0%,100%': { boxShadow: '0 0 18px -6px rgba(245,197,24,0.45)' },
          '50%': { boxShadow: '0 0 30px 0px rgba(245,197,24,0.7)' },
        },
        float: {
          '0%,100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-4px)' },
        },
      },
      animation: {
        'fade-in-up': 'fade-in-up 0.6s ease-out both',
        shimmer: 'shimmer 2.5s linear infinite',
        'pulse-glow': 'pulse-glow 2.8s ease-in-out infinite',
        float: 'float 2.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
