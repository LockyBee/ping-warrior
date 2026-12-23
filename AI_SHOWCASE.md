# AI-Powered Workflow Showcase — PING WARRIOR

> **Cloud9 × JetBrains: Sky's The Limit Hackathon 2026**
> Category 3: Event Mini-Game · Bonus Entry: **Best AI-Powered Workflow Story**

---

## 1. The Goal & Engineering Constraints
We built **PING WARRIOR** — a 45-second, zero-install 3D esports booth mini-game for live Cloud9 events where simulated network latency (`40ms → 220ms → 520ms Packet Loss → 999ms Lag Spikes`) is the core combat and scoring engine.

Because live convention booths have notoriously unreliable Wi-Fi, we enforced strict engineering constraints:
- **100% client-side, `$0` server cost**: Pure TypeScript + Three.js + local WebAudio. Once loaded in the browser, the game keeps running smoothly with zero backend calls even if venue Wi-Fi drops.
- **Clean IP & explicit open licensing**: 100% original game code, 3D arena, UI, and glitched `PING WARRIOR` emblem, paired with clearly attributed open-licensed third-party assets (`Three.js` MIT, `Cinzel 700` & `Noto Serif SC 700` SIL OFL 1.1, and Juhani Junkala's *Epic Boss Battle* CC0 1.0 — see `public/THIRD_PARTY_LICENSES.txt`).
- **Deterministic 1 ms simulation**: Fixed-step engine (`src/engine.ts`) decoupled from Three.js rendering (`src/world.ts`), producing identical outcomes across 30Hz / 60Hz / 120Hz / 144Hz displays.
- **Booth-ready UX**: Unscripted fight-to-KO AI vs AI Attract Mode (2s idle), pre-duel keybinding confirmation, 1-click **Next Player** booth handover, dual-tab local `TOP SCORE / MOST WINS` leaderboard, `EN / 中文` switcher, and `1200×630` 24-bit opaque RGB meme share cards.

---

## 2. Our Real Multi-Agent + JetBrains WebStorm Verification Loop

Instead of "one-shot vibe-coding" in a single chat window, we enforced **strict role separation** across three agents plus human playtesting, anchored by **JetBrains WebStorm** and **GitHub Actions CI**:

```text
┌─────────────────────────────────────────────────────────────────────┐
│  1. Human Product Director (Playtesting & Brutal Critique)          │
│     • Drove major pivots: 2D lanes → 3D dark ruins arena, bespoke   │
│       glitched logo, chamfered gold UI, offline serif fonts,        │
│       global right-click protection, and CC0 orchestral lobby BGM   │
└───────────────────────────────┬─────────────────────────────────────┘
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│  2. Builder Agent (Exclusive Code Ownership in src/ & tests/)       │
│     • Pure 1ms deterministic engine + Three.js 3D + WebAudio        │
│     • Vitest TDD (9 suites, 217+ tests) + Playwright E2E            │
└───────────────────────────────┬─────────────────────────────────────┘
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│  3. Independent Read-Only QA & External Judge Agents (Zero Edits)   │
│     • Re-run pnpm test + pnpm build independently                   │
│     • Inspect live WebGL screenshots & binary PNG headers (RGB24)   │
│     • Cross-model hostile pre-submission audit (Codex)              │
└───────────────────────────────┬─────────────────────────────────────┘
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│  4. JetBrains WebStorm + GitHub Actions CI                          │
│     • Project verification, TypeScript checking (tsc --noEmit),     │
│       running the full Vitest suite in WebStorm's built-in terminal │
│       (shown in our demo video), and automated Pages deployment     │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 3. Concrete Bugs & Pivots Caught by Real Human Playtesting + Independent Audits

AI models can generate a first draft quickly, but real engineering quality came from catching concrete failures and iterating:

### Catch 1: From 3-Lane 2D Prototype → Free-Roam 3D Dark Ruins Arena
- **What failed**: Early v1 used 3 discrete vertical lanes and primitive shapes. Human playtesting rejected it immediately.
- **How we fixed it**: Decoupled deterministic combat physics (`src/engine.ts`) from rendering (`src/world.ts`) and rebuilt the battlefield into a circular 3D dark-ruins arena with 4 stealth grass patches (1P), open 2P arena, following 3D camera, and dual controls (`Mouse + QWER` / `WASD + HJKL` / `Local 2P`).

### Catch 2: Making High-Ping Latency Visceral & Fun
- **What failed**: Spectators couldn't feel latency from a small ping number alone.
- **How we fixed it**: Added full-screen `520 ms` RGB scanline glitch (`// PACKET LOST //`), molten crimson `800–999 ms` perimeter glow, `Off the map` rubber-band dash scoring, and `200 ms` hit-stop slow-mo zoom punch on `520–999 ms` Psychic Parries.

### Catch 3: Real-Player Right-Click Trap & Scripted Attract Mode
- **What failed**: Frantic right-click kiting in `Mouse + QWER` mode triggered Chrome's native context menu when the cursor brushed HUD edges; and the first lobby AI demo used a fixed seed (`27`), making it look pre-recorded.
- **How we fixed it**: Lifted `contextmenu` suppression and right-click steering to `window` (keeping `<input>` normal), added a `350 ms` post-match misclick guard, and switched Attract Mode to fresh random seeds fighting autonomously until a real KO.

### Catch 4: Independent Cross-Model Pre-Submission Audit (Codex)
Before submitting, we ran a read-only hostile audit using a separate model (**Codex**) acting as a skeptical hackathon judge against our live GitHub Pages deployment (`https://lockybee.github.io/ping-warrior/`). It caught **4 real P0 issues** we fixed before shipping:
1. **AFK Leaderboard Pollution**: An idle player taking zero actions could still earn passive network-anomaly points (`2,470 pts`) and enter the Top 5 leaderboard. Fixed by requiring active player input before awarding anomaly points or recording leaderboard entries.
2. **Booth Visitor Handover**: Added a 1-click **`Next player` / `换下一位`** button on the results screen to clear the previous visitor's callsign cleanly for the next person in line.
3. **Third-Party License Compliance**: Bundled `public/THIRD_PARTY_LICENSES.txt` (full Three.js MIT License + OFL fonts + CC0 audio notices) directly into the static GitHub Pages build.
4. **Honest Documentation**: Removed overstated offline/timing claims so every statement in `README.md`, `AI_SHOWCASE.md`, and our Devpost page is 100% verifiable in the public repository and demo video.

---

## 4. Key Takeaways
1. **Separate Builder & Read-Only QA roles**: Prohibiting the QA reviewer from editing code prevented rubber-stamp testing and surfaced real defects (including AFK scoring and browser right-click traps).
2. **Cross-model pre-submission audits pay off**: Bringing in a fresh, skeptical reviewer with zero shared context caught compliance and booth-flow gaps that our main loop missed.
3. **Deterministic tests + visual inspection together**: Vitest guarantees 1 ms simulation and audio lifecycle invariants in ~2–3 seconds (in both JetBrains WebStorm and GitHub Actions CI), while real WebGL screenshot/video inspection catches every layout, typography, and UX flaw.
