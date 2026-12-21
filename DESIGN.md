# DESIGN.md — CandyXen Quest ("Obsidian & Champagne")
**Version:** v3.0 — $5,000 Agency-Grade Pure-Black Cinematic Editorial Edition  
**Domain:** `quest.candyxen.mn` (Mongolian Survey, Offerwall & Rewards Platform)  
**Design Direction:** Viktor Oddy / Awwwards Pitch-Black `#000000` Studio + Luxury Fintech Precision

---

## 1. Visual Philosophy
Pure pitch-black (`#000000`) negative space lets sculpted **obsidian glass + brushed champagne gold (`#E5C17B`) + electric emerald (`#10B981`)** 3D centerpieces breathe like museum artifacts. Zero indigo/purple gradients, zero busy nested SaaS boxes, zero cheap neon glows. Every headline, metric, and button sits with razor editorial authority.

---

## 2. Color System (3-Layer Tokens)

### Dark Mode (DEFAULT — Pure Pitch-Black Cinematic)
| Token | Value | Role |
|---|---|---|
| `--bg` | `#000000` | True pitch-black canvas (100% pure black, zero gray tint) |
| `--surface-1` | `#09090B` | Primary obsidian card/container surface |
| `--surface-2` | `#111113` | Elevated input, dock, secondary control surface |
| `--surface-3` | `#18181B` | Active/hover surface step |
| `--border` | `rgba(255, 255, 255, 0.08)` | Ultra-fine architectural hairline |
| `--border-strong` | `rgba(255, 255, 255, 0.16)` | Interactive/focus hairline |
| `--text` | `#F5F5F7` | Crisp alabaster primary text (18:1+ contrast on `#000000`) |
| `--text-muted` | `#A1A1AA` | Editorial secondary description text (7.8:1 contrast) |
| `--text-subtle` | `#71717A` | Quiet metadata, units, timestamps |
| `--gold` | `#E5C17B` | **Primary Luxury Accent** — prestige CTAs, active indicators, champagne highlights |
| `--gold-hover` | `#F0D294` | Hover tint for champagne buttons |
| `--gold-soft` | `rgba(229, 193, 123, 0.10)` | Whisper tint for featured badges |
| `--emerald` | `#10B981` | **Money / Points / Verification Accent** — IBAN cashouts, `₮` amounts, live AI/API status dots |
| `--emerald-soft` | `rgba(16, 185, 129, 0.10)` | Subtle emerald glow/dot backing |
| `--danger` | `#F43F5E` | Errors / destructive actions only |
| `--coral-mark` | `#D84A32` | Reserved exclusively for official `CandyxenMark` logo mark |

### Light Mode (Optional Editorial Gallery Alternative)
| Token | Value | Role |
|---|---|---|
| `--bg` | `#FAFAFA` | Gallery white canvas |
| `--surface-1` | `#FFFFFF` | Crisp flat card |
| `--surface-2` | `#F2F2F0` | Subtle tracks & inputs |
| `--border` | `rgba(0, 0, 0, 0.09)` | Hairline divider |
| `--border-strong` | `rgba(0, 0, 0, 0.20)` | Strong interactive hairline |
| `--text` | `#0A0A0A` | Pure editorial black text |
| `--gold` | `#8F6B29` | High-contrast burnished gold for Light canvas |
| `--emerald` | `#047857` | High-contrast emerald for Light canvas |

**Strict Anti-Patterns:**
- **NO** `#080b14` slate-blue backgrounds, **NO** `#4f46e5` / `#6366f1` / `#7c2ae8` indigo/purple anywhere.
- **NO** noisy glowing neon borders or rainbow badges.
- **NO** `transition: background-color` on buttons or theme toggles (prevents Chromium theme-switch contrast lag; animate ONLY `transform`, `opacity`, `border-color`).

---

## 3. Typography (Cyrillic-First Editorial Pairing)
- **Display & UI Sans:** `Manrope Variable` (`@fontsource-variable/manrope` — full Mongolian Cyrillic support)
  - Hero `h1`: `clamp(2.5rem, 6vw, 5.25rem)`, weight `800`, line-height `0.98`, letter-spacing `-0.04em`.
  - Section `h2`: `clamp(1.75rem, 3.2vw, 2.75rem)`, weight `700`, letter-spacing `-0.03em`.
  - UI Body: `14px–16px`, weight `400–600`, sentence-case Mongolian (zero uppercase tracked-out Cyrillic).
- **Telemetry & Monetary Mono:** `JetBrains Mono Variable` (`@fontsource-variable/jetbrains-mono`)
  - Every point figure, `₮` amount, quota, IBAN snippet, timer, and percentage MUST use `tabular-nums`.
  - Keep `₮` bound to numbers with `whitespace-nowrap`.

