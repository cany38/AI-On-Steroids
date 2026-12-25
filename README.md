# AI On Steroids

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE.md)

> [!NOTE]
> This project uses the official custom MCP connector features of Claude, ChatGPT, and Perplexity, plus a Cloudflare relay bridge for Google AI Studio Build. There is no browser extension and no chat scraping.
>
> Everything runs locally on your computer and on your own free Cloudflare account. There is no central server and no data collection — an AI only sees a file or command output when you ask it to call a tool in your chat.

A single Windows desktop app that connects **Claude**, **ChatGPT**, **Perplexity**, and **Google AI Studio** to your local files and shell. Open `AI-Steroids.exe` and your MCP bridges start automatically. Close the window and every bridge and tunnel shuts down cleanly, leaving no background processes behind.

<p><a href="https://github.com/cany38/AI-On-Steroids/releases/latest/download/AI-Steroids.exe"><img src="assets/dl-windows.svg" alt="Download for Windows (AI-Steroids.exe)" height="44" /></a>&nbsp;&nbsp;<a href="https://github.com/cany38/AI-On-Steroids/releases/latest/download/upload-to-studio.zip"><img src="assets/dl-studio-zip.svg" alt="Download upload-to-studio.zip" height="44" /></a></p>

Both prebuilt files (`AI-Steroids.exe` and `upload-to-studio.zip`) are also committed directly in the repository root alongside the full source code.

![AI Steroids desktop app](assets/screenshot.png)

## What it does

- Bundles the Claude, ChatGPT, and Perplexity MCP bridges inside one standalone Windows executable hosted by a Tauri v2 window.
- Switches between **Claude**, **ChatGPT**, **Perplexity**, and **AI Studio** tabs (`Ctrl+1` through `Ctrl+4`).
- Includes each platform's own built-in **How to Connect** guide (inline steps + full modal with screenshots and direct links) directly inside its tab.
- Sets up permanent Cloudflare Workers relays or instant `cloudflared` quick tunnels directly from the app.
- Reuses existing `~/.claude-on-steroids`, `~/.chatgpt-on-steroids`, and `~/.perplexity-on-steroids` configs so existing permanent relay URLs keep working automatically.
- Detects port conflicts on startup and lets you take over an older local bridge in one click.
- Attaches child processes to a Windows Job Object so closing or force-killing the app frees every port and tunnel immediately.

---

## Quick Start

### Step 1 — Launch the app

