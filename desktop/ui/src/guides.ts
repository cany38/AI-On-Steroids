import type { FullSnapshot, BridgePlatform } from './ipc/bridge';

export type GuidePlatformId = 'claude' | 'chatgpt' | 'perplexity' | 'aistudio';

export const PLATFORM_CONNECTOR_URLS: Record<GuidePlatformId, string> = {
  claude: 'https://claude.ai/settings/connectors',
  chatgpt: 'https://chatgpt.com/plugins?directoryTab=personal',
  perplexity: 'https://www.perplexity.ai/computer/connectors',
  aistudio: 'https://aistudio.google.com',
};

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function maskUrl(url: string): string {
  if (!url) return '';
  return url.replace(/\/mcp\/[0-9a-f]{16,}/i, '/mcp/••••••••••••••••');
}

export function renderInlineSetup(id: GuidePlatformId, snap: FullSnapshot, collapsed: boolean): string {
  const cgt = snap.platforms.chatgpt;
  const plat: BridgePlatform | null = id === 'aistudio' ? null : snap.platforms[id];
  const hasUrl = id === 'aistudio' ? Boolean(snap.platforms.aistudio.connectorUrl) : Boolean(plat?.tunnel.connectorUrl);
  const connected =
    id === 'aistudio'
      ? Boolean(snap.platforms.aistudio.relayActive && snap.platforms.aistudio.lastZip?.ok)
      : Boolean(plat?.lastSeen && plat?.tunnel.status === 'up');

  const meta: Record<
    GuidePlatformId,
    { title: string; openLabel: string; step1: string; step2: string; step3: string }
  > = {
    claude: {
      title: 'How to connect claude.ai',
      openLabel: 'Open claude.ai Connectors ↗',
      step1: hasUrl
        ? 'Connector URL is ready. Copy it above (treat it like a password).'
        : 'Click Get Permanent Address (free Cloudflare account) or Install Quick Tunnel.',
      step2:
        'Settings → Connectors → Yours → Add custom connector. Paste URL, choose Authentication: No sign-in, press Add → Connect, and set both tool groups to Always allow.',
      step3:
        'Enable Claude On Steroids in a new chat and ask: "run the machine_info tool".',
    },
    chatgpt: {
      title: 'How to connect ChatGPT',
      openLabel: 'Open ChatGPT Plugins ↗',
      step1: hasUrl
        ? 'Connector URL is ready. Copy it above (treat it like a password).'
        : 'Click Get Permanent Address (free Cloudflare account) or Install Quick Tunnel.',
      step2:
        'Plugins (chatgpt.com/plugins?directoryTab=personal) → Add → Custom MCP server. Paste URL under Connection → Server URL, set Authentication: No authentication (NOT OAuth), tick the risk box, Create as a plugin.',
      step3:
        'In a chat, type @, select ChatGPT On Steroids, and ask: "Run the cgt_ping tool".',
    },
    perplexity: {
      title: 'How to connect Perplexity',
      openLabel: 'Open Perplexity Connectors ↗',
      step1: hasUrl
        ? 'Connector URL is ready (requires Perplexity Pro or Max).'
        : 'Click Get Permanent Address (free Cloudflare account) or Install Quick Tunnel.',
      step2:
        'Customize → Connectors → Add custom → Connector → Add MCP connector. Paste URL, open Advanced → Authentication: None (NOT OAuth), Transport: Streamable HTTP, Network access: Public → Add.',
      step3:
        'Start a chat and ask: "Run the pos_ping tool" or "What is on my Desktop?".',
    },
    aistudio: {
      title: 'How to connect Google AI Studio',
      openLabel: 'Open Google AI Studio ↗',
      step1: snap.platforms.aistudio.relayConfigured
        ? 'Permanent ChatGPT Cloudflare relay is configured (port 8877).'
        : 'Set up the permanent Cloudflare relay on the ChatGPT bridge first.',
      step2:
        'Click Sync & Upload ZIP below to bake your relay URL into upload-to-studio.zip.',
      step3:
        'Open Google AI Studio → Build → import upload-to-studio.zip, then run Ping PC or ask the Build agent to use pc-request.json.',
    },
  };

  const m = meta[id];
  const s1Tone = hasUrl ? 'ok' : 'warn';
  const s1Label = hasUrl ? 'Done' : 'Next';
  const s2Tone = connected ? 'ok' : hasUrl ? 'info' : '';
  const s2Label = connected ? 'Done' : hasUrl ? 'Ready' : 'Waiting';
  const s3Tone = connected ? 'ok' : '';
  const s3Label = connected ? 'Done' : cgt.lastSeen && id === 'aistudio' ? 'Ready' : 'Waiting';

  return `
    <section class="card setup-card">
      <div class="setup-head">
        <div class="setup-head-left">
          <span class="setup-title">${esc(m.title)}</span>
          <span class="chip ${connected ? 'ok' : hasUrl ? 'info' : 'warn'}">${
            connected ? 'Connected' : hasUrl ? 'Ready to link' : 'Setup required'
          }</span>
        </div>
        <div class="setup-head-actions">
          <button class="btn sm" data-open-url="${PLATFORM_CONNECTOR_URLS[id]}">${esc(m.openLabel)}</button>
          <button class="btn sm amber" data-action="open-guide" data-guide-id="${id}">${
            id === 'chatgpt' || id === 'perplexity' ? 'Full Guide &amp; Screenshot' : 'Full Guide'
          }</button>
          <button class="btn sm" data-action="toggle-setup" data-id="${id}" data-collapsed="${collapsed ? '1' : '0'}">${collapsed ? 'Show Steps' : 'Hide Steps'}</button>
        </div>
      </div>
      ${
        collapsed
          ? ''
          : `
        <div class="setup-steps">
          <div class="setup-step">
            <div class="setup-step-top">
              <span class="step-num ${s1Tone}">1</span>
              <strong>Get Connector URL</strong>
              <span class="chip ${s1Tone}">${s1Label}</span>
            </div>
            <p>${esc(m.step1)}</p>
          </div>
          <div class="setup-step">
            <div class="setup-step-top">
              <span class="step-num ${s2Tone}">2</span>
              <strong>${id === 'aistudio' ? 'Build Upload ZIP' : 'Add Connector'}</strong>
              <span class="chip ${s2Tone}">${s2Label}</span>
            </div>
            <p>${esc(m.step2)}</p>
          </div>
          <div class="setup-step">
            <div class="setup-step-top">
              <span class="step-num ${s3Tone}">3</span>
              <strong>${id === 'aistudio' ? 'Upload & Run' : 'Try in Chat'}</strong>
              <span class="chip ${s3Tone}">${s3Label}</span>
            </div>
            <p>${esc(m.step3)}</p>
          </div>
        </div>`
      }
    </section>
  `;
}

