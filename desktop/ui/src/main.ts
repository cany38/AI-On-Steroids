import './styles/theme.css';
import {
  engineCmd,
  subscribeEvents,
  openExternal,
  revealFile,
  type FullSnapshot,
  type BridgePlatform,
  type CallEntry,
  type RelaySetupState,
} from './ipc/bridge';
import {
  PLATFORM_CONNECTOR_URLS,
  renderInlineSetup,
  renderGuideModal,
  type GuidePlatformId,
} from './guides';

type TabId = GuidePlatformId;

const VALID_TABS = new Set<string>(['claude', 'chatgpt', 'perplexity', 'aistudio']);

function normalizeTab(tab?: string): TabId {
  return tab && VALID_TABS.has(tab) ? (tab as TabId) : 'claude';
}

const state = {
  snap: null as FullSnapshot | null,
  tab: 'claude' as TabId,
  guideOpen: false,
  guidePlatform: 'claude' as GuidePlatformId,
  setupCollapsed: {} as Record<string, boolean>,
  revealUrl: {} as Record<string, boolean>,
  settingsOpen: {} as Record<string, boolean>,
  confirmRotate: {} as Record<string, boolean>,
  filterKind: 'all',
  search: '',
  toast: '',
  toastTimer: 0 as any,
  pulsedTabs: new Set<string>(),
};

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function flapsHtml(text: string, tone = ''): string {
  const chars = String(text).split('');
  return `<span class="flaps ${tone}">${chars
    .map((c) => (c === ' ' ? '<span class="gap"></span>' : `<span>${esc(c)}</span>`))
    .join('')}</span>`;
}

function clockStr(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function shortTime(iso?: string | null): string {
  if (!iso) return '--:--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

function maskUrl(url: string): string {
  if (!url) return '';
  return url.replace(/\/mcp\/[0-9a-f]{16,}/i, '/mcp/••••••••••••••••');
}

function statusLabel(p: { status: string; tunnel?: { status: string; kind?: string | null } }): string {
  if (p.status === 'running') {
    if (p.tunnel?.status === 'up') {
      return p.tunnel.kind === 'cloudflared' ? 'QUICK TUNNEL' : 'CONNECTED';
    }
    if (p.tunnel?.status === 'starting' || p.tunnel?.status === 'reconnecting') return 'CONNECTING RELAY';
    return 'LOCAL ACTIVE';
  }
  if (p.status === 'starting') return 'STARTING';
  if (p.status === 'conflict') return 'PORT CONFLICT';
  if (p.status === 'error') return 'ERROR';
  return 'STOPPED';
}

function lampClass(p: { status: string; tunnel?: { status: string } }): string {
  if (p.status === 'running') {
    if (p.tunnel && (p.tunnel.status === 'starting' || p.tunnel.status === 'reconnecting')) return 'starting';
    return 'running';
  }
  return p.status;
}

function showToast(msg: string) {
  state.toast = msg;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    state.toast = '';
    render();
  }, 2800);
  render();
}

function pulseTab(id: string) {
  state.pulsedTabs.add(id);
  setTimeout(() => {
    state.pulsedTabs.delete(id);
    const btn = document.querySelector(`[data-tab="${id}"]`);
    btn?.classList.remove('pulse');
  }, 480);
}

function filterCalls(calls: CallEntry[]): CallEntry[] {
  const q = state.search.trim().toLowerCase();
  return [...calls]
    .sort((a, b) => String(b.t || '').localeCompare(String(a.t || '')))
    .filter((c) => {
      if (state.filterKind !== 'all' && (c.kind || 'read') !== state.filterKind) return false;
      if (!q) return true;
      return (
        String(c.tool || '').toLowerCase().includes(q) ||
        String(c.target || '').toLowerCase().includes(q) ||
        String(c.error || '').toLowerCase().includes(q)
      );
    });
}

