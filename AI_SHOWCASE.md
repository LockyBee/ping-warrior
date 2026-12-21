# AI-Powered Workflow Showcase — PING WARRIOR

> **Cloud9 × JetBrains: Sky's The Limit Hackathon 2026**
> Category 3: Event Mini-Game · Bonus Entry: **Best AI-Powered Workflow Story**

---

## 1. The Goal & Constraint
We set out to build **PING WARRIOR** — a 45-second, zero-install 3D esports booth mini-game for live Cloud9 events where network latency itself (`40ms → 220ms → 520ms Packet Loss → 999ms Mars Server`) is the core combat mechanic.

Because live convention booths (LCS / VCT / GDC) have notoriously unreliable Wi-Fi, we enforced strict engineering constraints from day one:
- **100% client-side, `$0` server cost** (pure TypeScript + Three.js + procedural WebAudio, zero external APIs or CDN dependencies).
- **100% original IP & assets** (zero Riot Games / third-party trademarks or art).
- **Deterministic simulation** (identical outcomes across 30Hz / 60Hz / 120Hz / 144Hz frame rates).
- **Broadcast-ready visual polish** (60 FPS on laptop GPUs, instant comprehension in 3 seconds, 1-click `1200×630` 24-bit opaque PNG booth share card).

---

## 2. Our Real Multi-Agent + JetBrains WebStorm Workflow

Instead of "one-shot vibe-coding" in a single chat window, we ran a disciplined **Builder + Independent QA** multi-agent loop inside **JetBrains WebStorm** and **T3 Code**:

```text
┌─────────────────────────────────────────────────────────────────────┐
│  1. Architecture & Shared Type Contract (WebStorm + TypeScript)     │
│     • Strict separation: pure deterministic engine vs Three.js view │
│     • Zero DOM imports inside src/engine.ts                         │
└───────────────────────────────┬─────────────────────────────────────┘
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│  2. Implementation Agent (Engine, 3D World, Audio, Booth HUD)       │
│     • Iterative implementation with Vitest TDD (9 suites, 217 tests)│
│     • Headless Chromium + WebGL automated scenario replay           │
└───────────────────────────────┬─────────────────────────────────────┘
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│  3. Independent Read-Only QA Agent (Zero Code Edits Allowed)        │
│     • Runs pnpm test + pnpm build independently                     │
│     • Captures live screenshots & inspects every pixel visually     │
│     • Measures real GPU FPS & verifies 24-bit opaque PNG headers    │
└───────────────────────────────┬─────────────────────────────────────┘
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│  4. Human-in-the-Loop Playtesting & Direction Pivots                │
│     • Brutally honest visual & feel critiques drove 3 major pivots  │
└─────────────────────────────────────────────────────────────────────┘
```

### How JetBrains WebStorm Anchored the Engineering Loop
- **Strict TypeScript Refactoring**: As we pivoted through 3 major gameplay/visual iterations (from a 3-lane 2D prototype → open-plane 3D arena → dark ruins 1v1 duel with 4 skills + booth showstopper effects), WebStorm's TypeScript type checker and `tsc --noEmit` caught contract mismatches immediately before runtime.
- **Vitest Test Runner Integration**: Running our **9 Vitest suites (217 tests)** directly inside WebStorm let us verify edge cases in milliseconds — including packet reordering under jitter, packet loss invariants, frame-rate determinism, CC0 orchestral lobby music & procedural combat SFX lifecycle, unscripted random-seed Attract Mode isolation, bilingual EN/中文 switching, 36 meme rank quips, and dual-tab TOP SCORE / MOST WINS persistence.
- **Zero-Dependency Production Bundling**: Code-splitting Three.js (`three-core`, `three-renderer`, app bundle) kept the production Vite build fast (~135ms) and clean for static GitHub Pages deployment.

---

## 3. Concrete Pivots Where Human Critique + Visual QA Beat Naive AI Generation

AI models are great at shipping a first draft fast, but naive AI output often looks generic or misses gameplay feel. Here are the **4 real engineering & visual pivots** our workflow caught and fixed:

