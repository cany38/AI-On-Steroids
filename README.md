# AI on Steroids

A Windows desktop app that connects web AI chats (Claude, ChatGPT, Perplexity, and Google AI Studio) to your local files and shell. Open the app and your MCP bridges start automatically. Close the window and every bridge shuts down cleanly, leaving no background processes behind.

![AI Steroids desktop app](assets/screenshot.png)

## What it does

- Runs the Claude, ChatGPT, and Perplexity MCP bridges inside one Node sidecar hosted by a Tauri v2 window (around 100 MB idle RAM).
- Lets you switch between Claude, ChatGPT, Perplexity, AI Studio, and a combined live call feed from the top tab bar (`Ctrl+1` through `Ctrl+5`).
- Reuses your existing `~/.claude-on-steroids`, `~/.chatgpt-on-steroids`, and `~/.perplexity-on-steroids` configs, so permanent Cloudflare relay URLs keep working with no extra setup.
- Detects port conflicts on startup and lets you take over an older local bridge in one click.
- Attaches child processes to a Windows Job Object so closing or force killing the app frees every port and tunnel right away.

## Quick start

Download `AI-Steroids-Setup.exe` from the [Releases](https://github.com/cany38/AI-On-Steroids/releases) page and install it.

## AI Studio

Google AI Studio talks to your PC through the permanent Cloudflare relay on the ChatGPT bridge (`127.0.0.1:8877`), so you don't upload the `.exe` or run a local Vite server. Keep `AI-Steroids.exe` open on your machine, click **Sync & Upload ZIP** in the AI Studio tab to build `upload-to-studio.zip` with your own relay address, and upload that archive into a Google AI Studio Build project.

## Ports and config

| Platform | Local port | Tool prefix | Config folder |
| --- | --- | --- | --- |
| Claude | `127.0.0.1:8867` | none | `~/.claude-on-steroids` |
| ChatGPT | `127.0.0.1:8877` | `cgt_` | `~/.chatgpt-on-steroids` |
| Perplexity | `127.0.0.1:8857` | `pos_` | `~/.perplexity-on-steroids` |
| AI Studio | shares `8877` | `cgt_` | `~/.chatgpt-on-steroids` |

## Project layout

- `desktop/`: Tauri v2 shell, unified Node sidecar, and tabbed UI.
- `claude-on-steroids/`, `chatgpt-on-steroids/`, `perplexity-on-steroids/`: standalone bridge sources and Cloudflare Worker relay templates.
- `aistudio-on-steroids/`: Google AI Studio Build template packaged by the AI Studio tab.

## Build from source

Requires Node 22+, Rust, and MSVC build tools on Windows.

```powershell
cd desktop
npm install
npm run build
```

## License

MIT.
