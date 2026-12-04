# AI-On-Steroids

A single Windows desktop app that connects web AI chats (Claude, ChatGPT, Perplexity, and Google AI Studio) to your local files and shell. Open `AI-Steroids.exe` and your MCP bridges start automatically. Close the window and every bridge shuts down cleanly, leaving no background processes behind.

<p><a href="https://github.com/cany38/AI-On-Steroids/releases/download/v1.0.0/AI-Steroids.exe"><img src="assets/dl-app.svg" alt="Download AI-Steroids.exe" height="42" /></a>&nbsp;&nbsp;<a href="https://github.com/cany38/AI-On-Steroids/releases/download/v1.0.0/upload-to-studio.zip"><img src="assets/dl-studio-zip.svg" alt="Download upload-to-studio.zip" height="42" /></a></p>

![AI Steroids desktop app](assets/screenshot.png)

## What it does

- Bundles the Claude, ChatGPT, and Perplexity MCP bridges inside one standalone Windows executable hosted by a Tauri v2 window (around 100 MB idle RAM).
- Lets you switch between Claude, ChatGPT, Perplexity, AI Studio, and a combined live call feed from the top tab bar (`Ctrl+1` through `Ctrl+5`).
- Reuses your existing `~/.claude-on-steroids`, `~/.chatgpt-on-steroids`, and `~/.perplexity-on-steroids` configs, so permanent Cloudflare relay URLs keep working with no extra setup.
- Detects port conflicts on startup and lets you take over an older local bridge in one click.
- Attaches child processes to a Windows Job Object so closing or force killing the app frees every port and tunnel right away.

## Quick start

Download `AI-Steroids.exe` from the button above (or directly from this repository) and double click to run. No installer is needed. If Windows SmartScreen warns on an unsigned binary, click **More info** and then **Run anyway**.

## AI Studio

Google AI Studio talks to your PC through the permanent Cloudflare relay on the ChatGPT bridge (`127.0.0.1:8877`), so you don't upload the `.exe` or run a local Vite server. Keep `AI-Steroids.exe` open on your machine, download `upload-to-studio.zip`, and upload it into a Google AI Studio Build project. Click **Sync & Upload ZIP** in the AI Studio tab inside the app whenever you want the archive rebuilt with your own relay address.

## Ports and config

| Platform | Local port | Tool prefix | Config folder |
| --- | --- | --- | --- |
| Claude | `127.0.0.1:8867` | none | `~/.claude-on-steroids` |
| ChatGPT | `127.0.0.1:8877` | `cgt_` | `~/.chatgpt-on-steroids` |
| Perplexity | `127.0.0.1:8857` | `pos_` | `~/.perplexity-on-steroids` |
| AI Studio | shares `8877` | `cgt_` | `~/.chatgpt-on-steroids` |

## Build from source

Requires Node 22+, Rust, and MSVC build tools on Windows.

```powershell
cd desktop
npm install
npm run build:ui
npm run build:sidecar
cd src-tauri && cargo build --release
```

## License

PolyForm Strict License 1.0.0. See [LICENSE.md](LICENSE.md).
