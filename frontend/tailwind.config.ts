import type { Config } from "tailwindcss";

// Every colour comes from the five-colour palette and its derived shades.
// The names match src/theme/tokens.ts and the CSS variables in index.css.
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "var(--ink)",
        cadet: { DEFAULT: "var(--cadet)", deep: "var(--cadet-deep)", light: "var(--cadet-light)" },
        slate: { DEFAULT: "var(--slate)", light: "var(--slate-light)", mist: "var(--slate-mist)" },
        tan: { DEFAULT: "var(--tan)", light: "var(--tan-light)" },
        parchment: "var(--parchment)",
        coffee: { DEFAULT: "var(--coffee)", dark: "var(--coffee-dark)", light: "var(--coffee-light)" },
        mortuum: "var(--mortuum)",
        brick: "var(--brick)",
        sage: "var(--sage)",
        ochre: "var(--ochre)",
      },
      fontFamily: {
        display: ["'DM Serif Display'", "Georgia", "serif"],
        sans: ["'Manrope Variable'", "system-ui", "sans-serif"],
        mono: ["'JetBrains Mono Variable'", "ui-monospace", "monospace"],
      },
      boxShadow: {
        plate: "4px 4px 0 0 var(--ink)",
        "plate-sm": "2px 2px 0 0 var(--ink)",
        glow: "0 0 18px 2px rgba(213, 184, 147, 0.35)",
        "glow-red": "0 0 18px 2px rgba(163, 56, 63, 0.55)",
      },
      borderRadius: { xl2: "18px" },
    },
  },
  plugins: [],
} satisfies Config;