function renderUrlBoxForGuide(
  url: string,
  platformId: GuidePlatformId,
  relayConfigured: boolean,
  relayBusy: boolean,
  revealed: boolean
): string {
  const display = url ? (revealed ? url : maskUrl(url)) : '';
  return `
    <div class="guide-url-row">
      <code class="guide-url-code">${esc(
        display || 'No public URL yet. Click Get Permanent Address (Cloudflare) or Install Quick Tunnel.'
      )}</code>
      ${
        url
          ? `<button class="btn sm" data-action="toggle-reveal" data-id="${platformId}">${revealed ? 'Hide' : 'Show'}</button>
             <button class="btn sm amber" data-action="copy-url" data-url="${esc(url)}">Copy URL</button>`
          : `<button class="btn sm amber" data-action="setup-relay" data-id="${platformId}" ${
              relayBusy ? 'disabled' : ''
            }>${relayBusy ? 'Setting up...' : 'Get Permanent Address'}</button>`
      }
    </div>
    ${
      !relayConfigured
        ? `<p class="guide-hint">Tip: A free Cloudflare account gives you a permanent URL that never changes across restarts. Without a Cloudflare account, you can also click <b>Install Quick Tunnel</b> in the platform tab for an instant temporary URL.</p>`
        : ''
    }
  `;
}

