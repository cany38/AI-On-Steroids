# <img src="desktop/src-tauri/icons/256x256.png" width="36" height="36" align="absmiddle" alt=""> AI On Steroids

A Windows app that lets Claude, ChatGPT, Perplexity and Google AI Studio read, search and edit files and run commands on your own PC. Claude, ChatGPT and Perplexity connect through their own custom MCP connector feature. AI Studio goes through a relay. There's no browser extension and no chat scraping.

<p><a href="https://github.com/cany38/AI-On-Steroids/releases/latest/download/AI-Steroids.exe"><img src="assets/dl-windows.svg" alt="Download for Windows (AI-Steroids.exe)" height="44" /></a></p>

![The Claude tab with its connector URL, live status and setup steps](assets/screenshot.png)

## Install

Download `AI-Steroids.exe` and open it. There's no installer. The file isn't signed, so SmartScreen may warn you the first time. Click **More info**, then **Run anyway**.

Keep the window open while you chat. Closing it stops every bridge and tunnel.

## Connect a chat

1. Open the tab for the AI you use.
2. Give your PC an address that the website can reach.
   - **Get Permanent Address** puts a small Worker on your own free Cloudflare account, and the address stays the same after a restart. It needs [Node.js](https://nodejs.org).
   - **Install Quick Tunnel** works without an account, but you get a new address every time the app restarts.
3. Click **Copy URL**, then follow **How to Connect** in the same tab.

When the website asks about authentication, choose **No sign-in**, **No authentication** or **None**, whichever it offers. OAuth fails with `Server does not support automatic registration`. Perplexity only offers custom connectors on Pro and Max.

For Google AI Studio, get the permanent address in the ChatGPT tab first. Then click **Sync & Upload ZIP** in the AI Studio tab and import that ZIP on AI Studio's Build page.

## Security

Treat the connector URL like a password. Anyone who has it can read, change and delete your files and run commands as your Windows user. If it leaks, open **Settings**, click **Rotate Secret** and paste the new URL into the website.

A file or web page that the AI reads can hide instructions meant for these tools. The app lists every call as it happens, so keep an eye on that list.

The bridges only listen on `127.0.0.1`, and this project has no server of its own. Traffic passes through Cloudflare, and the AI company receives whatever a tool call returns.

## Build from source

You need Windows, Node.js 25.5 or newer, Rust and the MSVC Build Tools.

```powershell
cd desktop
npm install
npm run build
```

The app ends up at `desktop/src-tauri/target/release/ai-steroids.exe`. [AGENTS.md](AGENTS.md) explains how the code fits together.

## License

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE.md). Everyone except Anthropic and its affiliates gets the usual MIT rights.