function renderCallsBoard(calls: CallEntry[], clearId?: string): string {
  const filtered = filterCalls(calls);
  const kinds = ['all', 'read', 'write', 'exec', 'delete'];
  return `
    <section class="card board-card">
      <div class="board-head">
        <div class="board-title">Live Tool Activity (${filtered.length})</div>
        <div class="board-controls">
          <input class="search-input" id="call-search" type="text" placeholder="Filter tool or path..." value="${esc(state.search)}" />
          ${kinds
            .map(
              (k) =>
                `<button class="filter-btn ${state.filterKind === k ? 'active' : ''}" data-filter-kind="${k}">${
                  k === 'all' ? 'All' : k
                }</button>`
            )
            .join('')}
          ${clearId ? `<button class="btn sm" data-action="clear-calls" data-id="${clearId}">Clear</button>` : ''}
        </div>
      </div>
      <div class="call-list">
        ${
          filtered.length === 0
            ? '<div class="empty-state">No tool calls recorded yet. Bridge is listening.</div>'
            : filtered
                .slice(0, 150)
                .map((c) => {
                  const ok = c.ok !== false && c.status !== 'error';
                  const kind = c.kind || 'read';
                  return `
                    <div class="call-row no-plat" title="${esc(c.error || c.target || '')}">
                      <span class="call-time">${shortTime(c.t)}</span>
                      <span class="tag ${esc(kind)}">${esc(kind)}</span>
                      <span class="call-tool">${esc(c.tool)}</span>
                      <span class="call-target">${esc(c.target || c.error || '-')}</span>
                      <span class="call-ms">${c.ms != null ? `${c.ms}ms` : '-'}</span>
                      <span class="tag ${ok ? 'ok' : 'err'}">${ok ? 'OK' : 'ERR'}</span>
                    </div>`;
                })
                .join('')
        }
      </div>
    </section>
  `;
}

function renderRelaySetupBar(
  platformId: GuidePlatformId,
  relayConfigured: boolean,
  relayActive: boolean,
  tunnelKind: string | null,
  cloudflaredAvailable: boolean,
  relaySetup?: RelaySetupState,
  canRestartTunnel = true
): string {
  const step = relaySetup?.step || 'idle';
  const busy = ['checking', 'login', 'deploying'].includes(step);
  const cfInstall = state.snap?.cloudflaredInstall;
  const cfBusy = Boolean(cfInstall?.busy);

  let badgeClass = 'warn';
  let badgeText = 'Not Connected';
  let msgClass = '';
  let msgText = 'One sign-in to a free Cloudflare account gives you a permanent URL that never changes.';

  if (busy) {
    badgeClass = 'info';
    badgeText = step === 'login' ? 'Waiting for Cloudflare' : 'Setting Up';
    msgText = relaySetup?.message || 'Setting up Cloudflare relay...';
  } else if (step === 'error') {
    badgeClass = 'bad';
    badgeText = 'Setup Error';
    msgClass = 'err';
    msgText = relaySetup?.error || 'Cloudflare setup failed.';
  } else if (relayConfigured && relayActive) {
    badgeClass = 'ok';
    badgeText = 'Permanent Relay';
    msgClass = 'ok';
    msgText = 'Connected to your permanent Cloudflare relay. Paste the URL once and it never changes.';
  } else if (relayConfigured) {
    badgeClass = 'warn';
    badgeText = 'Relay Configured';
    msgText = 'Permanent relay configured. Reconnecting automatically...';
  } else if (tunnelKind === 'cloudflared') {
    badgeClass = 'warn';
    badgeText = 'Temporary Tunnel';
    msgText = 'Using temporary cloudflared URL (changes on restart). Set up Cloudflare relay for a permanent URL.';
  }

  return `
    <div class="relay-bar">
      <div class="relay-bar-main">
        <span class="chip ${badgeClass}">${badgeText}</span>
        <span class="relay-msg ${msgClass}">${esc(msgText)}</span>
      </div>
      <div class="relay-bar-actions">
        ${
          !relayConfigured || step === 'error'
            ? `<button class="btn sm amber" data-action="setup-relay" data-id="${platformId}" ${busy ? 'disabled' : ''}>
                ${busy ? 'Setting up...' : step === 'error' ? 'Retry Cloudflare Setup' : 'Get Permanent Address'}
              </button>`
            : ''
        }
        ${
          step === 'login' && relaySetup?.loginUrl
            ? `<button class="btn sm green" data-open-url="${esc(relaySetup.loginUrl)}">Open Cloudflare Sign-in ↗</button>`
            : ''
        }
        ${
          !relayConfigured && !cloudflaredAvailable && platformId !== 'aistudio'
            ? `<button class="btn sm" data-action="install-cloudflared" ${cfBusy ? 'disabled' : ''}>
                ${cfBusy ? 'Downloading cloudflared...' : 'Install Quick Tunnel'}
              </button>`
            : ''
        }
        ${
          canRestartTunnel && platformId !== 'aistudio'
            ? `<button class="btn sm" data-action="restart-tunnel" data-id="${platformId}">Restart Tunnel</button>`
            : ''
        }
      </div>
      ${
        cfInstall?.error && !cloudflaredAvailable && !relayConfigured
          ? `<div class="relay-sub-err">Quick tunnel install error: ${esc(cfInstall.error)}</div>`
          : ''
      }
    </div>
  `;
}

