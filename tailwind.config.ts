import type { Config } from "tailwindcss";

/**
 * Espresso & Terracotta · Warm Ivory · Champagne Gold design tokens
 * ------------------------------------------------------------------
 * The neutral + brand scales are driven by CSS custom properties declared in
 * app/globals.css. Every utility that references them (including opacity
 * modifiers, gradients, rings and divide colours) re-themes automatically, so
 * the whole storefront, account area and admin panel share one source of truth.
 *
 * Static "neu" colours exist for places that must stay fixed regardless of
 * theme (accent gradients, image overlays, print surfaces).
 */
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        /* ── Neutral scale ──────────────────────────────────────────────
           ink-950  rich espresso charcoal (footer / dark chips / scrims)
           ink-900  warm ivory canvas        #FAF7F2
           ink-850  crisp white card         #FFFFFF
           ink-800  sunken warm sand         #F1EBE1
           ink-700  warm linen hairline      #E2D8C9
           ink-600  warm taupe border        #B8AB99
           ink      primary espresso text    #1C1917
           ──────────────────────────────────────────────────────────── */
        ink: {
          DEFAULT: v("ink"),
          950: v("ink-950"),
          900: v("ink-900"),
          850: v("ink-850"),
          800: v("ink-800"),
          700: v("ink-700"),
          600: v("ink-600"),
        },
        /* sand-100 is the primary text colour used all over the storefront. */
        sand: {
          DEFAULT: v("sand"),
          50: v("sand-50"),
          100: v("sand-100"),
          200: v("sand-200"),
          300: v("sand-300"),
        },
        /* Brand scale (legacy token name kept for zero churn across 100+ files):
           maps cleanly to Burnt Terracotta Copper & Espresso Charcoal. */
        leaf: {
          DEFAULT: v("leaf"),
          50: v("leaf-50"),
          100: v("leaf-100"),
          200: v("leaf-200"),
          300: v("leaf-300"),
          400: v("leaf-400"),
          500: v("leaf-500"),
          600: v("leaf-600"),
          700: v("leaf-700"),
          800: v("leaf-800"),
          900: v("leaf-900"),
        },
        /* brand alias — `text-mint` / `border-mint/40` follow the terracotta scale */
        mint: {
          DEFAULT: v("leaf-300"),
          50: v("leaf-50"),
          100: v("leaf-100"),
          200: v("leaf-200"),
          300: v("leaf-300"),
          400: v("leaf-400"),
        },
        /* ── Fixed warm luxury palette ────────────────────────────────── */
        neu: {
          bg: "#FAF7F2",
          surface: "#FFFFFF",
          raised: "#FFFFFF",
          sunken: "#F1EBE1",
          line: "#E2D8C9",
          highlight: "#FFFFFF",
          ink: "#1C1917",
          muted: "#57534E",
          faint: "#6B645C",
          accent: "#C2410C",
          "accent-strong": "#9A3412",
          "accent-soft": "#FCEEE6",
        },
        /* Status colours used as text (variable-driven for opacity variants). */
        red: {
          100: v("red-100"),
          200: v("red-200"),
          300: v("red-300"),
          400: v("red-400"),
        },
        amber: {
          100: v("amber-100"),
          200: v("amber-200"),
          300: v("amber-300"),
        },
        sky: {
          300: v("sky-300"),
        },
        emerald: {
          300: v("emerald-300"),
          400: v("emerald-400"),
        },
        /* Primary dark brand scale (legacy token name `forest` kept so every
           utility across the app re-themes cleanly to Rich Espresso Charcoal). */
        forest: {
          50: "#FAF7F2",
          100: "#F1EBE1",
          200: "#D6CFC4",
          300: "#A8A29E",
          500: "#44403C",
          700: "#9A3412",
          900: "#292524",
          950: "#1C1917",
        },
        /* Highlight accent (champagne amber gold on dark espresso surfaces). */
        limeleaf: "#F59E0B",
        sandlt: "#FAF7F2",
        sanddk: "#F1EBE1",
        terra: "#C2410C",
        terradk: "#9A3412",
        terraxd: "#7C2D12",
        inkmut: "#57534E",
        cobalt: {
          50: "#FFF7ED",
          100: "#FFEDD5",
          500: "#EA580C",
          600: "#C2410C",
          700: "#9A3412",
        },
        paper: "#FAF7F2",
        /* fixed near-black used for photo scrims; never follows the theme */
        scrim: "#1C1917",
        slatey: "#57534E",
      },
      fontFamily: {
        sans: [
          "Inter",
          'var(--font-hind, "Hind Siliguri")',
          'var(--font-noto-bn, "Noto Sans Bengali")',
          '"Hind Siliguri"',
          '"Noto Sans Bengali"',
          "system-ui",
          "sans-serif",
        ],
        bn: [
          'var(--font-hind, "Hind Siliguri")',
          'var(--font-noto-bn, "Noto Sans Bengali")',
          '"Hind Siliguri"',
          '"Noto Sans Bengali"',
          "system-ui",
          "sans-serif",
        ],
        display: [
          'var(--font-hind, "Hind Siliguri")',
          'var(--font-noto-bn, "Noto Sans Bengali")',
          '"Hind Siliguri"',
          '"Noto Sans Bengali"',
          "system-ui",
          "sans-serif",
        ],
      },
      spacing: {
        "4.5": "1.125rem",
        "13": "3.25rem",
      },
      opacity: {
        "8": "0.08",
        "12": "0.12",
        "98": "0.98",
      },
      borderRadius: {
        "4xl": "2rem",
        "5xl": "2.75rem",
        "6xl": "3.25rem",
      },
      boxShadow: {
        neu: "10px 10px 24px rgba(28,25,23,.07), -10px -10px 24px rgba(255,255,255,.95)",
        "neu-sm": "6px 6px 14px rgba(28,25,23,.06), -6px -6px 14px rgba(255,255,255,.92)",
        "neu-lg": "18px 18px 42px rgba(28,25,23,.09), -18px -18px 42px rgba(255,255,255,.98)",
        "neu-xs": "3px 3px 8px rgba(28,25,23,.05), -3px -3px 8px rgba(255,255,255,.9)",
        "neu-inset": "inset 5px 5px 10px rgba(28,25,23,.06), inset -5px -5px 10px rgba(255,255,255,.95)",
        "neu-inset-sm": "inset 3px 3px 6px rgba(28,25,23,.05), inset -3px -3px 6px rgba(255,255,255,.95)",
        "neu-inset-xs": "inset 2px 2px 4px rgba(28,25,23,.04), inset -2px -2px 4px rgba(255,255,255,.9)",
        "neu-accent": "8px 8px 22px rgba(194,65,12,.26), -6px -6px 18px rgba(255,255,255,.9)",
        "neu-accent-sm": "5px 5px 14px rgba(194,65,12,.22), -5px -5px 14px rgba(255,255,255,.9)",
        soft: "0 18px 40px -20px rgba(28,25,23,.18)",
        glow: "0 0 0 1px rgba(194,65,12,.16), 12px 12px 28px -10px rgba(194,65,12,.24)",
        card: "10px 10px 24px rgba(28,25,23,.06), -10px -10px 24px rgba(255,255,255,.95), inset 0 1px 0 rgba(255,255,255,.9)",
        prem: "0 2px 4px rgba(28,25,23,.04), 0 14px 34px -14px rgba(28,25,23,.18)",
        premsoft: "0 2px 4px rgba(28,25,23,.04), 0 8px 22px -12px rgba(28,25,23,.14)",
        prembutn: "0 10px 22px -8px rgba(194,65,12,.42)",
        cardhi: "0 2px 4px rgba(28,25,23,.05), 0 28px 50px -22px rgba(28,25,23,.22)",
        navsh: "0 1px 0 rgba(28,25,23,.06)",
        pill: "0 8px 20px -8px rgba(194,65,12,.36)",
        lcard: "0 2px 4px rgba(28,25,23,.04), 0 14px 32px -16px rgba(28,25,23,.16)",
      },
      backgroundImage: {
        "leaf-radial": "radial-gradient(60% 60% at 50% 0%, rgba(194,65,12,.10), rgba(250,247,242,0) 70%)",
        "mint-line": "linear-gradient(90deg, transparent, rgba(194,65,12,.32), transparent)",
        "dot-grain": "radial-gradient(circle, rgba(28,25,23,.04) 1px, transparent 1px)",
        "neu-surface": "linear-gradient(145deg, #FFFFFF 0%, #FAF7F2 100%)",
        "neu-surface-sm": "linear-gradient(145deg, #FFFFFF 0%, #F6F1E9 100%)",
        "neu-accent": "linear-gradient(145deg, #C2410C 0%, #9A3412 100%)",
        "neu-page":
          "radial-gradient(60% 45% at 50% -10%, rgba(255,255,255,.95), rgba(250,247,242,0) 65%), radial-gradient(45% 35% at 100% 0%, rgba(245,158,11,.08), rgba(250,247,242,0) 60%)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(14px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        marquee: { "0%": { transform: "translateX(0)" }, "100%": { transform: "translateX(-50%)" } },
        float: {
          "0%,100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-8px)" },
        },
        shimmer: { "100%": { transform: "translateX(100%)" } },
        pop: {
          "0%": { transform: "scale(.9)", opacity: "0" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
      },
      animation: {
        "fade-up": "fade-up .55s cubic-bezier(.22,1,.36,1) both",
        "fade-in": "fade-in .4s ease both",
        marquee: "marquee 32s linear infinite",
        float: "float 5s ease-in-out infinite",
        shimmer: "shimmer 1.6s infinite",
        pop: "pop .2s ease-out both",
      },
    },
  },
  plugins: [],
};

export default config;
