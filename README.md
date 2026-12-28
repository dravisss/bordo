# bordo.

**Local-first macOS mission control for AI agents, projects, temporal memory, and spatial cartography.**

Bordo unifies your projects, local coding harnesses (**Hermes**, **Codex**, **Claude**, **Antigravity**), git worktrees, running processes, deliverables, and temporal memory (**SQLite + Graphiti**) into a single native macOS app with an editorial interface.

---

## Highlights

- **Painel Operacional:** Live fleet strip across all 4 harnesses, `Projects × Harnesses` activity matrix with inline X-ray, narrative `Situation` cards, collision-free `Timeline` swimlanes, 30-day session histogram, and a slide-over Hermes drawer.
- **Atlas Espacial:** Interactive spatial map of projects, constellations, relations, impact analysis, and temporal reconstruction.
- **Multi-Agent Chat & Assistant:** Built on `@assistant-ui/react`, `shadcn/ui`, `Kanshō`, and `@json-render/react` (GenUI) with collapsible tool calls, run traces, retrieved context inspection, multi-agent handoffs, and origin thread reopening.
- **Temporal Memory (SQLite + optional Graphiti):** Local-first fact/decision persistence with provenance drawer, chronological timeline, conflict resolver, and optional local Graphiti (`Relate` + local embeddings/LLM).
- **Projects, Kanban & Environment:** Portfolio view with 14-day sparklines, RAM/worktree indicators, `@dnd-kit/core` drag-and-drop Kanban, disk gauge, 100% RAM-by-project breakdown, and safe git worktree inspection.
- **120-Day Diary & Deliverables:** Full-width weekly calendar heatmap, visual approval progress bar, and native macOS QuickLook previews.

---

## Monorepo Structure

```text
bordo/
├── apps/
│   ├── desktop/        # React 19 + TypeScript + Vite + Tailwind CSS 4 + shadcn/ui + assistant-ui + Kanshō
│   ├── macos/          # Native Swift + WKWebView macOS shell & menubar app
│   └── workshop/       # Ladle live component catalog
├── packages/
│   ├── agent-ui/       # Shared assistant-ui runtime, Composer, ThreadView, GenUI renderer
│   ├── atlas/          # Spatial Atlas & Universe visualization engine
│   ├── design-tokens/  # Bordo editorial light/dark tokens
│   ├── domain/         # Core domain types & agent resolution
│   ├── runtime/        # Local Python indexer, adapters, environment & Graphiti bridge
│   └── ui/             # Shared Bordo UI primitives
└── services/           # Local Bordo API, CLI, MCP server & core SQLite database
```

---

## Getting Started (macOS)

### Prerequisites
- macOS 14+ (Apple Silicon or Intel)
- Node.js 22+ and `pnpm`
- Python 3.9+
- Xcode Command Line Tools (for building the native `.app` bundle)

### 1. Install dependencies & run the web UI locally
```bash
pnpm install
pnpm dev
```

### 2. Run tests & typecheck
```bash
# TypeScript + Frontend suite
pnpm --filter @bordo/desktop test

# Python runtime suite
pnpm test:runtime
```

### 3. Build & install `/Applications/Bordo.app`
```bash
pnpm build
./apps/macos/build-app.sh build
```

> **Note on signing:** By default `build-app.sh` uses your local Apple Development certificate if available. See `apps/macos/ASSINATURA.md` for signing details.

---

## License

MIT — see [LICENSE](./LICENSE).
