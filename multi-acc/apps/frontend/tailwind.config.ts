/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: [
    './index.html',
    './src/**/*.{ts,tsx,js,jsx}',
  ],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        surface: {
          DEFAULT: 'var(--surface)',
          subtle: 'var(--surface-subtle)',
          hover: 'var(--surface-hover)',
        },
        border: {
          DEFAULT: 'var(--border)',
        },
        ink: 'var(--ink)',
        muted: 'var(--muted)',
        forest: {
          DEFAULT: 'var(--forest)',
          ink: 'var(--forest-ink)',
          muted: 'var(--forest-muted)',
          border: 'var(--forest-border)',
        },
        emerald: {
          DEFAULT: 'var(--green)',
          text: 'var(--green-text)',
        },
        lime: {
          DEFAULT: 'var(--lime)',
          ink: 'var(--lime-ink)',
          card: 'var(--lime-card)',
          'card-ink': 'var(--lime-card-ink)',
        },
        status: {
          success: 'var(--success)',
          'success-bg': 'var(--success-bg)',
          warn: 'var(--warn)',
          'warn-bg': 'var(--warn-bg)',
          danger: 'var(--danger)',
          'danger-bg': 'var(--danger-bg)',
          info: 'var(--info)',
          'info-bg': 'var(--info-bg)',
        },
      },
      fontFamily: {
        display: ['Space Grotesk', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      borderRadius: {
        card: '26px',
        control: '10px',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [
    require('tailwindcss-animate'),
  ],
};