function renderBridgeView(p: BridgePlatform): string {
  const okCount = p.calls.filter((c) => c.ok !== false && c.status !== 'error').length;
  const errCount = p.calls.length - okCount;
  const autoStart = state.snap?.prefs.autoStart[p.id] ?? true;
  const revealed = !!state.revealUrl[p.id];
  const publicUrl = p.tunnel.connectorUrl || '';
  const url = publicUrl || p.endpoint;
  const displayUrl = revealed ? url : maskUrl(url);
  const settingsOpen = !!state.settingsOpen[p.id];
  const isRunning = p.status === 'running';
  const setupCollapsed = Boolean(state.setupCollapsed[p.id]);

  return `
    ${
      p.status === 'conflict' && p.portConflict
        ? `
      <div class="conflict-banner">
        <div>
          <strong>Port ${p.portConflict.port} Is Already In Use</strong>
          <p>${esc(p.portConflict.processName)} (PID ${p.portConflict.pid}) is currently listening on this port.</p>
        </div>
        ${
          p.portConflict.safeToTakeover
            ? `<button class="btn amber" data-action="takeover" data-id="${p.id}">Stop Previous Bridge &amp; Take Over</button>`
            : `<span class="mono">Stop the process manually for safety</span>`
        }
      </div>`
        : ''
    }

    <section class="card">
      <div class="plat-head">
        <div class="plat-title-group">
          <span class="lamp ${lampClass(p)}"></span>
          <div>
            <div class="plat-wordmark">${esc(p.label)} on Steroids</div>
            <div class="plat-meta-row">
              <span>${statusLabel(p)}</span>
              <span>•</span>
              <span class="mono">127.0.0.1:${p.port}</span>
              <span>•</span>
              <span>${p.toolCount} tools (${p.transportMode})</span>
              ${p.tunnel.detail ? `<span>• ${esc(p.tunnel.detail)}</span>` : ''}
              ${p.lastError ? `<span style="color:var(--red)">• ${esc(p.lastError)}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="plat-actions">
          <label class="autostart-toggle">
            <input type="checkbox" data-autostart="${p.id}" ${autoStart ? 'checked' : ''} />
            Auto start
          </label>
          ${
            isRunning
              ? `<button class="btn danger" data-action="stop" data-id="${p.id}">Stop</button>
                 <button class="btn" data-action="restart" data-id="${p.id}">Restart</button>`
              : `<button class="btn green" data-action="start" data-id="${p.id}">Start</button>`
          }
          <button class="btn" data-action="toggle-settings" data-id="${p.id}">
            ${settingsOpen ? 'Hide Settings' : 'Settings'}
          </button>
          <button class="btn amber" data-action="open-guide" data-guide-id="${p.id}">How to Connect</button>
          <button class="btn" data-open-url="${PLATFORM_CONNECTOR_URLS[p.id]}">Open ${esc(p.label)} ↗</button>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-box">
          <small>MCP Port</small>
          <div class="stat-val">${flapsHtml(String(p.port), isRunning ? 'amber' : '')}</div>
          <div class="stat-sub">${
            p.tunnel.status === 'up'
              ? p.tunnel.kind === 'cloudflared'
                ? 'Quick Tunnel Active'
                : 'Permanent Relay Active'
              : 'Relay: ' + (p.tunnel.status || 'off')
          }</div>
        </div>
        <div class="stat-box">
          <small>Calls OK</small>
          <div class="stat-val">${flapsHtml(String(okCount).padStart(3, '0'), 'green')}</div>
          <div class="stat-sub">${p.calls.length} total recorded</div>
        </div>
        <div class="stat-box">
          <small>Errors</small>
          <div class="stat-val">${flapsHtml(String(errCount).padStart(3, '0'), errCount > 0 ? 'red' : '')}</div>
          <div class="stat-sub">${p.sessions > 0 ? `${p.sessions} active session(s)` : 'Stateless / Ready'}</div>
        </div>
        <div class="stat-box">
          <small>Last Client</small>
          <div class="stat-val" style="font-family:var(--board);font-size:22px;letter-spacing:.04em;">
            ${esc(p.lastClient?.name || 'WAITING')}
          </div>
          <div class="stat-sub">Last seen: ${shortTime(p.lastSeen)}</div>
        </div>
      </div>

      <div class="url-row">
        <div class="url-box" title="Connector URL">${esc(displayUrl || 'Connector URL not ready')}</div>
        <button class="btn sm" data-action="toggle-reveal" data-id="${p.id}">${revealed ? 'Hide' : 'Show'}</button>
        <button class="btn sm amber" data-action="copy-url" data-url="${esc(url)}">Copy URL</button>
      </div>

      ${renderRelaySetupBar(
        p.id,
        p.tunnel.relayConfigured,
        p.tunnel.status === 'up' && p.tunnel.kind === 'relay',
        p.tunnel.kind,
        p.tunnel.cloudflaredAvailable,
        p.relaySetup,
        isRunning
      )}

      ${
        settingsOpen
          ? `
        <form class="settings-grid" data-settings-form="${p.id}">
          <div class="field">
            <label>Tunnel Mode</label>
            <select name="tunnel">
              ${['auto', 'relay', 'cloudflared', 'manual', 'none']
                .map((m) => `<option value="${m}" ${p.settings.tunnel === m ? 'selected' : ''}>${m}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field">
            <label>Permanent Relay URL</label>
            <input name="relayUrl" value="${esc(p.settings.relayUrl)}" placeholder="https://...workers.dev" />
          </div>
          <div class="field">
            <label>Manual Public URL</label>
            <input name="publicUrl" value="${esc(p.settings.publicUrl)}" placeholder="Optional" />
          </div>
          <div class="field">
            <label>Exec Timeout (ms)</label>
            <input name="execTimeoutMs" type="number" value="${p.settings.execTimeoutMs}" />
          </div>
          <div class="field" style="justify-content:flex-end;flex-direction:row;align-items:flex-end;gap:8px;">
            <button type="submit" class="btn amber">Save</button>
            ${
              state.confirmRotate[p.id]
                ? `<button type="button" class="btn danger" data-action="rotate-confirm" data-id="${p.id}">Confirm Rotate</button>`
                : `<button type="button" class="btn danger" data-action="rotate-ask" data-id="${p.id}">Rotate Secret</button>`
            }
          </div>
        </form>`
          : ''
      }
    </section>

    ${renderInlineSetup(p.id, state.snap!, setupCollapsed)}
    ${renderCallsBoard(p.calls, p.id)}
  `;
}

function renderAiStudioView(): string {
  const ai = state.snap!.platforms.aistudio;
  const cgt = state.snap!.platforms.chatgpt;
  const revealed = !!state.revealUrl.aistudio;
  const displayUrl = revealed ? ai.connectorUrl : ai.maskedUrl;
  const setupCollapsed = Boolean(state.setupCollapsed.aistudio);

  return `
    <section class="card">
      <div class="plat-head">
        <div class="plat-title-group">
          <span class="lamp ${lampClass(cgt)}"></span>
          <div>
            <div class="plat-wordmark">AI Studio on Steroids</div>
            <div class="plat-meta-row">
              <span>Shares ChatGPT bridge (127.0.0.1:${ai.port})</span>
              <span>•</span>
              <span>No local Vite (:3000) needed</span>
              <span>•</span>
              <span>Relay: ${ai.relayActive ? 'CONNECTED' : ai.relayConfigured ? 'CONFIGURED' : 'NONE'}</span>
            </div>
          </div>
        </div>
        <div class="plat-actions">
          ${
            cgt.status !== 'running'
              ? `<button class="btn green" data-action="start" data-id="chatgpt">Start ChatGPT Bridge</button>`
              : ''
          }
          <button class="btn amber" data-action="open-guide" data-guide-id="aistudio">How to Connect</button>
          <button class="btn" data-open-url="${PLATFORM_CONNECTOR_URLS.aistudio}">Open AI Studio ↗</button>
        </div>
      </div>

      <div class="url-row">
        <div class="url-box">${esc(displayUrl || 'No permanent relay configured yet — click Get Permanent Address below')}</div>
        <button class="btn sm" data-action="toggle-reveal" data-id="aistudio">${revealed ? 'Hide' : 'Show'}</button>
        <button class="btn sm amber" data-action="copy-url" data-url="${esc(ai.connectorUrl)}">Copy URL</button>
      </div>

      ${renderRelaySetupBar(
        'aistudio',
        ai.relayConfigured,
        ai.relayActive,
        cgt.tunnel.kind,
        cgt.tunnel.cloudflaredAvailable,
        ai.relaySetup || cgt.relaySetup,
        false
      )}
    </section>

    ${renderInlineSetup('aistudio', state.snap!, setupCollapsed)}

    <div class="ai-actions-grid">
      <section class="card action-card">
        <h3>1. Ping PC (Live Bridge Check)</h3>
        <p>Sends a live <span class="mono">cgt_ping</span> request to <span class="mono">127.0.0.1:${ai.port}</span> and measures round trip latency.</p>
        <div style="display:flex;gap:8px;align-items:center;">
          <button class="btn amber" data-action="aistudio-ping">Run Ping PC</button>
          ${
            ai.lastPing
              ? flapsHtml(ai.lastPing.ok ? `${ai.lastPing.ms} MS` : 'ERR', ai.lastPing.ok ? 'green' : 'red')
              : ''
          }
        </div>
        ${
          ai.lastPing
            ? `<div class="result-box ${ai.lastPing.ok ? 'ok' : 'err'}">
                ${
                  ai.lastPing.ok
                    ? `OK • ${esc(ai.lastPing.machine)} • ${esc(ai.lastPing.platform)} • ${shortTime(ai.lastPing.at)}`
                    : `ERROR: ${esc(ai.lastPing.error)}`
                }
               </div>`
            : ''
        }
      </section>

      <section class="card action-card">
        <h3>2. Sync Config &amp; Build Upload ZIP</h3>
        <p>Writes your relay URL into <span class="mono">pc-config.ts</span> and packages a clean <span class="mono">upload-to-studio.zip</span> ready for Google AI Studio Build.</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <button class="btn amber" data-action="aistudio-zip" ${ai.busy ? 'disabled' : ''}>
            ${ai.busy ? 'Building ZIP...' : 'Sync & Upload ZIP'}
          </button>
          ${
            ai.lastZip?.ok && ai.lastZip.zipPath
              ? `<button class="btn" data-reveal="${esc(ai.lastZip.zipPath)}">Show in Folder</button>`
              : ''
          }
        </div>
        ${
          ai.lastZip
            ? `<div class="result-box ${ai.lastZip.ok ? 'ok' : 'err'}">
                ${
                  ai.lastZip.ok
                    ? `READY (${((ai.lastZip.bytes || 0) / 1024).toFixed(1)} KB) • ${esc(ai.lastZip.zipPath)}`
                    : `ERROR: ${esc(ai.lastZip.error)}`
                }
               </div>`
            : ''
        }
      </section>
    </div>

    ${renderCallsBoard(cgt.calls)}
  `;
}

function render() {
  const root = document.getElementById('app')!;
  if (!state.snap) {
    root.innerHTML = `
      <div class="shell">
        <header class="tab-rail">
          <div class="brand-mark"><span class="brand-dot"></span>AI STEROIDS</div>
        </header>
        <main class="main" style="align-items:center;justify-content:center;">
          <div class="empty-state">Starting bridge engine...</div>
        </main>
      </div>`;
    return;
  }

  const prevMainScroll = document.querySelector('.main')?.scrollTop ?? 0;
  const prevGuideScroll = document.getElementById('guide-body')?.scrollTop ?? 0;

  const { claude, chatgpt, perplexity } = state.snap.platforms;
  const anyRunning = [claude, chatgpt, perplexity].some((p) => p.status === 'running');
  const tabs: Array<{ id: TabId; label: string; key: string; lamp: string }> = [
    { id: 'claude', label: 'Claude', key: '1', lamp: lampClass(claude) },
    { id: 'chatgpt', label: 'ChatGPT', key: '2', lamp: lampClass(chatgpt) },
    { id: 'perplexity', label: 'Perplexity', key: '3', lamp: lampClass(perplexity) },
    { id: 'aistudio', label: 'AI Studio', key: '4', lamp: lampClass(chatgpt) },
  ];

  let bodyHtml = '';
  if (state.tab === 'claude') bodyHtml = renderBridgeView(claude);
  else if (state.tab === 'chatgpt') bodyHtml = renderBridgeView(chatgpt);
  else if (state.tab === 'perplexity') bodyHtml = renderBridgeView(perplexity);
  else bodyHtml = renderAiStudioView();

  const activeEl = document.activeElement as HTMLInputElement | null;
  const preserveSearchFocus = activeEl && activeEl.id === 'call-search';
  const selStart = preserveSearchFocus ? activeEl.selectionStart : null;

  root.innerHTML = `
    <div class="shell">
      <header class="tab-rail">
        <div class="brand-mark"><span class="brand-dot"></span>AI STEROIDS</div>
        <nav class="tabs" role="tablist">
          ${tabs
            .map(
              (t) => `
            <button class="tab-btn ${state.tab === t.id ? 'active' : ''} ${state.pulsedTabs.has(t.id) ? 'pulse' : ''}" data-tab="${t.id}" role="tab">
              <span class="lamp ${t.lamp}"></span>
              <span>${t.label}</span>
              <span class="kbd">${t.key}</span>
            </button>`
            )
            .join('')}
        </nav>
        <div class="rail-right">
          <div class="clock" id="live-clock">${flapsHtml(clockStr(), 'amber')}</div>
          <button class="btn sm ${anyRunning ? 'danger' : 'green'}" data-action="${anyRunning ? 'stop-all' : 'start-all'}">
            ${anyRunning ? 'Stop All' : 'Start All'}
          </button>
        </div>
      </header>
      <main class="main">${bodyHtml}</main>
      ${state.guideOpen ? renderGuideModal(state.guidePlatform, state.snap, state.revealUrl) : ''}
      ${state.toast ? `<div class="toast">${esc(state.toast)}</div>` : ''}
    </div>
  `;

  const mainEl = document.querySelector('.main');
  if (mainEl) mainEl.scrollTop = prevMainScroll;
  const guideBodyEl = document.getElementById('guide-body');
  if (guideBodyEl) guideBodyEl.scrollTop = prevGuideScroll;

  if (preserveSearchFocus) {
    const inp = document.getElementById('call-search') as HTMLInputElement | null;
    if (inp) {
      inp.focus();
      if (selStart != null) inp.setSelectionRange(selStart, selStart);
    }
  }
}

setInterval(() => {
  const el = document.getElementById('live-clock');
  if (el) el.innerHTML = flapsHtml(clockStr(), 'amber');
}, 1000);

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.guideOpen) {
    state.guideOpen = false;
    render();
    return;
  }
  if (!e.ctrlKey || e.altKey || e.metaKey) return;
  const map: Record<string, TabId> = { '1': 'claude', '2': 'chatgpt', '3': 'perplexity', '4': 'aistudio' };
  const next = map[e.key];
  if (next) {
    e.preventDefault();
    state.tab = next;
    render();
    engineCmd('prefs.update', { patch: { activeTab: next } }).catch(() => {});
  }
});