---

## 4. Layout & Composition Architecture

### Desktop (`1440×900`)
- **Full-Viewport Cinematic Hero (`100svh`):** Centered obsidian-gold-emerald 3D Quest Core (`hero-core.png` or auto-detected `hero-loop.mp4`) floating inside pure `#000000`. Oversized display headline + 2 razor CTAs (`Эхлэх →` solid `#E5C17B` with `#000000` ink, `Нэвтрэх` `1px` hairline ghost). Corner editorial micro-telemetry anchors (`10+ идэвхтэй даалгавар`, `~21,800 ₮ олгогдсон`, `10 оноо = 1 ₮`, `● IBAN + Roblox шууд`).
- **Floating Glass Pill Navigation:** Minimal translucent top header (`backdrop-blur-md bg-black/55 border-b border-white/[0.06]`) keeping brand mark, concise nav links, compact points pill, `⌘K` command search, and profile/auth controls well within `1440px` (zero clipping).
- **Generous Whitespace:** Section padding `96px–128px`, clean hairline-divided bento rows instead of boxed cards inside boxes.

### Mobile (`390×844` — CRITICAL Seamless Blend Rule)
- **Top-Bleed 3D Visual:** On mobile, the 3D centerpiece (`hero-core.png` / `hero-loop.mp4`) spans `100vw` edge-to-edge across the top of the screen with **zero frame, zero border, zero box**.
- **Seamless Gradient Melt:** Bottom edge overlays `linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.45) 55%, #000000 100%)` so the 3D artifact dissolves organically into the `#000000` content below with ZERO hard cut line.
- **Thumb-Zone Dock:** Fixed floating bottom dock (`min-h-[52px]`, `env(safe-area-inset-bottom)`) with 5 clean tabs (`Нүүр`, `Даалгавар`, `Шагнал`, `Хэтэвч`, `Профайл`). Every touch target >= `44px`.

---

## 5. Signature 3D & Cinematic Motion System
1. **1.2s Kinetic Typographic Preloader (Once per `sessionStorage`):**
   - Pure `#000000` stage cycling razor-sharp Cyrillic words: **`ДААЛГАВАР`** → **`ОНОО`** → **`БЭЛЭН МӨНГӨ`** (with subtle gold shimmer) → smooth vertical curtain reveal onto the already-loaded 3D Hero.
2. **Video-Ready 3D Centerpiece Slot (`CinematicMediaStage`):**
   - Automatically checks/mounts looping ambient video (`public/media/hero-loop.mp4`, `autoPlay loop muted playsInline`) if placed by the owner; seamlessly renders the custom Nano Banana 3D centerpiece PNG (`hero-core.png`, `vault-core.png`, `radar-core.png`) with slow GPU orbital float (`translateY` + subtle `rotate`), cursor parallax tilt, and volumetric emerald/gold pulse halo when no `.mp4` is present.
3. **Fluid Screen Transitions:** `motion` GPU-only `opacity` + `y` (`12px → 0`, `320ms cubic-bezier(0.22, 1, 0.36, 1)`), respecting `@media (prefers-reduced-motion: reduce)`.
4. **Tactile Controls:** Solid champagne `#E5C17B` primary buttons (`#000000` text) with sliding arrow hover and `:active scale(0.975)` press detent. Zero purple glows.

---

## 6. Functional & Copy Invariants (NON-NEGOTIABLE)
- **`/redeem` Cash First:** **Бэлэн мөнгө (Монгол IBAN, 16–20 тэмдэгт)** MUST appear first at the top of `"Бүгд"` and as the first category chip after `"Бүгд"`, followed by Roblox Plus Send and MLBB/PUBG/Free Fire/Genshin/Valorant. Keep `#confirm_non_returnable` checkbox.
- **Clean Name Masking:** Hidden members render ONLY initial + `***` (`Т***`, `М***`). **ZERO `"Нууц гишүүн"` text anywhere.**
- **PWA Card:** `"Утсандаа Апп хэлбэрээр суулгах"` — **ZERO `"(0 ₮)"` text.**
- **Daily Check-in:** Clean 7-segment dash indicator — **ZERO `1ө 2ө 3ө` text chips.**
- **Survey Option 2 (`/survey/[id]`):** **`SocialPay түрийвч`** (ZERO `"MonPay"`). First-run-only `"Анхаарах зүйл"` notice.
- **Advertiser Studio (`/advertise`):** Per-question image upload + AI image check, index-based multi-correct `✓ Зөв`, mandatory pre-payment AI precheck (`Gemini + NVIDIA NIM`), itemized QPay breakdown (**NO public `"Оролцогчийн шагнал (50%)"` split**).
- **Fixed Exchange Rate:** `10 оноо = 1 ₮` everywhere.
