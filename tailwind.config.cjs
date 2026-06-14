/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './*.html',
    './js/**/*.js'
  ],
  safelist: [
    'hidden',
    'text-green-400',
    'text-red-400',
    'border-accent',
    'border-default',
    'active',
    { pattern: /^(bg|text|border)-(primary|secondary|surface|base|muted)/ },
    { pattern: /^grid-cols-/ },
    { pattern: /^md:grid-cols-/ },
    { pattern: /^lg:grid-cols-/ }
  ],
  theme: {
    extend: {}
  },
  plugins: []
};