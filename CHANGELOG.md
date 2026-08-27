# Changelog

## [Unreleased]

### Added

- **Initial package** `pi-jembatanai`
  - `/jembatanai` TUI command: sync models, connection (endpoint + API key), diagnose, browse models, footer toggle, status, unregister.
  - `/jembatanai-refresh` headless re-sync command.
  - Registers chat models as provider `jembatanai` (`api: openai-completions`) from `GET /v1/models`.
  - Default base URL `https://freeai.jembatanai.com/v1`, configurable per user.
  - API key entered by the user via the TUI (stored in `~/.pi/agent/jembatanai.json`) or `JEMBATANAI_KEY` / `JEMBATANAI_API_KEY` env vars. No hardcoded keys.
  - Curated static metadata table + id heuristics to give the model picker real names, reasoning/vision flags, and context limits for thin OpenAI-style `/v1/models` rows.
  - Startup registration of cached models; background refresh on `session_start`.
  - Footer status chip (`jembatanai(N Models · stale)`), toggleable.
  - E2E test script (`bun run scripts/e2e-test.ts`), unit + live against the gateway.