document.addEventListener('click', async (e) => {
  const target = e.target as HTMLElement;

  const tabBtn = target.closest<HTMLElement>('[data-tab]');
  if (tabBtn) {
    const next = normalizeTab(tabBtn.dataset.tab);
    state.tab = next;
    render();
    engineCmd('prefs.update', { patch: { activeTab: next } }).catch(() => {});
    return;
  }

  const filterBtn = target.closest<HTMLElement>('[data-filter-kind]');
  if (filterBtn) {
    state.filterKind = filterBtn.dataset.filterKind || 'all';
    render();
    return;
  }

  const openUrlEl = target.closest<HTMLElement>('[data-open-url]');
  if (openUrlEl?.dataset.openUrl) {
    openExternal(openUrlEl.dataset.openUrl).catch((err) => showToast('Failed to open link: ' + err));
    return;
  }

  const revealEl = target.closest<HTMLElement>('[data-reveal]');
  if (revealEl?.dataset.reveal) {
    revealFile(revealEl.dataset.reveal).catch((err) => showToast('Failed to open folder: ' + err));
    return;
  }

  const actionEl = target.closest<HTMLElement>('[data-action]');
  if (actionEl) {
    const action = actionEl.dataset.action!;
    if (action === 'guide-backdrop') {
      if (target === actionEl) {
        state.guideOpen = false;
        render();
      }
      return;
    }
    e.stopPropagation();
    const id = actionEl.dataset.id || '';
    try {
      if (action === 'open-guide') {
        const g = normalizeTab(actionEl.dataset.guideId || state.tab);
        state.guidePlatform = g;
        state.guideOpen = true;
        render();
      } else if (action === 'close-guide') {
        state.guideOpen = false;
        render();
      } else if (action === 'toggle-setup') {
        state.setupCollapsed[id] = actionEl.dataset.collapsed !== '1';
        render();
      } else if (action === 'start') {
        await engineCmd('platform.start', { id });
      } else if (action === 'stop') {
        await engineCmd('platform.stop', { id });
      } else if (action === 'restart') {
        await engineCmd('platform.restart', { id });
        showToast(`${id.toUpperCase()} restarted`);
      } else if (action === 'restart-tunnel') {
        await engineCmd('platform.restartTunnel', { id });
        showToast(`Restarting ${id.toUpperCase()} tunnel`);
      } else if (action === 'setup-relay') {
        await engineCmd('platform.setupRelay', { id });
        showToast('Cloudflare relay setup started');
      } else if (action === 'install-cloudflared') {
        await engineCmd('tunnel.installCloudflared');
        showToast('Downloading official cloudflared...');
      } else if (action === 'takeover') {
        const res = await engineCmd('platform.takeoverPort', { id });
        showToast(res?.message || 'Port taken over');
      } else if (action === 'start-all') {
        await engineCmd('engine.startAll');
        showToast('Starting all bridges');
      } else if (action === 'stop-all') {
        await engineCmd('engine.stopAll');
        showToast('All bridges stopped');
      } else if (action === 'toggle-settings') {
        state.settingsOpen[id] = !state.settingsOpen[id];
        state.confirmRotate[id] = false;
        render();
      } else if (action === 'toggle-reveal') {
        state.revealUrl[id] = !state.revealUrl[id];
        render();
      } else if (action === 'copy-url') {
        const url = actionEl.dataset.url || '';
        if (url) {
          await navigator.clipboard.writeText(url);
          showToast('Connector URL copied');
        }
      } else if (action === 'clear-calls') {
        await engineCmd('platform.clearCalls', { id });
        showToast('Call history cleared');
      } else if (action === 'rotate-ask') {
        state.confirmRotate[id] = true;
        render();
      } else if (action === 'rotate-confirm') {
        state.confirmRotate[id] = false;
        await engineCmd('platform.rotateSecret', { id });
        showToast('Secret rotated — paste the new URL into your AI client');
      } else if (action === 'aistudio-ping') {
        const res = await engineCmd('aistudio.ping');
        showToast(res?.ok ? `Ping OK (${res.ms} ms)` : `Ping failed: ${res?.error || ''}`);
      } else if (action === 'aistudio-zip') {
        const res = await engineCmd('aistudio.syncAndZip');
        showToast(res?.ok ? 'upload-to-studio.zip updated' : `Error: ${res?.error || ''}`);
      }
    } catch (err: any) {
      showToast('Error: ' + (err?.message || err));
    }
    return;
  }
});