function renderClaudeGuide(snap: FullSnapshot, revealed: boolean): string {
  const p = snap.platforms.claude;
  const url = p.tunnel.connectorUrl || '';
  const busy = ['checking', 'login', 'deploying'].includes(p.relaySetup?.step || '');
  return `
    <p class="guide-lead">About two minutes, once. Uses Anthropic's official custom connector feature — everything runs locally on your PC and your own Cloudflare account.</p>
    <ol class="guide-steps">
      <li>
        <h3>Copy your Claude Connector URL</h3>
        <p>This is the address claude.ai uses to reach your computer on port <code>8867</code>. It contains your secret key, so treat it like a password.</p>
        ${renderUrlBoxForGuide(url, 'claude', p.tunnel.relayConfigured, busy, revealed)}
      </li>
      <li>
        <h3>Add the connector in claude.ai</h3>
        <ol class="guide-sub">
          <li><button class="link-inline" data-open-url="https://claude.ai/settings/connectors">Open claude.ai → Settings → Connectors ↗</button> and switch to the <b>Yours</b> tab (or <button class="link-inline" data-open-url="https://claude.ai/new#customize/connectors/yours">open Connectors → Yours directly ↗</button>).</li>
          <li>Click <b>Add</b>, then choose <b>Add custom connector</b>.</li>
          <li><b>Name:</b> <code>Claude On Steroids</code> &nbsp;·&nbsp; <b>URL:</b> paste the Connector URL copied above.</li>
          <li>Under <b>Authentication</b> choose <b>No sign-in</b> (claude.ai marks it "Detected"). Leave OAuth fields empty.</li>
          <li>claude.ai warns: <i>"Without sign-in, anyone with the server URL can use this connector."</i> That is expected — the 64-character secret inside the URL protects access.</li>
          <li>Click <b>Add</b>.</li>
        </ol>
      </li>
      <li>
        <h3>Press Connect, then allow tools</h3>
        <ol class="guide-sub">
          <li>Next to the new connector click <b>Connect</b>.</li>
          <li>Open the connector settings. Under <b>Tool permissions</b>, set <b>Read-only tools</b> to <b>Always allow</b>.</li>
          <li>Set <b>Write/delete tools</b> to <b>Always allow</b> as well, so Claude does not stop and ask before every single tool call.</li>
        </ol>
      </li>
      <li>
        <h3>Try it in a chat</h3>
        <p>Start a new chat, make sure <b>Claude On Steroids</b> is enabled in the chat's connector menu, and write: <code>run the machine_info tool</code>. Live calls immediately appear in the Activity board.</p>
      </li>
      <li>
        <h3>Day to day &amp; Troubleshooting</h3>
        <ul class="guide-sub">
          <li>Keep <code>AI-Steroids.exe</code> open while chatting. Closing the window cleanly shuts down all bridges and tunnels.</li>
          <li><b>Connector unavailable:</b> Make sure Claude bridge is running (green dot) and the URL in claude.ai matches the Connector URL here.</li>
          <li><b>"Session not found":</b> The bridge restarted — toggle the connector off and back on inside your claude.ai chat.</li>
          <li><b>URL leaked:</b> Open <b>Settings → Rotate Secret</b>, then paste the new URL into claude.ai.</li>
        </ul>
      </li>
    </ol>
  `;
}

