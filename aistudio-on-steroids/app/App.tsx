// AI Studio On Steroids â€” monitoring board.
//
// Exact visual and behavioral twin of Claude On Steroids, without the Cloudflare
// connector URL box. Shows every cgt_* tool call the AI Studio Build agent
// executes on the PC.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_CONNECTOR_URL, DEFAULT_ROOT } from './bridge/pc-bridge';

/* ------------------------------------------------------------------ types */

type Conn = 'connecting' | 'online' | 'offline';
type Kind = 'read' | 'write' | 'exec' | 'delete';
type FilterId = 'all' | 'read' | 'write' | 'exec' | 'err';
type RowStatus = 'running' | 'done' | 'error';

interface Row {
  id: string;
  ts: number;
  tool: string;
  args: Record<string, any>;
  status: RowStatus;
  ms?: number;
  result?: string;
  error?: string;
  fresh?: boolean;
  source: 'studio' | 'panel';
}

/* --------------------------------------------------------------- helpers */

const ALPH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const REDUCED =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const upper = (s: string) => String(s).toLocaleUpperCase('en');
const fmtClock = (ts: number) => new Date(ts).toLocaleTimeString('en-GB', { hour12: false });
const fmtDur = (ms?: number) =>
  ms == null ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;

function ago(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString('en-GB');
}

const KIND: Record<Kind, [string, string]> = {
  read: ['READ', 'Read'],
  write: ['WRITE', 'Write'],
  exec: ['CMD', 'Command'],
  delete: ['DEL', 'Delete'],
};

function kindOf(tool: string): Kind {
  if (tool === 'cgt_exec_command' || tool === 'exec_command') return 'exec';
  if (tool === 'cgt_delete_file' || tool === 'delete_file') return 'delete';
  if (/write|edit|copy|move|make_dir/.test(tool)) return 'write';
  return 'read';
}

const VERB: Record<string, string> = {
  cgt_ping: 'read machine info',
  machine_info: 'read machine info',
  cgt_list_dir: 'listed',
  list_dir: 'listed',
  cgt_read_file: 'read',
  read_file: 'read',
  cgt_search: 'searched',
  search: 'searched',
  cgt_write_file: 'wrote',
  write_file: 'wrote',
  cgt_edit_file: 'edited',
  edit_file: 'edited',
  cgt_delete_file: 'deleted',
  delete_file: 'deleted',
  cgt_exec_command: 'ran',
  exec_command: 'ran',
  cgt_copy_file: 'copied',
  cgt_move_file: 'moved',
  cgt_make_dir: 'made folder',
  cgt_list_sessions: 'listed sessions',
  cgt_session_log: 'read session',
  cgt_batch: 'batched',
};

function verbOf(row: Row): string {
  return VERB[row.tool] ?? row.tool.replace(/^cgt_/, '').replace(/_/g, ' ');
}

function targetOf(row: Row): string {
  const a = row.args ?? {};
  if (row.tool === 'cgt_ping' || row.tool === 'machine_info') return 'this computer';
  if (Array.isArray(a.calls)) return `${a.calls.length} calls`;
  const v = a.path ?? a.command ?? a.from ?? a.to ?? a.name ?? a.id;
  return v == null || v === '' ? '' : String(v);
}

function tilde(abs: string, home: string): string {
  if (!abs) return '';
  const h = (home || '').replace(/[\\/]+$/, '');
  if (h && abs.toLowerCase().startsWith(h.toLowerCase())) {
    return '~' + abs.slice(h.length).replace(/\\/g, '/');
  }
  return abs.replace(/^[A-Za-z]:\\Users\\[^\\]+/, '~').replace(/\\/g, '/');
}

