# Heat Transfer

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

**[Launch the simulation](https://openlyceum.github.io/HeatTransfer/)**

An interactive simulation of heat as a **field**, built on a WebGPU field engine.

Temperature, heat flux, velocity, and material properties are all fields living in
GPU textures; compute shaders evolve them, render pipelines draw them, and
[SceneryStack](https://scenerystack.org/) provides the interface around them. The
same simulation runs as a 128 × 128 classroom demonstration or a 2048 × 2048
high-resolution study — the resolution is a preference, not an assumption.

Five screens build the subject up one field at a time: **Temperature** (T is a
field you can read at every point), **Conduction** (gradients drive flux,
q = −k∇T), **Convection** (a second field, v, carries heat with it), **Heat
Transfer** (both mechanisms, with the balance adjustable and the Péclet number
displayed), and **Materials** (k, ρ, and c_p become fields too).

## Features

- **GPU-native fields** — ping-pong `r32float` temperature textures evolved by
  WGSL compute passes; the scene graph holds one node for the field at any grid size
- **Four grid resolutions** — 128², 512², 1024², 2048², selectable in Preferences
  with no change to the model or the UI
- **A CPU reference backend** — the same physics in TypeScript, used automatically
  where WebGPU is unavailable and as the oracle the WGSL shaders are written against
- **Five visualization layers** — colour-mapped temperature, antialiased isotherms,
  heat-flux arrows, tracer particles, and gradient magnitude, each a render pass over
  the same state rather than a separate simulation
- **Measurement tools** — a probe that samples the interpolated field, and a
  draggable cross-section that graphs T(s) and q_s(s) together
- **Seven materials** spanning four decades of thermal diffusivity, paintable into
  the plate to build composites, barriers, and anisotropic media
- **Full keyboard access** — including a paint cursor for the field itself — with
  live screen-reader summaries of the plate's current temperature range
- English, Spanish, and French localization; default and projector colour profiles
- Progressive Web App (installable, offline-capable)
- **Same clock** on the Conduction screen runs every material on one clock, so copper and glass can be compared by eye

## Quick Start

Requires **Node 26+** (run `nvm alias default 26` to select it locally). npm warns on
older Node, where scripts may fail. In Claude Code cloud sessions, `.claude/hooks/session-start.sh`
installs Node 26 and dependencies automatically.

```bash
npm install
npm run icons    # generate PNG icons from public/icons/icon.svg
npm start        # dev server → http://localhost:5173
```

Useful query parameters:

| Parameter | Effect |
|---|---|
| `?resolution=high` | Request a 512 × 512 grid (`classroom`, `high`, `large`, `extreme`) |
| `?forceCpu=true` | Skip WebGPU and run the CPU reference backend |
| `?showFieldStatus=false` | Hide the backend / grid-size readout under the field |
| `?screens=2` | Open a single screen directly |

## Scripts

| Command | Description |
|---|---|
| `npm start` / `npm run dev` | Start Vite dev server |
| `npm run build` | Type-check + production build → `dist/` |
| `npm run build:single` | Type-check + self-contained single-file HTML build |
| `npm run preview` | Preview the production build locally |
| `npm test` | Run Vitest unit tests (includes memory-leak suite) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:fuzz` | Playwright fuzz smoke: pointer (`?fuzz`) + keyboard (`?fuzzBoard`), with `?ea`, 30s each |
| `npm run test:fuzz -- 90` | Same fuzz for 90 seconds (`--duration 90` or `FUZZ_DURATION=90` also work) |
| `npm run test:fuzz:quick` | Shorter fuzz smoke (10s) |
| `npm run test:fuzz:long` | Longer fuzz smoke (300s) |
| `npm run test:soak` | By-hand leak soaks: headless, then browser |
| `npm run test:soak:headless` | Headless soak only (`tests/soak/headless.soak.ts`) |
| `npm run test:soak:browser` | Browser soak only (`tests/soak/browser.spec.ts`) |
| `npm run test:architecture` | Node tests of the dependency-cruiser and Biome plugin rules |
| `npm run check` | TypeScript type check (sources, scripts and tests) |
| `npm run watch` | TypeScript type check in watch mode |
| `npm run lint` | Biome check (warnings fail too) |
| `npm run check:unused` / `npm run knip` | Report unused files, exports, and dependencies (also a required CI step) |
| `npm run check:architecture` | dependency-cruiser layer and cycle rules on `src/` (also in pre-push, release and CI) |
| `npm run format` | Auto-format all files |
| `npm run fix` | Lint + auto-fix |
| `npm run icons` | Regenerate PNG icons from `public/icons/icon.svg` |
| `npm run release` | `check && lint && check:architecture && build && test`, then version patch + push tags |
| `npm run clean` | Remove `dist/` |

## Tech Stack

| Tool | Version | Purpose |
|---|---|---|
| [SceneryStack](https://scenerystack.org/) | ^3 | Simulation framework (PhET-derived) |
| WebGPU | — | Field storage, compute, and rendering |
| [Vite](https://vite.dev/) | ^8 | Build tool and dev server |
| [TypeScript](https://www.typescriptlang.org/) | ^7 | `erasableSyntaxOnly`, `verbatimModuleSyntax` |
| [Biome](https://biomejs.dev/) | ^2.5 | Linting and formatting |
| [Vitest](https://vitest.dev/) | ^5 | Unit tests (happy-dom) |
| [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) | ^2 | PWA / offline / installable |

The physics and numerics are documented in [`doc/model.md`](doc/model.md); the
architecture in [`doc/implementation-notes.md`](doc/implementation-notes.md).

## License

[AGPL-3.0-or-later](https://github.com/OpenLyceum/.github/blob/main/LICENSE), the
OpenLyceum organization default.

## Contributing

See [CONTRIBUTING.md](https://github.com/OpenLyceum/.github/blob/main/CONTRIBUTING.md)
in the OpenLyceum organization defaults.