Download [`AI-Steroids.exe`](https://github.com/cany38/AI-On-Steroids/releases/latest/download/AI-Steroids.exe) (or grab it from the root of this repo) and double-click to run. No installer is needed.

If Windows SmartScreen warns about an unsigned binary, click **More info** and then **Run anyway**.

### Step 2 — Get a Public Connector URL

Web AI platforms need an HTTPS URL to reach your local bridge. Open the tab for **Claude**, **ChatGPT**, or **Perplexity** in `AI-Steroids.exe` and pick one of two options:

- **Option A — Permanent Address on your free Cloudflare account (Recommended):**
  1. Click **Get Permanent Address** under the Connector URL bar (requires [Node.js](https://nodejs.org) installed for the one-time Wrangler deploy).
  2. Sign in to your free Cloudflare account in the browser page that opens and click **Allow**.
  3. The app deploys your private Worker (`cos-relay`, `cgt-relay`, or `pos-relay`), saves the relay URL automatically, and connects. Your Connector URL stays permanent across restarts.
  4. *Manual alternative:* run `npx wrangler login` and `npx wrangler deploy` inside [`relay/claude`](relay/claude), [`relay/chatgpt`](relay/chatgpt), or [`relay/perplexity`](relay/perplexity), then paste the printed `https://...workers.dev` URL into **Settings → Permanent Relay URL** inside the app.

- **Option B — Instant Quick Tunnel (No account needed, temporary URL):**
  1. Click **Install Quick Tunnel** inside any platform tab to automatically download the official `cloudflared` binary into `~/.claude-on-steroids/bin/`.
  2. A live `https://...trycloudflare.com/mcp/<secret>` URL appears automatically. Note that quick tunnel URLs change whenever the app restarts.

---

## How to Connect Each Platform

All of these guides are also available inside `AI-Steroids.exe` via the **How to Connect** button.

### 1. Claude (`claude.ai`)

1. Open the **Claude** tab in `AI-Steroids.exe`, make sure your Connector URL is ready, and click **Copy URL**.
2. Open **[claude.ai → Settings → Connectors](https://claude.ai/settings/connectors)** and switch to the **Yours** tab (direct link: `https://claude.ai/new#customize/connectors/yours`).
3. Click **Add**, then **Add custom connector**.
4. Fill in:
   - **Name:** `Claude On Steroids`
   - **URL:** paste your copied Connector URL
   - **Authentication:** **No sign-in** (leave OAuth fields empty; claude.ai's note that anyone with the URL can use it is expected because the 64-character secret is inside the URL)
5. Click **Add**, then press **Connect** next to the new connector.
6. Open the connector and under **Tool permissions**, set both **Read-only tools** and **Write/delete tools** to **Always allow** so Claude does not pause before every call.
7. Start a new chat, make sure **Claude On Steroids** is switched on in the chat's connector menu, and ask: `run the machine_info tool`.

**Troubleshooting Claude:**
- **"Session not found":** `AI-Steroids.exe` was restarted — toggle the connector off and back on inside the chat.
- **Connector unavailable:** Confirm `AI-Steroids.exe` is running (green dot) and that the URL in claude.ai matches the Connector URL in the app.

---

### 2. ChatGPT (`chatgpt.com`)

1. Open the **ChatGPT** tab in `AI-Steroids.exe`, make sure your Connector URL is ready, and click **Copy URL**.
2. Open **[ChatGPT → Plugins](https://chatgpt.com/plugins?directoryTab=personal)** (`https://chatgpt.com/plugins?directoryTab=personal`).
3. Click **Add** (top right) and select the custom MCP server option.
4. Fill in:
   - **Name:** `ChatGPT On Steroids`
   - **Connection:** keep **Server URL** selected and paste your Connector URL
   - **Authentication:** select **No authentication**
5. Tick **I understand and want to continue** and click **Create as a plugin**. ChatGPT validates the bridge by calling `cgt_ping`.
6. Start a chat, type `@`, pick **ChatGPT On Steroids**, and ask: `Run the cgt_ping tool` or `What's in C:\Users\me\Desktop?`.

> [!IMPORTANT]
> Set **Authentication** to plain **No authentication** — not **OAuth** and not **OAuth or no authentication**. ChatGPT defaults to OAuth, which fails with `[API_CLIENTS_ERROR] Server does not support automatic registration`.

<p align="center"><img src="assets/guides/chatgpt-connector.webp" alt="ChatGPT custom MCP server form with Connection set to Server URL, Authentication set to No authentication, risk checkbox, and Create as a plugin button" width="520" /></p>

**Notes & Troubleshooting ChatGPT:**
- ChatGPT may ask *"Reply yes to proceed"* before write/command tool calls. That is ChatGPT's own confirmation policy.
- **Unknown tool:** Remove and re-add the connector so ChatGPT refreshes its cached tool list.

---

### 3. Perplexity (`perplexity.ai`)

> Custom MCP connectors require **Perplexity Pro** or **Max**.

1. Open the **Perplexity** tab in `AI-Steroids.exe`, make sure your Connector URL is ready, and click **Copy URL**.
2. Open **[Perplexity → Customize → Connectors](https://www.perplexity.ai/computer/connectors)** (`https://www.perplexity.ai/computer/connectors`).
3. Click **Add custom → Connector**, then **Add MCP connector**.
4. Fill in:
   - **Name:** `Perplexity On Steroids`
   - **MCP Server URL:** paste your Connector URL
5. Expand **Advanced** and set:
   - **Authentication:** **None** (leave Client ID and Client Secret blank)
   - **Transport:** **Streamable HTTP**
   - **Network access:** **Public**
6. Acknowledge the risk and click **Add**. Perplexity validates the bridge by calling `pos_ping`.
7. Start a chat and ask: `Run the pos_ping tool` or `What's in C:\Users\me\Desktop?`.

> [!IMPORTANT]
> Expand **Advanced** and set **Authentication** to **None**. Leaving Authentication on the default **OAuth** fails with `[API_CLIENTS_ERROR] Server does not support automatic registration`.

<p align="center"><img src="assets/guides/perplexity-connector.webp" alt="Perplexity Add MCP connector modal showing Advanced Authentication set to None, Streamable HTTP transport, and Public network access" width="520" /></p>

**Notes & Troubleshooting Perplexity:**
- Perplexity may ask *"Reply yes to proceed"* before write/command calls.
- **Unknown tool:** Remove and re-add the connector so Perplexity refreshes its cached tool list.

---

### 4. Google AI Studio (`aistudio.google.com`)

Google AI Studio talks to your PC through the permanent Cloudflare relay on the **ChatGPT bridge** (`127.0.0.1:8877`), so you do not need to run a local Vite dev server.

1. Make sure the **ChatGPT** bridge has a permanent Cloudflare relay set up (you can click **Get Permanent Address** directly from either the **ChatGPT** or **AI Studio** tab).
2. Switch to the **AI Studio** tab in `AI-Steroids.exe` and click **Sync & Upload ZIP**.
   - This embeds your personal relay URL into `bridge/pc-config.ts` and generates a ready-to-upload `upload-to-studio.zip` (works even when running standalone `AI-Steroids.exe` without cloning this repo). Click **Show in Folder** to locate the ZIP.
   - *(Alternatively, download the template `upload-to-studio.zip` from this repo and manually edit `bridge/pc-config.ts` inside Google AI Studio.)*
3. Open **[Google AI Studio](https://aistudio.google.com)** → **Build** and upload/import `upload-to-studio.zip`.
4. Keep `AI-Steroids.exe` open on your PC. Click **Ping PC** inside the Preview panel to verify connectivity, or ask the Build coding agent to run local tools via `pc-request.json` and `pc-response.json` (see [studio/AI_STUDIO_INSTRUCTIONS.md](studio/AI_STUDIO_INSTRUCTIONS.md)).

---

## Available Tools

### Claude (`127.0.0.1:8867`, stateful MCP)

| Tool | What it does |
| --- | --- |
| `machine_info` | Show computer name, shell, and home folder |
| `list_dir`, `read_file`, `search` | Browse folders, read files, and search text/regex |
| `write_file`, `edit_file` | Create, overwrite, or find-and-replace inside files |
| `delete_file` | Delete a file or folder |
| `exec_command` | Run a shell command as your current user |

### ChatGPT (`cgt_*`, port `8877`), Perplexity (`pos_*`, port `8857`), & AI Studio (`cgt_*`)

| Tool | What it does |
| --- | --- |
| `*_ping`, `*_list_dir`, `*_read_file`, `*_search` | Check bridge, list folders, read and search files |
| `*_write_file`, `*_edit_file`, `*_copy_file`, `*_move_file`, `*_make_dir` | Create, edit, copy, move files and folders |
| `*_delete_file` | Delete a file or folder |
| `*_exec_command` | Run a shell command |
| `*_batch` | Run up to 20 tool calls sequentially in one request |
| `*_list_sessions`, `*_session_log` | Inspect recorded session logs |

---

## Ports, Config & Repository Layout

| Platform | Local port | Tool prefix | Config folder |
| --- | --- | --- | --- |
| Claude | `127.0.0.1:8867` | none | `~/.claude-on-steroids` |
| ChatGPT | `127.0.0.1:8877` | `cgt_` | `~/.chatgpt-on-steroids` |
| Perplexity | `127.0.0.1:8857` | `pos_` | `~/.perplexity-on-steroids` |
| AI Studio | shares `8877` | `cgt_` | `~/.chatgpt-on-steroids` |

```text
.
├── AI-Steroids.exe         # Prebuilt standalone Windows desktop app (Tauri v2 + embedded Node SEA engine)
├── upload-to-studio.zip    # Clean Google AI Studio Build template archive (placeholder config)
├── desktop/                # Full desktop app source (Tauri Rust shell, TypeScript UI, Node MCP engine)
│   ├── engine/             # MCP bridges, Cloudflare relay client/setup, AI Studio packager
│   ├── ui/                 # Vite + TypeScript control-board UI and in-app connection guides
│   ├── scripts/            # Sidecar bundler & Node SEA compiler
│   └── src-tauri/          # Tauri v2 Rust host, Windows Job Object guard, sidecar extractor
├── relay/                  # Cloudflare Worker + Durable Object relays (claude, chatgpt, perplexity)
├── studio/                 # Google AI Studio Build React/Vite bridge app source
└── assets/                 # Screenshots, download buttons, and connector setup illustrations
```

---

## Security

- **Treat every Connector URL like a password.** Anyone with the URL can read, modify, or delete files and run commands as your Windows user. If a URL leaks, open **Settings → Rotate Secret** in the app and paste the new URL into your AI platform.
- **Prompt injection caution:** Files or web pages an AI reads can contain hidden instructions targeting these tools. Keep an eye on the **Live Tool Activity** board while chatting.
- **Localhost only:** Local MCP servers bind strictly to `127.0.0.1`.
- **Self-hosted relay:** Each Cloudflare Worker runs in your own Cloudflare account and stores only a SHA-256 hash of the relay auth key.

---

## Build From Source

Requires **Node.js 22+**, **Rust**, and **MSVC Build Tools** on Windows.

```powershell
cd desktop
npm install
npm run build
```

`npm run build` runs all three stages in order:
1. `npm run build:ui` — compiles the Vite + TypeScript UI into `desktop/ui/dist`
2. `npm run build:sidecar` — bundles `desktop/engine` + clean relay/studio templates into a Node SEA binary and compresses it into `desktop/src-tauri/binaries/steroids-engine.exe.gz`
3. `npm run tauri:build` — compiles the standalone Tauri v2 executable at `desktop/src-tauri/target/release/ai-steroids.exe`

Copy `desktop/src-tauri/target/release/ai-steroids.exe` to `AI-Steroids.exe` if you want to update the root binary.

## License

**MIT + NO CLAUDE License (`MITNC-1.0`)**. See [LICENSE.md](LICENSE.md).

Grants MIT-style permissive rights (use, copy, modify, merge, publish, distribute, sublicense, and sell) to everyone **except Anthropic, PBC** and its affiliates/crawlers/training pipelines. Independent users may still run this app with their own chosen AI tools for their own purposes.