function relParts(abs: string, home: string): string[] {
  if (!abs) return [];
  const h = (home || '').replace(/[\\/]+$/, '');
  const low = abs.toLowerCase();
  const hl = h.toLowerCase();
  if (h && (low === hl || low.startsWith(hl + '\\') || low.startsWith(hl + '/'))) {
    return ['~', ...abs.slice(h.length).split(/[\\/]+/).filter(Boolean)];
  }
  const m = abs.match(/^[A-Za-z]:\\Users\\[^\\]+(.*)$/);
  if (m) {
    return ['~', ...m[1].split(/[\\/]+/).filter(Boolean)];
  }
  return abs.split(/[\\/]+/).filter(Boolean);
}

function PathTarget({ row, home }: { row: Row; home: string }) {
  const a = row.args ?? {};
  const tgt = targetOf(row);

  if (row.tool === 'cgt_exec_command' || row.tool === 'exec_command') {
    return (
      <span className="tgt" title={tgt}>
        {tgt || 'shell command'}
      </span>
    );
  }
  if (row.tool === 'cgt_ping' || row.tool === 'machine_info') {
    return <span className="tgt">this computer</span>;
  }

  const query = a.query ? String(a.query) : '';
  const fullParts = relParts(tgt, home);
  const shortened =
    fullParts.length > 4
      ? [fullParts[0], '...', ...fullParts.slice(-2)]
      : fullParts;

  return (
    <span className="tgt" title={tgt}>
      {query && (
        <>
          <span className="q">{`"${query}"`}</span>
          {tgt && <span className="sep">in</span>}
        </>
      )}
      {shortened.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 && p !== '...' && shortened[i - 1] !== '...' && <span className="sep">/</span>}
          {p === '...' ? (
            <span className="sep">/.../</span>
          ) : i === shortened.length - 1 ? (
            <b>{p}</b>
          ) : (
            p
          )}
        </React.Fragment>
      ))}
      {!query && !shortened.length && 'â€”'}
    </span>
  );
}

/* ----------------------------------------------------- split-flap element */

function Flaps({
  value,
  cascade = false,
  className = '',
  dataK,
  title,
}: {
  value: string;
  cascade?: boolean;
  className?: string;
  dataK?: string;
  title?: string;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const prevText = useRef<string>('');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const chars = [...upper(value)];
    const cells = Array.from(el.children) as HTMLSpanElement[];

    while (cells.length < chars.length) {
      const c = document.createElement('span');
      el.appendChild(c);
      cells.push(c);
    }
    while (cells.length > chars.length) {
      const popped = cells.pop();
      popped?.remove();
    }

    const timers: number[] = [];
    const shouldCascade = cascade && prevText.current === '';
    prevText.current = value;

    chars.forEach((ch, i) => {
      const c = cells[i];
      const gap = ch === ' ';
      c.className = gap ? 'gap' : '';
      const had = c.textContent;
      if (had === ch && !shouldCascade) return;

      if (!shouldCascade || REDUCED || gap) {
        c.textContent = ch;
        if (had && had !== ch && !REDUCED && !gap) {
          c.classList.remove('flip');
          void c.offsetWidth;
          c.classList.add('flip');
        }
        return;
      }

      let n = 3 + i;
      const tick = () => {
        if (n-- <= 0) {
          c.textContent = ch;
          return;
        }
        c.textContent = ALPH[(Math.random() * ALPH.length) | 0];
        c.classList.remove('flip');
        void c.offsetWidth;
        c.classList.add('flip');
        timers.push(window.setTimeout(tick, 45));
      };
      tick();
    });

    el.setAttribute('aria-label', value);
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [value, cascade]);

  return (
    <span
      ref={ref}
      className={`flaps${className ? ` ${className}` : ''}`}
      data-k={dataK}
      title={title}
    />
  );
}

/* ------------------------------------------------------------------- app */

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'read', label: 'Reads' },
  { id: 'write', label: 'Writes' },
  { id: 'exec', label: 'Commands' },
  { id: 'err', label: 'Errors' },
];

