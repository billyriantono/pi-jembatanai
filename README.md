<p align="center">
  <a href="https://freeai.jembatanai.com"><strong>JembatanAI FreeAI</strong></a>
  &nbsp;×&nbsp;
  <a href="https://pi.dev"><strong>pi</strong></a>
</p>

<h1 align="center">pi-jembatanai</h1>

<p align="center">
  <strong>Connect pi to the JembatanAI FreeAI gateway — with your own API key.</strong><br />
  Sync chat models from <a href="https://freeai.jembatanai.com">JembatanAI</a> (base <code>https://freeai.jembatanai.com/v1</code>) into pi as provider <code>jembatanai</code>.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/pi-jembatanai"><img alt="npm" src="https://img.shields.io/npm/v/pi-jembatanai?style=flat-square" /></a>
  <a href="https://pi.dev/packages"><img alt="pi-package" src="https://img.shields.io/badge/pi.dev-package-111?style=flat-square" /></a>
  <a href="https://github.com/billyriantono/pi-jembatanai/blob/main/LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" /></a>
</p>

---

## Install

```bash
pi install npm:pi-jembatanai
```

Or from git:

```bash
pi install git:github.com/billyriantono/pi-jembatanai
```

## What you get

| Command | Role |
|---------|------|
| **`/jembatanai`** | Connect · set endpoint + **your API key** · sync models · diagnose · browse |
| **`/jembatanai-refresh`** | Headless re-sync of the model list |

Provider **`jembatanai`** is registered with pi's model picker (`/model`) using the
OpenAI-compatible `GET /v1/models` catalog, enriched with curated display names,
reasoning/vision flags, and context limits.

## 60-second start

```text
1. /jembatanai            # open the menu
2. Connection → API key # paste your own key (never shared, never hardcoded)
3. Test connection      # expect "OK · N models · XXms"
4. Sync models          # register chat models
5. /model               # provider jembatanai
```

No key? Use the `JEMBATANAI_KEY` environment variable instead:

```bash
export JEMBATANAI_KEY=sk-xxxx            # then /jembatanai → Sync models
export JEMBATANAI_URL=https://freeai.jembatanai.com/v1   # optional, this is the default
```

## Docs

| Doc | |
|-----|--|
| [Setup](docs/setup.md) | Install, first run, env vars |
| [Usage](docs/usage.md) | Menus, sync, key management |
| [Dev](docs/dev.md) | Layout for contributors, tests |

## Links

- [JembatanAI](https://t.me/jembatanai) · [pi.dev](https://pi.dev) · [Package gallery](https://pi.dev/packages)
- Modeled on [@qmahyar/pi-9router](https://github.com/QMahyar/pi-9router) and [pi-apikodex](https://github.com/billyriantono/pi-apikodex)

## License

MIT