function renderChatGptGuide(snap: FullSnapshot, revealed: boolean): string {
  const p = snap.platforms.chatgpt;
  const url = p.tunnel.connectorUrl || '';
  const busy = ['checking', 'login', 'deploying'].includes(p.relaySetup?.step || '');
  return `
    <p class="guide-lead">About two minutes, once. Uses ChatGPT's official custom MCP connector feature — no browser extension and no chat scraping.</p>
    <ol class="guide-steps">
      <li>
        <h3>Copy your ChatGPT Connector URL</h3>
        <p>This is the address ChatGPT uses to reach your computer on port <code>8877</code>. It contains your secret key, so treat it like a password.</p>
        ${renderUrlBoxForGuide(url, 'chatgpt', p.tunnel.relayConfigured, busy, revealed)}
      </li>
      <li>
        <h3>Add it in ChatGPT</h3>
        <ol class="guide-sub">
          <li><button class="link-inline" data-open-url="https://chatgpt.com/plugins?directoryTab=personal">Open ChatGPT → Plugins (chatgpt.com/plugins?directoryTab=personal) ↗</button>.</li>
          <li>Click <b>Add</b> (top right) and select the custom MCP server option.</li>
          <li><b>Name:</b> <code>ChatGPT On Steroids</code>. Under <b>Connection</b> keep <b>Server URL</b> selected and paste your Connector URL.</li>
          <li>Open the <b>Authentication</b> dropdown and select <b>No authentication</b> (see the warning below).</li>
          <li>Tick <b>I understand and want to continue</b>, then click <b>Create as a plugin</b>. ChatGPT validates the bridge by calling <code>cgt_ping</code>.</li>
        </ol>
        <div class="guide-alert">
          <strong>Important: Set Authentication to <span>No authentication</span>.</strong>
          ChatGPT defaults to <code>OAuth</code>, which fails with <code>[API_CLIENTS_ERROR] Server does not support automatic registration</code>.
          Choose plain <b>No authentication</b> — not "OAuth or no authentication". Once selected, OAuth settings disappear and the secret inside your URL protects the endpoint.
        </div>
        <figure class="guide-figure">
          <img src="./guides/chatgpt-connector.webp" alt="ChatGPT add custom MCP server form showing Server URL, Authentication set to No authentication, risk checkbox, and Create as a plugin button." />
          <figcaption>ChatGPT connector form: paste URL under Connection → Server URL, change Authentication from OAuth to <b>No authentication</b>, tick the risk box, then press Create as a plugin.</figcaption>
        </figure>
      </li>
      <li>
        <h3>Try it in a chat</h3>
        <p>Start a chat, type <code>@</code>, pick <b>ChatGPT On Steroids</b>, and ask: <code>Run the cgt_ping tool</code> or <code>What's in C:\Users\me\Desktop?</code>.</p>
      </li>
      <li>
        <h3>Day to day &amp; Troubleshooting</h3>
        <ul class="guide-sub">
          <li><b>"Server does not support automatic registration":</b> Authentication is still set to OAuth. Change it to <b>No authentication</b>.</li>
          <li><b>ChatGPT cannot validate connector:</b> Make sure the ChatGPT bridge is running and Cloudflare relay shows Connected; try <b>Restart Tunnel</b>.</li>
          <li><b>"Reply yes to proceed" in chat:</b> That is ChatGPT's own confirmation rule for file/command tools.</li>
          <li><b>Unknown tool:</b> Remove and re-add the connector so ChatGPT refreshes its cached tool list.</li>
        </ul>
      </li>
    </ol>
  `;
}

