/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        water: { 50: '#f0faf9', 100: '#dff4f1', 200: '#bce9e3', 600: '#158b80', 700: '#116f68', 900: '#123b3b' },
      },
      boxShadow: { card: '0 12px 30px rgba(17, 91, 87, .08)' },
    },
  },
  plugins: [],
}
