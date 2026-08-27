# Dev

## Layout

```
pi-jembatanai/
├── extensions/
│   ├── jembatanai.ts        # Entry point: /jembatanai + /jembatanai-refresh commands,
│   │                        # provider registration, session_start refresh, footer
│   └── lib/
│       └── shared.ts        # Config I/O, HTTP helpers, model mapping, KNOWN table
├── scripts/
│   └── e2e-test.ts          # Unit + live E2E (bun)
├── docs/                    # setup / usage / dev
├── package.json             # pi manifest (pi.extensions)
└── README.md
```

## Conventions

- Modeled on [pi-9router](https://github.com/QMahyar/pi-9router): TUI via
  `ctx.ui.*`, config in `~/.pi/agent/jembatanai.json`, env fallbacks
  (`JEMBATANAI_URL`, `JEMBATANAI_KEY`).
- Only chat models are registered. There are deliberately no image/TTS/embed
  tools — this package covers the gateway's chat surface; add tools only with
  evidence of a stable `/v1` tool endpoint.
- The `KNOWN` table in `lib/shared.ts` is the source of curated metadata. Live
  rows win when the server provides richer fields. Refresh it from the live
  `/v1/models` list whenever the gateway catalog changes.

## Typecheck

```bash
npm install
npm run typecheck
```

## Tests

```bash
# unit tests only (no key needed)
bun run scripts/e2e-test.ts --unit

# unit + live against the gateway (needs a valid key)
JEMBATANAI_KEY=sk-xxxx bun run scripts/e2e-test.ts
```

Live tests abort if the key is missing or the gateway is unreachable.

## Installing locally for testing

```bash
pi install -l ./path/to/pi-jembatanai   # writes .pi/settings.json in the project
pi --list-models                        # provider jembatanai should appear
```

## Publishing

```bash
npm publish            # keep "pi-package" in keywords
```
