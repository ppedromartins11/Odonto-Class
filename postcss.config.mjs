/**
 * Tailwind CSS v4 usa configuracao CSS-first (diretiva @theme dentro do
 * proprio CSS, sem tailwind.config.js). Este arquivo so registra o plugin
 * do PostCSS.
 */
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
