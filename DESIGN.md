# DESIGN.md — Watchparty Spatial Glassmorphic Design System

## 1. Visual Philosophy & Core Aesthetic
Watchparty is a **minimal, spatial dark-mode Progressive Web App** blending high-contrast obsidian depth (`#07080B`), translucent frosted glass surfaces, a 3D rotating dusty particle sphere canvas, and a signature two-dancer swing loading animation (`DancingSpinner`).

- **Mobile & Desktop Parity:** One responsive React + Vite codebase serves both browser tabs (`max-w-4xl` desktop layout) and standalone installed PWAs (`max-w-md` mobile layout with `100dvh` and `env(safe-area-inset-*)` clearance).
- **Zero-Upload Privacy:** Visual indicators emphasize local-first IndexedDB persistence and zero-upload SHA-256 video verification.

---

## 2. Color Tokens (Strict Hex & Alpha Palette)

| Token Name | Hex / Value | Usage |
| :--- | :--- | :--- |
| `obsidian-base` | `#07080B` | Primary viewport background, canvas base, sticky headers |
| `deep-slate` | `#0D111A` | Video stage backdrop, secondary recessed containers |
| `muted-indigo` | `#181E38` | Ambient radial core glow, elevated subtle tint |
| `heading-ink` | `#F8FAFC` | Primary headings, active tab labels, primary icons |
| `label-slate` | `#94A3B8` | Secondary metadata, timestamps, inactive tab labels |
| `indigo-glow` | `#6366F1` | Specular top border highlights, subtle particle tint |
| `light-primary` | `#4648D4` | Primary CTA buttons (`Start New Party`), sent chat bubbles (`bg-light-primary/85`) |
| `cyan-glow` | `#38BDF8` | Focus rings, live room code pills, clock offset metrics, read checkmarks |
| `success` | `#34D399` | Online sync dot, SHA-256 verified badge, `2 / 2 CAP` indicator |
| `warning` | `#FBBF24` | Offline outbox pending clock badge, reconnecting peer grace banner |
| `dark-error` | `#FFB4AB` | Destructive actions (`Sign Out`), room/auth error banners |

### Glassmorphic Material Recipes
- **Primary Glass Card:** `rounded-xl border border-white/[0.10] bg-white/[0.04] backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.45)]`
- **Action / Hero Glass Card (`THEATRE`):** `rounded-xl border border-white/[0.12] bg-white/[0.04] backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.45)]` + `1px` top specular hairline (`bg-gradient-to-r from-transparent via-indigo-glow/40 to-transparent`).
- **Elevated Glass Pill / Active Dock Tab:** `bg-white/[0.11] border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]`
- **Floating Bottom Dock Shell:** `bg-obsidian-base/80 backdrop-blur-2xl border border-white/[0.15] shadow-[0_16px_40px_rgba(0,0,0,0.65)] rounded-2xl`
- **Received DM Bubble:** `bg-white/[0.06] backdrop-blur-xl border border-white/[0.12] text-heading-ink`
- **Sent DM Bubble:** `bg-light-primary/85 border border-white/20 text-heading-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]`

---

## 3. Typography & Numeric Precision

| Role | Font Family | Mobile Scale | Desktop Scale | Tracking / Weight |
| :--- | :--- | :--- | :--- | :--- |
| `display` | `Outfit` | `28px / 34px` | `36px / 42px` | `-0.7px` to `-0.9px`, Bold (`700`) |
| `headline-lg` | `Outfit` | `24px / 30px` | `24px / 30px` | `-0.5px` (or `tracking-widest` on `THEATRE`), SemiBold (`600`) |
| `headline-md` | `Outfit` | `20px / 26px` | `20px / 26px` | `-0.4px`, SemiBold (`600`) |
| `title-md` | `Geist` | `16px / 22px` | `16px / 22px` | `-0.15px`, SemiBold (`600`) |
| `body-md` / `sm` | `Geist` | `14px` / `13px` | `14px` / `13px` | `0px`, Regular (`400`) |
| `label-lg` / `sm` | `Geist` | `14px` / `12px` | `14px` / `12px` | `0px` / `0.2px`, Medium (`500`) |
| `mono-code` | `Geist Mono` | `18px / 24px` | `18px / 24px` | `4px` letter-spacing, SemiBold (`600`), `.tabular-nums` |
| `mono-metric` | `Geist Mono` | `12px / 16px` | `12px / 16px` | `0px`, Medium (`500`), `.tabular-nums` |

---

## 4. Motion, Canvas & Signature Loader Standards
- **3D Dusty Particle Sphere (`AmbientParticleSphere.tsx`):**
  - Renders `220` particles below `1000px` viewport width and `380` particles at `>= 1000px`.
  - Tints particles between `rgb(226, 232, 240)` and `rgb(165, 180, 252)` with perspective projection (`fov = 2.6`), `devicePixelRatio` capped at `1.5`, throttled to `30fps` (`33.3ms`), paused when `document.hidden === true`, and frozen to a single frame under `prefers-reduced-motion: reduce`.
- **Universal Loading Indicator (`DancingSpinner.tsx`):**
  - Every asynchronous state (Auth session check, Firestore sync boot, Invite resolution, WebSocket room connection, SHA-256 video hashing, button submits) MUST use the two-dancer swing SVG animation (`size="sm" | "md" | "lg"`).
- **Micro-Interaction Curves:**
  - State transitions: `150ms cubic-bezier(0.2, 0, 0, 1)` with `active:scale-95` tactile press feedback.
  - Dock tab spring: `200ms cubic-bezier(0.34, 1.56, 0.64, 1)`.

---

## 5. Strict Anti-Slop Guardrails (BANNED Patterns)
1. **NO Generic Spinners:** Never import `Loader2` or use `animate-spin` circles anywhere in `client/src/`. Always use `<DancingSpinner />`.
2. **NO Bright Neon / Cyberpunk Clutter:** Never use harsh `#00FF00`, hot pink gradients, or rainbow borders. Keep glow restrained to `indigo-glow` (`#6366F1`) and `cyan-glow` (`#38BDF8`) at low alpha (`<= 0.40`).
3. **NO Heavy Opaque Cards:** Never use solid `#1E293B` or `#18181B` cards that block the 3D particle sphere behind them. Keep card fills translucent (`bg-white/[0.04]`) with `backdrop-blur-2xl`.
4. **NO Browser-Dependent Navigation:** Standalone PWAs hide browser back/forward chrome. Every sub-view (`ChatThreadView`, `TheatreCard` selector, `FullscreenTheatreOverlay`) MUST render an explicit in-app **Back** pill button.
5. **NO Unverified Assumptions:** Never invent unrequested features, third-party analytics, or unapproved Firestore schemas without asking the user first.