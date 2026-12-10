/** Configuración de Tailwind para TrailGrip (CSS compilado, sin CDN). */
module.exports = {
  content: [
    "./app/src/main/assets/www/index.html",
    "./app/src/main/assets/www/js/*.js",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        forest: {
          base: "#07110C",
          card: "#0E1D16",
          soft: "#14291F",
          border: "#21382C",
        },
        lime: {
          DEFAULT: "#C6F24E",
          dark: "#9BCB2E",
        },
        mint: "#5EEAD4",
        sand: "#E9D8B4",
        danger: "#F87171",
      },
      fontFamily: {
        sans: ["Inter", "sans-serif"],
      },
      boxShadow: {
        glow: "0 0 24px rgba(198, 242, 78, 0.18)",
      },
    },
  },
  plugins: [],
};