function renderPerplexityGuide(snap: FullSnapshot, revealed: boolean): string {
  const p = snap.platforms.perplexity;
  const url = p.tunnel.connectorUrl || '';
  const busy = ['checking', 'login', 'deploying'].includes(p.relaySetup?.step || '');
  return `
    <p class="guide-lead">About two minutes, once. Uses Perplexity's official custom MCP connector feature (requires Perplexity Pro or Max).</p>
    <ol class="guide-steps">
      <li>
        <h3>Copy your Perplexity Connector URL</h3>
        <p>This is the address Perplexity uses to reach your computer on port <code>8857</code>. It contains your secret key, so treat it like a password.</p>
        ${renderUrlBoxForGuide(url, 'perplexity', p.tunnel.relayConfigured, busy, revealed)}
      </li>
      <li>
        <h3>Add it in Perplexity</h3>
        <ol class="guide-sub">
          <li><button class="link-inline" data-open-url="https://www.perplexity.ai/computer/connectors">Open Perplexity → Customize → Connectors ↗</button> (<code>perplexity.ai/computer/connectors</code>).</li>
          <li>Click <b>Add custom → Connector</b>, then <b>Add MCP connector</b>.</li>
          <li><b>Name:</b> <code>Perplexity On Steroids</code> &nbsp;·&nbsp; <b>MCP Server URL:</b> paste your Connector URL.</li>
          <li>Expand <b>Advanced</b>. Set <b>Authentication: None</b> (see warning below), keep <b>Transport: Streamable HTTP</b> and <b>Network access: Public</b>.</li>
          <li>Acknowledge the risk and click <b>Add</b>. Perplexity validates the bridge by calling <code>pos_ping</code>.</li>
        </ol>
        <div class="guide-alert">
          <strong>Important: Expand Advanced and set Authentication to <span>None</span>.</strong>
          Perplexity defaults to <code>OAuth</code>, which fails with <code>[API_CLIENTS_ERROR] Server does not support automatic registration</code>. Leave Client ID and Client Secret blank.
        </div>
        <figure class="guide-figure">
          <img src="./guides/perplexity-connector.webp" alt="Perplexity Add MCP connector modal showing Advanced Authentication menu set to None, Streamable HTTP transport, and Public network access." />
          <figcaption>Perplexity connector form: expand Advanced, pick Authentication: <b>None</b>, keep Transport: <b>Streamable HTTP</b> and Network access: <b>Public</b>.</figcaption>
        </figure>
      </li>
      <li>
        <h3>Try it in a chat</h3>
        <p>Start a chat and ask: <code>Run the pos_ping tool</code> or <code>What's in C:\Users\me\Desktop?</code>. Calls appear live in the Activity board.</p>
      </li>
      <li>
        <h3>Day to day &amp; Troubleshooting</h3>
        <ul class="guide-sub">
          <li><b>"Server does not support automatic registration":</b> Open Advanced and change Authentication from OAuth to <b>None</b>.</li>
          <li><b>Perplexity cannot validate connector:</b> Confirm the relay is online and click <b>Restart Tunnel</b> if needed.</li>
          <li><b>"Reply yes to proceed" in chat:</b> Perplexity's own safety prompt before write/command calls.</li>
          <li><b>Unknown tool:</b> Remove and re-add the connector so Perplexity refreshes its cached tool list.</li>
        </ul>
      </li>
    </ol>
  `;
}

