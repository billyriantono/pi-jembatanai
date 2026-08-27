# Usage

## `/jembatanai`

Interactive menu:

| Item | Does |
|------|------|
| **Sync models** | Fetch `GET /v1/models` and register every chat model under provider `jembatanai`. Saves `lastSync` + `chatModels` to `~/.pi/agent/jembatanai.json`. |
| **Connection** | Endpoint / API key / Test connection / Clear API key |
| **Diagnose** | Probe the endpoint with your key: HTTP status, latency, model count, sync age |
| **Browse models** | Paginated list of registered models with names, reasoning/vision flags, context, cost |
| **Footer** | Toggle the `jembatanai(N Models · stale)` status-bar chip |
| **Status** | Endpoint, key (masked), last sync, registration count |
| **Unregister** | Remove provider `jembatanai` from pi (keeps config) |

## `/jembatanai-refresh`

Headless re-sync — same as **Sync models** but no menu. Useful as a
keybinding or script:

```bash
pi -p "…"  # or bind in your TUI config
```

## Using the models

After a sync, `/model` shows provider **jembatanai** with the synced models.
Selection is per-session; models re-register automatically at startup from the
cached config, and refresh in the background on `session_start`.

## API key lifecycle

- **Set**: `/jembatanai → Connection → API key` (or `JEMBATANAI_KEY` env)
- **Test**: Connection → Test connection — 401 means a bad key, 404 means a bad endpoint
- **Clear**: Connection → Clear API key (env still applies if set)
- The key is never hardcoded in this package and is never sent anywhere except
  `Authorization: Bearer <key>` to the endpoint you configured.

## Notes

- The gateway is OpenAI-compatible: the extension uses `api: "openai-completions"`
  against `{endpoint}/models` and `{endpoint}/chat/completions`.
- Model metadata comes from the live list first; curated static entries (names,
  vision/reasoning flags, context limits) fill gaps. Unknown ids get sensible
  heuristics, so new gateway models work out of the box.
