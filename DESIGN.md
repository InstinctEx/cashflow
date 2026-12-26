# Cashflow Design System (`DESIGN.md`)

Cashflow follows a **calm, glare-free native iOS 26 Liquid Glass** design language built for daily macOS and iPhone glances.

## Core Principles

1. **Calm eye comfort first:** Avoid raw `#FFFFFF` glare blocks in Light mode and `#000000` halation in Dark mode. Every color token is declared in `src/styles/tokens.css` using valid CSS `light-dark(<color>, <color>)` strictly inside color slots. Never put literal hex/rgb colors in `src/styles/app.css`.
2. **True iOS 26 Liquid Glass (zero 2013 top bevels):**
   - Never use `inset 0 1px 0 white` top stripes or harsh top-only borders.
   - Glass cards (`.glass-card`, `border-radius: 26px`) and separated floating header capsules (`.glass-capsule`, `border-radius: 999px`) use deep frosted blur (`blur(32–38px) saturate(200–210%)`), soft internal diagonal luminescence, a whisper-light uniform edge (`--glass-edge`), and airy centered elevation over a calm atmospheric mesh backdrop.
   - Never apply `corner-shape: squircle` to `999px` capsules (it squares off stadium pills).
3. **Zero divider lines inside panels:** Insights, category rows, merchant rows, and recurring tiles sit as borderless frosted tonal tiles (`--fill-insight`) separated purely by spacing (`8px–10px` gap), never horizontal borders.
4. **Typography & numeric precision:**
   - UI prose: native Apple `SF Pro` (`--font-sans` / `--font-display`).
   - Hero currency values: `SF Pro Rounded` (`--font-numeric`) with `font-variant-numeric: tabular-nums` and quiet fractional cents (`.metric-cents` at `0.64em` and `0.56` opacity).
   - No tracked uppercase eyebrows, no emoji icons (use uniform-stroke inline SVGs in `src/components/Icons.tsx`).

## Color & Contrast Contract

- **Semantic hierarchy:** Primary, secondary, and tertiary text tokens clear WCAG 2.2 AA (`≥ 4.5:1`) in both Light and Dark modes.
- **Desaturated editorial finance accents:** Calm emerald (`--accent-income`) and muted terracotta (`--accent-expense`) with `≥ 4.8:1` contrast on tinted pills and `≥ 3:1` non-text contrast on muted chart bars.
- **Privacy Shield (`[data-privacy="true"]`):** Every monetary value carries `.sensitive-amount` so toggling Privacy Shield (`P`) blurs balances uniformly across the dashboard, charts, and detail sheets.

## Motion & Interaction Rules

- **Compositor-only:** Animate only `transform`, `opacity`, `clip-path`, and color/filter transitions. Never `transition: all`, never animate `width`/`height`/`top`/`left`, and never start entrances from `scale(0)` (use `scale(0.96) translateY(8–10px)` + `opacity: 0`).
- **Standard curves (`tokens.css`):**
  - `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` — entrances, press feedback (`120–280ms`), rolling odometer digits (`280ms`).
  - `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` — `clip-path: inset(...)` gliding pill switch (`240ms`).
  - `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)` — `<dialog>` sheet open/settle (`260–280ms`).
- **Stagger discipline:** Non-uniform delays (`0ms`, `50ms`, `90ms`) on Simple View cards; never block interaction during entrance.
- **Gestures:** Mobile `DetailSheet` uses pointer-capture drag-to-dismiss writing `sheet.style.transform` directly, with multi-touch guard, upward friction damping, and velocity flick dismissal (`velocity > 0.11` or `≥ 96px`). `SpendingPaceChart` uses `touch-action: pan-y` so horizontal scrubbing never blocks vertical scroll.

## Accessibility & Mobile-Native Baseline

- `<meta name="color-scheme" content="light dark">` reflected via `:root:has(> head > meta[name="color-scheme"][content="..."])` with pre-paint FOUC script and synced `theme-color` meta tags.
- Native `<dialog closedby="any">` (with Safari pointerdown/pointerup outside-dismiss fallback), `overscroll-behavior: contain`, and focus restoration on close.
- All `:hover` rules gated inside `@media (hover: hover) and (pointer: fine)`; `:active` scale press feedback on all touch/mouse controls.
- Full support for `prefers-reduced-motion: reduce` (replaces slide/odometer transforms with calm `150–160ms` opacity fades), `prefers-reduced-transparency: reduce` (solid `--glass-opaque`), and `prefers-contrast: more` (Apple Increase Contrast).
- iPhone (`<= 640px`): `100dvh`, `viewport-fit=cover`, `env(safe-area-inset-*)`, `16px` inputs (no Safari zoom), and `44×44px` minimum tap targets.
