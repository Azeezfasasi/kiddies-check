/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // Landing page palette, drawn from the KiddiesCheck logo
        kc: {
          ink: '#13224d',
          navy: '#1e3a8a',
          cream: '#fdf8ef',
          sand: '#f6ecd9',
          sky: '#eaf2fd',
          sun: '#f5b83d',
          leaf: '#2f8f55',
          coral: '#e8705a',
        },
      },
      fontFamily: {
        display: ['var(--font-display)', 'Georgia', 'serif'],
      },
      keyframes: {
        'kc-fade-up': {
          '0%': { opacity: '0', transform: 'translateY(12px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'kc-marquee': {
          '0%': { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(-50%)' },
        },
        'kc-draw': {
          '100%': { strokeDashoffset: '0' },
        },
        'kc-grow': {
          '0%': { transform: 'scaleY(0)' },
          '100%': { transform: 'scaleY(1)' },
        },
        'kc-float': {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
      },
      animation: {
        'kc-fade-up': 'kc-fade-up 0.6s ease-out both',
        'kc-marquee': 'kc-marquee 40s linear infinite',
        'kc-float': 'kc-float 5s ease-in-out infinite',
        'kc-draw': 'kc-draw 0.9s 0.35s ease-out forwards',
        'kc-grow': 'kc-grow 0.9s cubic-bezier(0.2, 0.8, 0.2, 1) both',
      },
    },
  },
  plugins: [],
}
