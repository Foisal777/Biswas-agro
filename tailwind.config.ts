import type { Config } from "tailwindcss";

/**
 * Executive Slate Navy · Cool White · Warm Amber design tokens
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
           ink-950  darkest slate navy (footer / dark chips / scrims)
           ink-900  page background          #F4F6F9
           ink-850  card surface             #FFFFFF
           ink-800  sunken / inset surface   #E8EDF4
           ink-700  soft shadow / border     #D2DAE6
           ink-600  muted border             #94A3B8
           ink      primary text             #1E293B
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
           maps cleanly to Executive Royal Blue / Slate Navy. */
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
        /* brand alias — `text-mint` / `border-mint/40` follow the navy/blue scale */
        mint: {
          DEFAULT: v("leaf-300"),
          50: v("leaf-50"),
          100: v("leaf-100"),
          200: v("leaf-200"),
          300: v("leaf-300"),
          400: v("leaf-400"),
        },
        /* ── Fixed neutral + executive navy palette ────────────────────── */
        neu: {
          bg: "#F4F6F9",
          surface: "#FFFFFF",
          raised: "#FFFFFF",
          sunken: "#E8EDF4",
          line: "#D2DAE6",
          highlight: "#FFFFFF",
          ink: "#1E293B",
          muted: "#475569",
          faint: "#526071",
          accent: "#1D4ED8",
          "accent-strong": "#0F172A",
          "accent-soft": "#E6EEFB",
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
           utility across the app re-themes cleanly to Slate Navy). */
        forest: {
          50: "#F1F5F9",
          100: "#E2E8F0",
          200: "#CBD5E1",
          300: "#94A3B8",
          500: "#334155",
          700: "#1E3A5F",
          900: "#1E293B",
          950: "#0F172A",
        },
        /* Highlight accent (executive amber gold on dark navy surfaces). */
        limeleaf: "#F59E0B",
        sandlt: "#F4F6F9",
        sanddk: "#E2E8F0",
        terra: "#C2410C",
        terradk: "#9A3412",
        terraxd: "#7C2D12",
        inkmut: "#475569",
        cobalt: {
          50: "#EFF6FF",
          100: "#DBEAFE",
          500: "#2563EB",
          600: "#1D4ED8",
          700: "#1E40AF",
        },
        paper: "#F8FAFC",
        /* fixed near-black used for photo scrims; never follows the theme */
        scrim: "#0F172A",
        slatey: "#475569",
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
        neu: "10px 10px 24px rgba(15,23,42,.08), -10px -10px 24px rgba(255,255,255,.95)",
        "neu-sm": "6px 6px 14px rgba(15,23,42,.07), -6px -6px 14px rgba(255,255,255,.92)",
        "neu-lg": "18px 18px 42px rgba(15,23,42,.10), -18px -18px 42px rgba(255,255,255,.98)",
        "neu-xs": "3px 3px 8px rgba(15,23,42,.06), -3px -3px 8px rgba(255,255,255,.9)",
        "neu-inset": "inset 5px 5px 10px rgba(15,23,42,.07), inset -5px -5px 10px rgba(255,255,255,.95)",
        "neu-inset-sm": "inset 3px 3px 6px rgba(15,23,42,.06), inset -3px -3px 6px rgba(255,255,255,.95)",
        "neu-inset-xs": "inset 2px 2px 4px rgba(15,23,42,.05), inset -2px -2px 4px rgba(255,255,255,.9)",
        "neu-accent": "8px 8px 20px rgba(29,78,216,.24), -8px -8px 20px rgba(255,255,255,.9)",
        "neu-accent-sm": "5px 5px 14px rgba(29,78,216,.20), -5px -5px 14px rgba(255,255,255,.9)",
        soft: "0 18px 40px -20px rgba(15,23,42,.18)",
        glow: "0 0 0 1px rgba(29,78,216,.16), 12px 12px 28px -10px rgba(15,23,42,.22)",
        card: "10px 10px 24px rgba(15,23,42,.07), -10px -10px 24px rgba(255,255,255,.95), inset 0 1px 0 rgba(255,255,255,.9)",
        prem: "0 2px 4px rgba(15,23,42,.04), 0 14px 34px -14px rgba(15,23,42,.18)",
        premsoft: "0 2px 4px rgba(15,23,42,.04), 0 8px 22px -12px rgba(15,23,42,.14)",
        prembutn: "0 10px 22px -8px rgba(194,65,12,.38)",
        cardhi: "0 2px 4px rgba(15,23,42,.05), 0 28px 50px -22px rgba(15,23,42,.22)",
        navsh: "0 1px 0 rgba(15,23,42,.06)",
        pill: "0 8px 20px -8px rgba(29,78,216,.34)",
        lcard: "0 2px 4px rgba(15,23,42,.04), 0 14px 32px -16px rgba(15,23,42,.18)",
      },
      backgroundImage: {
        "leaf-radial": "radial-gradient(60% 60% at 50% 0%, rgba(29,78,216,.10), rgba(244,246,249,0) 70%)",
        "mint-line": "linear-gradient(90deg, transparent, rgba(29,78,216,.30), transparent)",
        "dot-grain": "radial-gradient(circle, rgba(15,23,42,.04) 1px, transparent 1px)",
        "neu-surface": "linear-gradient(145deg, #FFFFFF 0%, #F4F6F9 100%)",
        "neu-surface-sm": "linear-gradient(145deg, #FFFFFF 0%, #F1F5F9 100%)",
        "neu-accent": "linear-gradient(145deg, #1E40AF 0%, #0F172A 100%)",
        "neu-page":
          "radial-gradient(60% 45% at 50% -10%, rgba(255,255,255,.95), rgba(244,246,249,0) 65%), radial-gradient(45% 35% at 100% 0%, rgba(210,218,230,.35), rgba(244,246,249,0) 60%)",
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
