/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'rgb(var(--ts-canvas) / <alpha-value>)',
        sidebar: 'rgb(var(--ts-sidebar) / <alpha-value>)',
        card: 'rgb(var(--ts-card) / <alpha-value>)',
        surface: 'rgb(var(--ts-surface) / <alpha-value>)',
        inputBg: 'rgb(var(--ts-input) / <alpha-value>)',
        border: 'rgb(var(--ts-border) / <alpha-value>)',
        borderHover: 'rgb(var(--ts-border-hover) / <alpha-value>)',
        primaryText: 'rgb(var(--ts-primary-text) / <alpha-value>)',
        secondaryText: 'rgb(var(--ts-secondary-text) / <alpha-value>)',
        mutedText: 'rgb(var(--ts-muted-text) / <alpha-value>)',
        accent: 'rgb(var(--ts-accent) / <alpha-value>)',
        accentHover: 'rgb(var(--ts-accent-hover) / <alpha-value>)',
        accentText: 'rgb(var(--ts-accent-text) / <alpha-value>)',
        accentFg: 'rgb(var(--ts-accent-fg) / <alpha-value>)',
        success: 'rgb(var(--ts-success) / <alpha-value>)',
        successFg: 'rgb(var(--ts-success-fg) / <alpha-value>)',
        warning: 'rgb(var(--ts-warning) / <alpha-value>)',
        danger: 'rgb(var(--ts-danger) / <alpha-value>)',
      },
      boxShadow: {
        card: 'var(--ts-card-shadow)',
        modal: 'var(--ts-modal-shadow)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
};
