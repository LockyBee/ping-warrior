<div align="center">
  <img src="./public/art/ping-warrior.png" alt="PING WARRIOR" width="280" />

  <h1>PING WARRIOR</h1>
  <p><strong>A 45-second, zero-install 3D esports booth arena where <code>40ms → 520ms Packet Loss → 999ms Lag Spikes</code> are your ultimate score engine.</strong></p>

  <p>
    <strong>English</strong> &nbsp;|&nbsp; <a href="./README.zh-CN.md">简体中文</a>
  </p>

  <p>
    <a href="https://lockybee.github.io/ping-warrior/"><strong>▶ Play Live on GitHub Pages</strong></a>
    &nbsp;·&nbsp;
    <a href="./AI_SHOWCASE.md"><strong>AI-Powered Workflow Showcase</strong></a>
    &nbsp;·&nbsp;
    <a href="./ART.md"><strong>Art &amp; Asset Notes</strong></a>
    &nbsp;·&nbsp;
    <a href="./LICENSE"><strong>MIT License</strong></a>
  </p>

  <p><em>Built for <strong>Cloud9 × JetBrains: Sky's The Limit Hackathon 2026</strong> — Category 3: Event Mini-Game (+ Best AI-Powered Workflow Story)</em></p>
</div>

---

## Visual Showcase

| Live Lobby & Unscripted AI vs AI Attract Mode | 999 ms Psychic Parry (200 ms Hit-Stop + Zoom Punch) |
| :---: | :---: |
| ![PING WARRIOR Lobby](./docs/screenshots/lobby.png) | ![999ms Psychic Parry](./docs/screenshots/parry-999ms.png) |

| Instant 1200×630 Meme Rank Share Card (EN / 中文) | Dual-Tab Local Booth Leaderboard (Top Score & Most Wins) |
| :---: | :---: |
| ![999ms Psychic God Share Card](./docs/screenshots/share-card.png) | ![Bilingual Booth Leaderboard](./docs/screenshots/leaderboard-zh.png) |

---

## Why PING WARRIOR for Live Esports Booths?

- **Lag = Massive Points**: High ping and packet loss aren't a punishment — they're the scoring engine. Pull off *Snapbacks*, *Off-the-Map* rubber-band dashes, *Ghost Slashes*, *Frozen Waves*, and *520–999 ms Psychic Parries* for huge anomaly bonuses.
- **Zero-Install, 100% Client-Side (`$0` Server Cost)**: Pure TypeScript + Three.js + local WebAudio + locally bundled `Cinzel 700` / `Noto Serif SC 700` fonts + CC0 orchestral lobby music. Once loaded in the browser, it keeps running smoothly at ~60 FPS with zero backend calls even if venue Wi-Fi drops.
- **Built for Spectators & Continuous Booth Flow**: Unscripted fight-to-KO AI vs AI Attract Mode after 2 seconds idle, Fullscreen booth toggle, `EN / 中文` instant language switcher, pre-duel keybinding confirmation, AFK anti-pollution gating + 1-click **Next Player** handover, dual-tab `TOP SCORE / MOST WINS` local `localStorage` leaderboard, and 1-click `1200×630` 24-bit opaque RGB meme rank cards (36 bilingual quips across 9 tiers).
- **Deterministic & Tested**: 1 ms fixed-step simulation verified by **9 Vitest suites (237 passing tests in GitHub Actions CI; 217 shown in the earlier JetBrains WebStorm demo clip)**. See [`AI_SHOWCASE.md`](./AI_SHOWCASE.md) and [`docs/qa-evidence/`](./docs/qa-evidence/) for the full multi-agent QA engineering story.

---

## Run Locally

