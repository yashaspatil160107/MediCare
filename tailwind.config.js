/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        'primary-teal': '#70ACB8',
        'deep-teal': '#639AA4',
        'soft-aqua': '#97BDC5',
        'pale-aqua': '#BAD4D8',
        'medical-cyan': '#0F88BC',
        charcoal: '#2A2C2D',
        'mc-bg': '#F5FAFB',
        'mc-surface': '#FFFFFF',
        'mc-surface-aqua': '#EBF4F6',
        'mc-border': '#CFE1E5',
        'text-muted': '#4E5A5E',
        'status-success': '#146C53',
        'status-warning': '#7A5312',
        'status-danger': '#962934',
        'surface-danger': '#FFF2F3',
      },
      fontFamily: {
        heading: ['Inter', 'sans-serif'],
        display: ['Inter', 'sans-serif'],
        body: ['Inter', 'sans-serif'],
        sans: ['Inter', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