document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'call-search') {
    state.search = t.value;
    render();
  }
});

document.addEventListener('change', async (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.autostart) {
    const id = t.dataset.autostart as 'claude' | 'chatgpt' | 'perplexity';
    await engineCmd('prefs.update', { patch: { autoStart: { [id]: t.checked } } });
    showToast(`${id.toUpperCase()} auto start ${t.checked ? 'enabled' : 'disabled'}`);
  }
});

document.addEventListener('submit', async (e) => {
  const form = (e.target as HTMLElement).closest<HTMLFormElement>('[data-settings-form]');
  if (!form) return;
  e.preventDefault();
  const id = form.dataset.settingsForm!;
  const fd = new FormData(form);
  try {
    await engineCmd('platform.updateSettings', {
      id,
      patch: {
        tunnel: String(fd.get('tunnel') || 'auto'),
        relayUrl: String(fd.get('relayUrl') || ''),
        publicUrl: String(fd.get('publicUrl') || ''),
        execTimeoutMs: Number(fd.get('execTimeoutMs') || 120000),
      },
    });
    state.settingsOpen[id] = false;
    showToast('Settings saved');
    render();
  } catch (err: any) {
    showToast('Settings error: ' + (err?.message || err));
  }
});

async function boot() {
  render();
  await subscribeEvents((ev) => {
    if (ev.event === 'state.snapshot') {
      state.snap = ev.data;
      state.tab = normalizeTab(ev.data?.prefs?.activeTab);
      render();
    } else if (ev.event === 'platform.status' && state.snap) {
      const id = ev.data?.id as keyof FullSnapshot['platforms'];
      if (id && state.snap.platforms[id]) {
        (state.snap.platforms as any)[id] = ev.data;
        render();
      }
    } else if (ev.event === 'cloudflared.install' && state.snap) {
      state.snap.cloudflaredInstall = ev.data;
      if (!ev.data?.busy && ev.data?.path) {
        showToast('cloudflared installed — starting quick tunnel');
      }
      render();
    } else if (ev.event === 'call.recorded' && state.snap) {
      const { platform, call } = ev.data || {};
      const p = (state.snap.platforms as any)[platform];
      if (p && Array.isArray(p.calls)) {
        p.calls.push(call);
        if (p.calls.length > 200) p.calls.shift();
        pulseTab(platform);
        render();
      }
    } else if (ev.event === 'prefs.updated' && state.snap) {
      state.snap.prefs = ev.data;
      render();
    }
  });

  for (let i = 0; i < 20; i++) {
    try {
      const snap = await engineCmd<FullSnapshot>('engine.getSnapshot');
      if (snap?.platforms) {
        state.snap = snap;
        state.tab = normalizeTab(snap.prefs?.activeTab);
        render();
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
}

boot();