Use a desktop browser with WebGL 2 and **Node.js 20+** with **`pnpm@10.34.10`** (`corepack enable`). The Vite server listens on [127.0.0.1:4180](http://127.0.0.1:4180/).

```sh
pnpm install --frozen-lockfile
pnpm dev
```

- `pnpm test` — Run all **237 deterministic simulation, audio, bilingual & UI tests** (9 Vitest suites).
- `pnpm build` — Type-check with `tsc --noEmit` and build the static bundle in `dist/`.
- `pnpm preview` — Serve the production `dist/` bundle locally (stop `pnpm dev` first).

---

## Controls

Select **1P vs AI** or **Local 2P**. Solo starts with **Mouse + QWER** (or switch to **WASD + HJKL**). Adjust **Max ping** from `0` to `999 ms` (`0` disables latency and packet loss), enter your callsign, and click **START DUEL** (or press `Enter`) to confirm/rebind your keys before entering the arena.

### Default Keys

| Action | P1 Keyboard | P1 Mouse Mode | P2 Local (Same Keyboard) |
| --- | --- | --- | --- |
| Move | `W A S D` | Right-click / hold, `S` to stop | Arrow keys |
| Sword Wave | `H` | `Q` | `,` or `Numpad 1` |
| Cleave | `J` | `W` | `.` or `Numpad 2` |
| Dash | `K` | `E` | `/` or `Numpad 3` |
| Parry | `L` or `Space` | `R` | `Right Shift` or `Numpad 0` |
| Fine Aim | `U` / `I` | Cursor | `N` / `M` |

- **Mouse Mode**: Right-click anywhere to move (global context-menu suppression prevents accidental DevTools/browser popups during frantic kiting). Tap or hold `Q` to aim and release to fire (right-click cancels). Hold `Shift` with a skill to preview range.
- **Combat Depth**: Cleave lunges forward, cuts incoming sword waves, and deals double damage on the 3rd chain hit. Parry lasts `330 ms` to reflect waves or repel melee strikes. Solo mode features 4 tactical grass patches for stealth; Local 2P uses an open arena.

---

## Scoring

Knock out your opponent to win immediately (+`2,000` KO bonus), even if behind on points. If both fighters survive 45 seconds, the higher score wins (`50` points per remaining HP).

**Network chaos** pays the biggest bonuses (look for the lightning bolt callout under your score when the connection snaps back):

| Event | What Players See | Points |
| --- | --- | --- |
| **Snapback / Teleport** | Fighter snaps at least `1.15` arena units on sync (`3.2+` units = Teleport) | `350 + 350 / unit` |
| **Twin Blink** | Both fighters snap on the same update | `+500` each |
| **Off the Map** | Fighter dashes past the stone rim at `400+ ms` before snapping back | `+1,050 + 300 / unit` |
| **Ghost Slash** | Melee hit lands after appearing `0.8+` units beyond blade reach | `1,500 + 250 / unit` |
| **Lag Burst** | 2+ distinct skills fire together on an `80+ ms` catch-up | `1,400 + 500 / extra skill` |
| **Warp Shot** | Wave skips `160+ ms` straight into a hit | `900 + ms skipped` |
| **Frozen Wave** | Wave stalls mid-air for `160+ ms` before resuming | `500 + 2 / ms stalled` |

- **Combat**: `50` per wave hit (`+30` per reflection), `60` per slash (`110` on 3rd strike), `40` for cutting a wave, `70–120` for parries scaled up to `4×` combo multiplier.
- **Highlights**: `250` per repeated wave volley, `+450` for parrying within `80 ms` of impact at `450+ ms` ping (triggers 200 ms slow-mo zoom punch at `520+ ms`), `+900` clutch finish at `≤ 2 HP`.

---

## Simulated Network & Assets

- **Shared Simulated Wire**: Both fighters share a seeded congestion trace with correlated jitter, update gaps, and command packet loss above `400 ms` (stop commands never drop; consecutive drops are prevented).
- **100% Original / Open-Licensed Assets**:
  - Original 3D arena, characters, UI, and glitched `PING WARRIOR` emblem — see [`ART.md`](./ART.md).
  - Offline bundled fonts: `Cinzel 700` & `Noto Serif SC 700` subset (SIL OFL 1.1).
  - Lobby theme: *Epic Boss Battle* by Juhani Junkala ([OpenGameArt](https://opengameart.org/content/boss-battle-music), **CC0 1.0 Public Domain**) — see [`public/audio/CREDITS.txt`](./public/audio/CREDITS.txt). Combat & glitch SFX are synthesized locally with Web Audio.
  - Full third-party open-source licenses (including **Three.js MIT License**) are bundled and published at [`public/THIRD_PARTY_LICENSES.txt`](./public/THIRD_PARTY_LICENSES.txt).