### Pivot 1: From 3-Lane 2D Prototype → Free-Roam 3D Dark Ruins Arena
- **What failed first**: Our initial v1 prototype used 3 discrete vertical lanes with primitive geometric shapes. Human playtesting immediately called it out: *"Why can I only move in 3 lanes? The art style looks rough."*
- **How we fixed it**: Separated the deterministic physics/combat engine from rendering, rebuilt the arena into a circular dark-ruins 3D battlefield with 4 tactical grass bushes, following 3D camera, dual control schemes (`Mouse Right-Click + QWER` and `WASD + HJKL`), and 2P same-keyboard play.

### Pivot 2: Making High-Ping Latency *Visceral*, Not Just a Number
- **What failed**: Early playtests showed spectators barely noticed a thin packet wire at the top of the screen; a judge playing for 15 seconds might miss the core `PING WARRIOR` high-latency hook.
- **How we fixed it**: Added unmistakable broadcast-level sensory feedback:
  - **520ms Packet Loss**: Full-screen RGB chromatic aberration + scanline glitch + distortion audio + red `X` on the live command wire + `// PACKET LOST //` banner.
  - **800–999ms Danger Zone**: Arena perimeter glows molten crimson with pulsing edge vignette + `// LAG SPIKE //` alert.
  - **999ms Psychic Parry**: 200ms hit-stop slow-motion + dynamic 3D camera zoom punch + golden shockwave ring + `◇ PSYCHIC PARRY! ◇` banner.

### Pivot 3: Removing Visual Clutter (`-1 / -2` Floating Numbers & Ghost Overlap)
- **What failed**: Floating `-1 / -2` damage numbers and overlapping future-ghost silhouettes cluttered combat readability during fast melee/ranged exchanges.
- **How we fixed it**: Removed floating damage numbers and ghost clutter while keeping crisp overhead segmented HP bars, full-body hit flash, audio feedback, and golden parry score callouts (`PARRY +390`).

### Pivot 4: Frame-Rate Determinism, Bilingual Booth Polish & Share Cards
- **Engineering verification**: Our test suite (`tests/engine.spec.ts`, `tests/balance.spec.ts`, `tests/highlights.spec.ts`, `tests/results.spec.ts`, `tests/attract.spec.ts`, `tests/language.spec.ts`, `tests/bindings.spec.ts`, `tests/audio.spec.ts`, `tests/audio-lifecycle.spec.ts`) validates **217 test cases** including multi-step simulation balance, unscripted 64-seed Attract Mode isolation, WebAudio + CC0 lobby music lifecycle, bilingual EN/中文 rendering, 36 meme quip cards, and deterministic replay.
- **Real GPU & Pixel QA**: Our independent QA agent measured real hardware-accelerated rendering (~60 FPS steady on RTX 5060 Laptop GPU, DPR capped at `1.6` for smooth booth laptop performance) and verified all 72 exported `Save card` PNGs in both English and Chinese at exact binary level (`1200×630`, 8-bit, `colorType: 2` 24-bit opaque RGB) with locally bundled offline `Cinzel 700` + `Noto Serif SC 700` WOFF2 typography.

---

## 4. Key Takeaways
1. **Separate Builder & Reviewer roles**: Giving one agent strict read-only QA authority (prohibited from editing code) prevented "rubber-stamp testing" and forced real visual/pixel verification.
2. **Never trust unit tests alone for games**: Our 217 Vitest tests guaranteed deterministic netcode math and audio lifecycle, while real headless WebGL screenshot captures + human playtesting caught every art, camera, logo, typography, right-click misclick, and pacing flaw.
3. **Design for the live booth from line 1**: Auto-playing unscripted AI vs AI Attract Mode (2s idle, fresh random seed every match), Fullscreen booth toggle, local `localStorage` dual-tab `TOP SCORE / MOST WINS` leaderboard, 1-click `EN / 中文` toggle, offline zero-server reliability, and instant `1200×630` meme rank cards (`999ms PSYCHIC GOD`, `ZERO-LAG EXCUSE DENIED`) turn a browser game into a real crowd magnet.