export default function App() {
  const [conn, setConn] = useState<Conn>('connecting');
  const [machine, setMachine] = useState<string | null>(null);
  const [platform, setPlatform] = useState('');
  const [homeDir, setHomeDir] = useState('C:\\Users\\<user>');
  const [latency, setLatency] = useState<number | null>(null);
  const [connError, setConnError] = useState<string | null>(null);

  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<FilterId>('all');
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const [toast, setToast] = useState<{ msg: string; bad?: boolean } | null>(null);

  const rowMap = useRef<Map<string, Row>>(new Map());
  const seenIds = useRef<Set<string>>(new Set());
  const initialLoadDone = useRef(false);
  const pingSeq = useRef(0);
  const toastTimer = useRef<number | undefined>(undefined);
  const guideRef = useRef<HTMLDialogElement | null>(null);

  /* -- clock ------------------------------------------------------------- */
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const h = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(h);
  }, []);
  const clockText = now.toLocaleTimeString('en-GB', { hour12: false });

  /* -- board state ------------------------------------------------------- */
  const flush = useCallback(() => {
    setRows([...rowMap.current.values()].sort((a, b) => b.ts - a.ts).slice(0, 250));
  }, []);

  const showToast = useCallback((msg: string, bad?: boolean) => {
    setToast({ msg, bad });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  /* -- feed 1: the Studio agent's calls (Vite plugin log) ---------------- */
  const ingest = useCallback(
    (log: any[]) => {
      let changed = false;
      const isFirstBatch = !initialLoadDone.current;

      for (const e of log) {
        if (!e || e.id == null) continue;

        // If an older plugin entry is a raw batch without sub-entries, expand it
        if (Array.isArray(e.calls) && !e.tool) {
          e.calls.forEach((c: any, idx: number) => {
            if (!c || !c.tool) return;
            const subId = `studio-${e.id}-${idx + 1}`;
            const prev = rowMap.current.get(subId);
            const ts = (Date.parse(e.ts) || prev?.ts || Date.now()) + idx;
            const status: RowStatus =
              e.phase === 'received' ? 'running' : e.phase === 'error' || e.ok === false ? 'error' : 'done';
            const isFresh = !isFirstBatch && !seenIds.current.has(subId);
            seenIds.current.add(subId);
            const next: Row = {
              id: subId,
              ts,
              tool: c.tool,
              args: c.args ?? {},
              status,
              source: 'studio',
              ms: typeof e.durationMs === 'number' ? Math.round(e.durationMs / e.calls.length) : undefined,
              error: e.ok === false ? String(e.error ?? 'tool reported ok:false') : undefined,
              fresh: isFresh,
            };
            if (!prev || prev.status !== next.status || prev.ms !== next.ms) {
              rowMap.current.set(subId, next);
              changed = true;
            }
          });
          continue;
        }

        const id = `studio-${e.id}`;
        const prev = rowMap.current.get(id);
        const ts = Date.parse(e.ts) || prev?.ts || Date.now();
        const tool = e.tool ?? 'cgt_batch';
        const args = e.args ?? {};
        const isFresh = !isFirstBatch && !seenIds.current.has(id);
        seenIds.current.add(id);

        if (e.phase === 'received') {
          if (!prev) {
            rowMap.current.set(id, {
              id,
              ts,
              tool,
              args,
              status: 'running',
              source: 'studio',
              fresh: isFresh,
            });
            changed = true;
          }
          continue;
        }

        const status: RowStatus = e.phase === 'error' || e.ok === false ? 'error' : 'done';
        const next: Row = {
          id,
          ts,
          tool,
          args,
          status,
          source: 'studio',
          ms: typeof e.durationMs === 'number' ? e.durationMs : undefined,
          result: typeof e.result === 'string' ? e.result : prev?.result,
          error: e.ok === false ? String(e.error ?? 'tool reported ok:false') : undefined,
          fresh: prev?.fresh ?? isFresh,
        };
        if (!prev || prev.status !== next.status || prev.ms !== next.ms || prev.result !== next.result) {
          rowMap.current.set(id, next);
          changed = true;
        }
      }

      initialLoadDone.current = true;
      if (changed) flush();
    },
    [flush],
  );

  useEffect(() => {
    let alive = true;
    const pull = async () => {
      try {
        const res = await fetch('/api/pc-bridge-state', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (alive) ingest(Array.isArray(data?.log) ? data.log : []);
      } catch {
        // Static host fallback: stay quiet.
      }
    };
    pull();
    const h = setInterval(pull, 1200);
    return () => {
      alive = false;
      clearInterval(h);
    };
  }, [ingest]);

  /* -- feed 2: heartbeat / manual ping ----------------------------------- */
  const ping = useCallback(
    async (logRow: boolean) => {
      setConn((prev) => (prev === 'online' ? 'online' : 'connecting'));
      setConnError(null);
      const t0 = performance.now();
      try {
        const res = await fetch('/api/pc-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tool: 'cgt_ping',
            args: {},
            connectorUrl: DEFAULT_CONNECTOR_URL,
            silent: !logRow,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || `HTTP ${res.status}`);
        }
        const info = data.result ?? {};
        const ms = Math.round(performance.now() - t0);
        setConn('online');
        setLatency(ms);
        setMachine(info?.machine ?? 'Local PC');
        setPlatform(info?.platform ?? 'win32/x64');
        if (info?.home) setHomeDir(info.home);
        if (logRow) {
          showToast(`Connected to ${info?.machine ?? 'PC'} (${ms} ms)`);
        }
      } catch (e: any) {
        const ms = Math.round(performance.now() - t0);
        const msg = String(e?.message ?? e);
        setConn('offline');
        setLatency(null);
        setConnError(msg);
        if (logRow) {
          const id = `panel-${++pingSeq.current}`;
          rowMap.current.set(id, {
            id,
            ts: Date.now(),
            tool: 'cgt_ping',
            args: {},
            status: 'error',
            ms,
            error: msg,
            fresh: true,
            source: 'panel',
          });
          flush();
          showToast(`Cannot reach PC: ${msg}`, true);
        }
      }
    },
    [flush, showToast],
  );

  useEffect(() => {
    ping(false);
    const h = setInterval(() => ping(false), 30000);
    return () => clearInterval(h);
  }, [ping]);

  /* -- derived ----------------------------------------------------------- */
  const counts = useMemo(() => {
    const day = new Date().toDateString();
    let today = 0;
    let done = 0;
    let err = 0;
    for (const r of rows) {
      if (new Date(r.ts).toDateString() === day) {
        today++;
        if (r.status === 'done') done++;
        if (r.status === 'error') err++;
      }
    }
    return { today, done, err };
  }, [rows]);

  const shown = useMemo(() => {
    return rows.filter((r) => {
      const k = kindOf(r.tool);
      if (filter === 'all') return true;
      if (filter === 'err') return r.status === 'error';
      if (filter === 'write') return k === 'write' || k === 'delete';
      return k === filter;
    });
  }, [rows, filter]);

  const lastCallAt = rows.length > 0 ? rows[0].ts : null;
  const hasCalls = rows.length > 0;

  // Top bar state â€” matches Claude On Steroids
  let connState = 'Connecting';
  let connMeta = '';
  let lamp: 'on' | 'wait' | 'bad' = 'wait';
  if (conn === 'online' && hasCalls) {
    connState = 'AI Studio connected';
    lamp = 'on';
  } else if (conn === 'online') {
    connState = 'waiting for AI Studio';
    lamp = 'wait';
  } else if (conn === 'offline') {
    connState = 'Bridge error';
    connMeta = String(connError || '').slice(0, 90);
    lamp = 'bad';
  }

  const toggleRow = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearBoard = () => {
    rowMap.current.clear();
    setOpenIds(new Set());
    flush();
    showToast('Activity board cleared');
  };

  const openGuide = () => {
    const dlg = guideRef.current;
    if (dlg && !dlg.open) dlg.showModal();
  };

  const closeGuide = () => {
    const dlg = guideRef.current;
    if (dlg && dlg.open) dlg.close();
  };

  /* -- render ------------------------------------------------------------ */
  return (
    <div id="app">
      <header className="top" id="top">
        <div className="wordmark">AI Studio On Steroids</div>

        <div className="clock" aria-hidden="true">
          <Flaps value={clockText} />
        </div>

        <div className="conn" aria-live="polite">
          <span className="state">
            <span className={`lamp ${lamp}`} id="lamp" />
            <span id="connState">{connState}</span>
          </span>
          <span className="meta" id="connMeta">
            {connMeta}
          </span>
          <button type="button" className="guide-btn" id="guideBtn" onClick={openGuide}>
            How to connect
          </button>
        </div>

        <div className="counts" aria-label="Today's totals">
          <div data-tone="all">
            <Flaps value={String(counts.today).padStart(3, '0')} />
            <small>Calls today</small>
          </div>
          <div data-tone="ok">
            <Flaps value={String(counts.done).padStart(3, '0')} />
            <small>Done</small>
          </div>
          <div data-tone="no">
            <Flaps value={String(counts.err).padStart(2, '0')} />
            <small>Errors</small>
          </div>
        </div>
      </header>

      <div className="wrap">
        <main className="main">
          <section className="setup" id="setup" hidden={conn === 'online' && hasCalls} aria-labelledby="setupH">
            <h2 id="setupH">Connect AI Studio</h2>
            <ol>
              <li>
                <span className="n">1</span>
                <b>Start the local bridge</b>
                <span className="chip" data-tone={conn === 'online' ? 'ok' : 'wait'}>
                  {conn === 'online' ? 'Done' : 'Next'}
                </span>
                <p>
                  {conn === 'online'
                    ? `Open on ${machine ?? 'Local PC'} (127.0.0.1:8877)`
                    : connError || 'Run start.bat or node bridge/mcp-http.mjs on your PC.'}
                </p>
              </li>
              <li>
                <span className="n">2</span>
                <b>Open the project in AI Studio</b>
                <span className="chip" data-tone={conn === 'online' ? 'ok' : undefined}>
                  {conn === 'online' ? 'Done' : 'Waiting'}
                </span>
                <p>
                  The Build agent writes <code>pc-request.json</code>; the Vite plugin executes the tool on your PC and
                  writes <code>pc-response.json</code>.
                </p>
              </li>
              <li>
                <span className="n">3</span>
                <b>Try it in a chat</b>
                <span
                  className="chip"
                  data-tone={hasCalls ? 'ok' : conn === 'online' ? 'wait' : undefined}
                >
                  {hasCalls ? 'Done' : conn === 'online' ? 'Next' : 'Waiting'}
                </span>
                <p>
                  Ask the AI Studio agent to run <code>cgt_ping</code> or inspect a folder. This step completes on its
                  own once the first call arrives.
                </p>
              </li>
            </ol>
          </section>

          <section aria-labelledby="boardH">
            <div className="head">
              <h2 id="boardH">Activity</h2>
              <div className="filters" role="group" aria-label="Filter activity">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    data-f={f.id}
                    aria-pressed={filter === f.id}
                    onClick={() => setFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <table className="board">
              <colgroup>
                <col className="c-time" />
                <col className="c-kind" />
                <col className="c-verb" />
                <col />
                <col className="c-st" />
                <col className="c-ms" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col" className="kind">
                    Kind
                  </th>
                  <th scope="col" className="verb">
                    Action
                  </th>
                  <th scope="col">Target</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="ms">
                    Ms
                  </th>
                </tr>
              </thead>
              <tbody id="board">
                {!shown.length ? (
                  <tr className="empty">
                    <td colSpan={6}>
                      <b>{rows.length ? 'Nothing under this filter' : 'No activity yet'}</b>
                      <span>
                        {rows.length
                          ? 'Pick another filter.'
                          : 'Ask the AI Studio agent for something in chat. Everything it does on this computer lands here as a row.'}
                      </span>
                    </td>
                  </tr>
                ) : (
                  shown.map((row, idx) => {
                    const kind = kindOf(row.tool);
                    const isOpen = openIds.has(row.id);
                    const stText =
                      row.status === 'error' ? 'Error' : row.status === 'running' ? 'Running' : 'Done';
                    const stTone =
                      row.status === 'error' ? 'bad' : row.status === 'running' ? 'wait' : 'ok';
                    const tgt = targetOf(row);
                    const cwd = row.args?.cwd ? String(row.args.cwd) : '';
                    const query = row.args?.query ? String(row.args.query) : '';
                    const detailText =
                      row.error ||
                      row.result ||
                      (Object.keys(row.args ?? {}).length ? JSON.stringify(row.args, null, 2) : '');

                    return (
                      <React.Fragment key={row.id}>
                        <tr
                          className="row"
                          tabIndex={0}
                          aria-expanded={isOpen}
                          style={
                            !REDUCED
                              ? { animation: `rowIn .3s var(--ease) ${Math.min(idx, 12) * 16}ms both` }
                              : undefined
                          }
                          onClick={() => toggleRow(row.id)}
                          onKeyDown={(ev) => {
                            if (ev.key === 'Enter' || ev.key === ' ') {
                              ev.preventDefault();
                              toggleRow(row.id);
                            }
                          }}
                        >
                          <td className="time">
                            <Flaps value={fmtClock(row.ts)} cascade={row.fresh} />
                          </td>
                          <td className="kind">
                            <Flaps
                              value={KIND[kind][0]}
                              cascade={row.fresh}
                              className="kind-k"
                              dataK={kind}
                              title={KIND[kind][1]}
                            />
                          </td>
                          <td className="verb">{verbOf(row)}</td>
                          <td className="what">
                            <span className="verb-m">{verbOf(row)}</span>
                            <PathTarget row={row} home={homeDir} />
                          </td>
                          <td className="st">
                            <span className="st-c" data-tone={stTone}>
                              {stText}
                              <span className="dot" />
                            </span>
                          </td>
                          <td className="ms">{fmtDur(row.ms)}</td>
                        </tr>

                        {isOpen && (
                          <tr className="more">
                            <td colSpan={6}>
                              <div className="more-in">
                                {tgt && (
                                  <>
                                    <span className="lbl">
                                      {row.tool === 'cgt_exec_command' ? 'command' : 'target'}
                                    </span>
                                    <span className="val">{tgt}</span>
                                  </>
                                )}
                                {query && (
                                  <>
                                    <span className="lbl">query</span>
                                    <span className="val">{query}</span>
                                  </>
                                )}
                                {cwd && (
                                  <>
                                    <span className="lbl">folder</span>
                                    <span className="val">{cwd}</span>
                                  </>
                                )}
                                {detailText && (
                                  <>
                                    <span className="lbl">{row.status === 'error' ? 'error' : 'result'}</span>
                                    <span className={`val${row.status === 'error' ? ' err' : ''}`}>
                                      {detailText}
                                    </span>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </section>
        </main>

        <aside className="side">
          <section className="blk" aria-labelledby="cH">
            <h2 id="cH">Connection</h2>
            <dl className="kv">
              <dt>Server</dt>
              <dd id="kSrv">running | MCP 8877 | panel 3000</dd>
              <dt>Tunnel</dt>
              <dd id="kTun">
                {conn === 'online' ? (
                  <>
                    <span className="chip" data-tone="ok">
                      Open
                    </span>
                    {` | ${machine ?? 'Local PC'}${platform ? ` | ${platform}` : ''}${
                      latency != null ? ` (${latency} ms)` : ''
                    }`}
                  </>
                ) : conn === 'connecting' ? (
                  <>
                    <span className="chip" data-tone="wait">
                      Opening
                    </span>
                    {' | reaching PCâ€¦'}
                  </>
                ) : (
                  <>
                    <span className="chip" data-tone="bad">
                      Error
                    </span>
                    {connError ? ` | ${connError}` : ''}
                  </>
                )}
              </dd>
              <dt>AI Studio</dt>
              <dd id="kCli">
                {lastCallAt ? (
                  <>
                    <span className="chip" data-tone="ok">
                      Connected
                    </span>
                    {` | cgt_ bridge | ${ago(lastCallAt)}`}
                  </>
                ) : (
                  <>
                    <span className="chip">Not connected</span>
                    {' | waiting for the first call'}
                  </>
                )}
              </dd>
            </dl>
            <div className="acts-side">
              <a href="https://aistudio.google.com/" target="_blank" rel="noopener noreferrer">
                Open Google AI Studio
              </a>
              <button type="button" className="linkbtn" onClick={() => ping(true)}>
                Ping PC
              </button>
              <button type="button" className="linkbtn" onClick={clearBoard}>
                Clear activity
              </button>
            </div>
            {connError && (
              <p className="warn err" id="tunErr">
                {connError}
              </p>
            )}
            <p className="warn">
              Every call from AI Studio runs right away on this computer with your user rights. Watch the Activity
              board.
            </p>
          </section>

          <p className="files" id="files">
            Root <code>{tilde(DEFAULT_ROOT, homeDir)}</code> | request <code>pc-request.json</code> | response{' '}
            <code>pc-response.json</code>
          </p>
        </aside>
      </div>

      <div
        className={`toast${toast ? ' on' : ''}${toast?.bad ? ' bad' : ''}`}
        id="toast"
        role="status"
        aria-live="polite"
      >
        {toast?.msg ?? ''}
      </div>

      <dialog
        ref={guideRef}
        className="guide"
        id="guide"
        aria-labelledby="guideH"
        onClick={(e) => {
          if (e.target === guideRef.current) closeGuide();
        }}
      >
        <div className="guide-head">
          <h2 id="guideH">How to connect AI Studio</h2>
          <button type="button" className="guide-x" id="guideClose" aria-label="Close the guide" onClick={closeGuide}>
            x
          </button>
        </div>
        <p className="guide-lead">
          About a minute, once. After that this panel only shows what AI Studio does on this computer.
        </p>

        <ol className="gsteps">
          <li id="g1" className={conn === 'online' ? 'done' : ''}>
            <h3>Start the local bridge on your PC</h3>
            <p>
              Run <code>start.bat</code> in <code>aistudio-on-steroids</code> (or{' '}
              <code>node bridge/mcp-http.mjs</code> in <code>chatgpt-on-steroids/app</code>) so the local MCP server is
              listening on <code>127.0.0.1:8877</code>.
            </p>
          </li>
          <li id="g2" className={conn === 'online' ? 'done' : ''}>
            <h3>Open the project in Google AI Studio</h3>
            <ol className="gsub">
              <li>
                Open the project in <b>Google AI Studio Build</b>.
              </li>
              <li>
                The Vite bridge plugin watches <code>pc-request.json</code> and forwards every tool call to your PC.
              </li>
              <li>
                No manual URL copy-paste or API key is required â€” the bridge config is already bundled.
              </li>
            </ol>
          </li>
          <li id="g3" className={hasCalls ? 'done' : ''}>
            <h3>Try it in a chat</h3>
            <p>
              Ask the Build agent in AI Studio to <i>run cgt_ping</i> or list your workspace folder. When the call
              arrives, the top of this panel turns to <b>AI Studio connected</b>.
            </p>
          </li>
          <li id="g4" className={hasCalls ? 'done' : ''}>
            <h3>Day to day</h3>
            <ul className="gsub">
              <li>Keep the local bridge console window open: closing it stops the connection to your PC.</li>
              <li>
                Reads, writes, deletes and shell commands run right away under your user account. Each call lands under{' '}
                <b>Activity</b>.
              </li>
            </ul>
          </li>
          <li id="g5">
            <h3>If something is off</h3>
            <ul className="gsub">
              <li>
                <b>Top bar says Bridge error:</b> the local MCP server on port <code>8877</code> is not running. Start
                it with <code>start.bat</code>.
              </li>
              <li>
                <b>pc-response.json does not update:</b> make sure the Vite dev server is running so the bridge watcher
                is active.
              </li>
            </ul>
          </li>
        </ol>
      </dialog>
    </div>
  );
}