function renderAiStudioGuide(snap: FullSnapshot, revealed: boolean): string {
  const ai = snap.platforms.aistudio;
  const cgt = snap.platforms.chatgpt;
  const url = ai.connectorUrl || '';
  const busy = ['checking', 'login', 'deploying'].includes(cgt.relaySetup?.step || '');
  return `
    <p class="guide-lead">Connects both the Google AI Studio Preview app and the Build coding agent to your PC over the ChatGPT bridge's permanent Cloudflare relay (port <code>8877</code>). No local Vite server needed.</p>
    <ol class="guide-steps">
      <li>
        <h3>Ensure ChatGPT bridge has a Permanent Cloudflare Relay</h3>
        <p>AI Studio shares the ChatGPT bridge (<code>127.0.0.1:8877</code>) and its permanent Cloudflare relay URL.</p>
        ${renderUrlBoxForGuide(url, 'aistudio', ai.relayConfigured, busy, revealed)}
      </li>
      <li>
        <h3>Generate your personal upload-to-studio.zip</h3>
        <ol class="guide-sub">
          <li>Open the <b>AI Studio</b> tab in this app and click <b>Sync &amp; Upload ZIP</b>.</li>
          <li>The app writes your personal relay URL into <code>bridge/pc-config.ts</code> and packs a clean <code>upload-to-studio.zip</code> (click <b>Show in Folder</b> to locate it).</li>
        </ol>
      </li>
      <li>
        <h3>Upload into Google AI Studio Build</h3>
        <ol class="guide-sub">
          <li><button class="link-inline" data-open-url="https://aistudio.google.com">Open Google AI Studio (aistudio.google.com) ↗</button> and go to <b>Build</b>.</li>
          <li>Import / upload <code>upload-to-studio.zip</code> as a project.</li>
          <li>Keep <code>AI-Steroids.exe</code> running on your PC so port <code>8877</code> and the Cloudflare relay stay online.</li>
        </ol>
      </li>
      <li>
        <h3>Use the Preview panel or Build coding agent</h3>
        <ul class="guide-sub">
          <li>In the Preview UI, click <b>Ping PC</b> to confirm live round-trip connectivity, browse folders, or run commands.</li>
          <li>The Build coding agent automatically reads <code>AI_STUDIO_INSTRUCTIONS.md</code>: it writes tool requests to <code>pc-request.json</code> and reads results from <code>pc-response.json</code>.</li>
          <li>Whenever you rotate the ChatGPT secret, click <b>Sync &amp; Upload ZIP</b> again (or update <code>bridge/pc-config.ts</code> in AI Studio).</li>
        </ul>
      </li>
    </ol>
  `;
}

export function renderGuideModal(active: GuidePlatformId, snap: FullSnapshot, revealUrl: Record<string, boolean>): string {
  const titles: Record<GuidePlatformId, { title: string; subtitle: string; url: string; openLabel: string }> = {
    claude: {
      title: 'How to Connect Claude',
      subtitle: 'claude.ai • Port 8867 • Stateful MCP',
      url: PLATFORM_CONNECTOR_URLS.claude,
      openLabel: 'Open claude.ai Connectors ↗',
    },
    chatgpt: {
      title: 'How to Connect ChatGPT',
      subtitle: 'chatgpt.com • Port 8877 • Stateless MCP',
      url: PLATFORM_CONNECTOR_URLS.chatgpt,
      openLabel: 'Open ChatGPT Plugins ↗',
    },
    perplexity: {
      title: 'How to Connect Perplexity',
      subtitle: 'perplexity.ai • Port 8857 • Stateless MCP',
      url: PLATFORM_CONNECTOR_URLS.perplexity,
      openLabel: 'Open Perplexity Connectors ↗',
    },
    aistudio: {
      title: 'How to Connect Google AI Studio',
      subtitle: 'aistudio.google.com • Shares ChatGPT Relay (:8877)',
      url: PLATFORM_CONNECTOR_URLS.aistudio,
      openLabel: 'Open Google AI Studio ↗',
    },
  };

  let content = '';
  if (active === 'claude') content = renderClaudeGuide(snap, !!revealUrl.claude);
  else if (active === 'chatgpt') content = renderChatGptGuide(snap, !!revealUrl.chatgpt);
  else if (active === 'perplexity') content = renderPerplexityGuide(snap, !!revealUrl.perplexity);
  else content = renderAiStudioGuide(snap, !!revealUrl.aistudio);

  const hdr = titles[active];

  return `
    <div class="guide-overlay" data-action="guide-backdrop">
      <div class="guide-dialog" role="dialog" aria-modal="true" aria-labelledby="guide-modal-title">
        <div class="guide-head">
          <div>
            <h2 id="guide-modal-title">${esc(hdr.title)}</h2>
            <div class="guide-subtitle">${esc(hdr.subtitle)}</div>
          </div>
          <div class="guide-head-right">
            <button class="btn sm" data-open-url="${hdr.url}">${esc(hdr.openLabel)}</button>
            <button class="guide-close" data-action="close-guide" aria-label="Close guide">×</button>
          </div>
        </div>
        <div class="guide-body" id="guide-body">
          ${content}
        </div>
      </div>
    </div>
  `;
}
