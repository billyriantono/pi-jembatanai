# Setup

## Requirements

- [pi](https://pi.dev) coding agent (any recent version)
- A JembatanAI FreeAI API key (`sk-…`), obtained from @jembatanai (https://t.me/jembatanai)

## Install

From npm:

```bash
pi install npm:pi-jembatanai
```

From git:

```bash
pi install git:github.com/billyriantono/pi-jembatanai
```

Local path (development):

```bash
pi install ./path/to/pi-jembatanai
```

## First run

```text
1. /jembatanai                    # open the menu
2. Connection → API key         # paste your key
3. Test connection              # expect "OK · N models · XXms"
4. Sync models                  # register chat models with pi
5. /model                       # pick provider jembatanai
```

## Environment variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `JEMBATANAI_KEY` / `JEMBATANAI_API_KEY` | — | API key (used when the config has no key saved) |
| `JEMBATANAI_URL` | `https://freeai.jembatanai.com/v1` | Base URL of the gateway (a trailing `/v1` is tolerated and normalized) |

## Config file

Everything the TUI saves lives in `~/.pi/agent/jembatanai.json`:

```json
{
  "endpoint": "https://freeai.jembatanai.com/v1",
  "apiKey": "sk-…",
  "lastSync": "2026-08-27T…",
  "chatModels": [ { "id": "deepseek/deepseek-v4-flash-0731", … } ]
}
```

The key is stored in plain text in this file (same trust level as
`~/.pi/auth.json`). Prefer `JEMBATANAI_KEY` in shared machines.

## Uninstall

```bash
pi remove npm:pi-jembatanai
rm -f ~/.pi/agent/jembatanai.json   # optional — removes saved key + models
```
