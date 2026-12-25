# AGENTS.md

Notes for coding agents that work in this repo. User documentation is in [README.md](README.md).

## How it fits together

`AI-Steroids.exe` is a Tauri v2 window that starts a Node program, the engine. The engine runs three local MCP servers, and each one reaches the internet through a Cloudflare Worker or a `cloudflared` quick tunnel.

```text
AI website -> Cloudflare -> engine (127.0.0.1) -> files and shell
UI (WebView) -> engine_command (Rust) -> engine stdin
engine stdout -> steroids:event (Rust) -> UI
```

| Path | What is there |
| --- | --- |
| `desktop/engine/index.mjs` | Entry point, command switch, demo snapshot |
| `desktop/engine/adapters/` | `claude.mjs` keeps MCP sessions. `statelessMcp.mjs` serves ChatGPT and Perplexity. `aistudio.mjs` builds the upload ZIP |
| `desktop/engine/shared/` | The file and shell tools |
| `desktop/engine/core/` | Ports, preferences, call log, relay client, Worker deployment |
| `desktop/ui/src/` | TypeScript UI without a framework. The connection guides are in `guides.ts` |
| `desktop/src-tauri/src/` | Window, engine process, Windows Job Object |
| `relay/<platform>/` | One Cloudflare Worker for each platform |
| `studio/` | Template app that users import into Google AI Studio |

| Platform | Port | Tool prefix | Data folder | Override |
| --- | --- | --- | --- | --- |
| Claude | 8867 | none | `~/.claude-on-steroids` | `CC_DATA` |
| ChatGPT | 8877 | `cgt_` | `~/.chatgpt-on-steroids` | `CGT_DATA` |
| Perplexity | 8857 | `pos_` | `~/.perplexity-on-steroids` | `POS_DATA` |

AI Studio has no server of its own. It uses the ChatGPT bridge. App preferences are in `~/.ai-steroids-desktop`.

## Commands

Run these in `desktop/`. The build needs Node.js 25.5 or newer because `build-sidecar.mjs` calls `node --build-sea`.

```powershell
npm install
npm run build:ui        # UI into ui/dist
npm run build:sidecar   # engine into src-tauri/binaries/steroids-engine.exe.gz
npm run tauri:build     # the exe, into src-tauri/target/release
npm run build           # all three, in that order
```

The Rust code embeds `steroids-engine.exe.gz`, which git ignores. Run `npm run build:sidecar` before any `cargo` or `tauri` command in a fresh clone, and again after every engine or relay change.

For development, keep `npm run dev:ui` running in one terminal and start `npm run tauri:dev` in another. Tauri doesn't start Vite for you.

### Builds you publish

Cargo writes registry paths into the exe, and those paths contain your Windows user name. Set this in the same terminal before the build.

```powershell
$env:CARGO_ENCODED_RUSTFLAGS = "--remap-path-prefix=$env:USERPROFILE=C:\build"
npm run build
```

Search the finished exe for your user name, then copy it to `AI-Steroids.exe` in the root and upload that same file to the GitHub release.

## Check your work

There is no test suite. Run the type check and a demo start before you call a change done.

```powershell
npx tsc -p ui/tsconfig.json
$env:AI_STEROIDS_DEMO = '1'
'{"reqId":"1","cmd":"engine.getSnapshot"}' | node engine/index.mjs
Remove-Item Env:AI_STEROIDS_DEMO
```

The demo prints `engine.ready`, a snapshot with sample data and a reply with `"ok":true`, then exits. It opens no ports and starts no tunnels, but it also never runs a real tool.

To test real tools, close the desktop app because it uses the same ports. Point `CC_DATA`, `CGT_DATA` and `POS_DATA` at empty folders, start `node engine/index.mjs --no-autostart` and send these lines to stdin.

```json
{"reqId":"1","cmd":"platform.updateSettings","args":{"id":"chatgpt","patch":{"tunnel":"none"}}}
{"reqId":"2","cmd":"platform.start","args":{"id":"chatgpt"}}
```

Don't skip the first line. With the default `auto` setting the engine opens a public quick tunnel whenever `cloudflared` is installed. The server then answers at `http://127.0.0.1:8877/mcp/<secret>`, and the secret is in `state.json` inside the `CGT_DATA` folder.

## Things that break easily

- Engine stdout carries one JSON message per line. Use `emit` and `reply`, never `console.log`. Rust drops every line that isn't JSON.
- A new UI command needs a case in `handleCommand` and a call to `engineCmd`. Rust passes it through unchanged.
- The relay address comes from the user's secret in `relayClient.mjs`. If you change `relayId`, the `cos`, `cgt` and `pos` prefixes or the Worker names, permanent URLs that people already use stop working.
- The message format between Worker and engine is described at the top of `relay/claude/worker.mjs`. Change `relayClient.mjs` and all three Workers together. Users keep their old Worker until they deploy again.
- The list of `studio/` files exists in `build-sidecar.mjs`, `embeddedAssets.mjs` and `aistudio.mjs`. Update all three when you add or rename a file.
- The version is in `package.json`, `tauri.conf.json`, `Cargo.toml` and `APP_VERSION` in `engine/index.mjs`. Keep them equal.
- Website steps change often. Fix them in `guides.ts`, and keep the README short.

## Secrets

The data folders and any connector URL give full access to the user's PC. Don't print them, log them or put them in screenshots, and use demo mode when you need a picture. `studio/bridge/pc-config.ts` and `my-private-studio-upload.zip` hold a real URL and must stay out of git.

Servers must keep listening on `127.0.0.1` only.

`AI-Steroids.exe` and `upload-to-studio.zip` in the root are tracked release files. Replace them only for a release, and check that the ZIP still has the placeholder config.
