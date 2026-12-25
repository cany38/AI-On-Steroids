import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';

export interface CallEntry {
  platform: 'claude' | 'chatgpt' | 'perplexity';
  t: string;
  tool: string;
  kind?: string;
  target?: string;
  ok?: boolean;
  status?: string;
  ms?: number;
  error?: string;
}

export interface PortConflict {
  port: number;
  pid: number;
  processName: string;
  safeToTakeover: boolean;
}

export interface TunnelState {
  kind: string | null;
  status: string;
  url: string;
  error: string;
  detail: string;
  stable: boolean;
  connectorUrl: string;
  relayConfigured: boolean;
  cloudflaredAvailable: boolean;
}

export interface RelaySetupState {
  step: 'idle' | 'checking' | 'login' | 'deploying' | 'done' | 'error';
  message: string;
  loginUrl: string;
  url: string;
  error: string;
}

export interface CloudflaredInstallState {
  busy: boolean;
  error: string;
  path: string;
}

export interface BridgePlatform {
  id: 'claude' | 'chatgpt' | 'perplexity';
  label: string;
  accent: string;
  status: 'stopped' | 'starting' | 'running' | 'conflict' | 'error';
  port: number;
  endpoint: string;
  localEndpoint: string;
  startedAt: string | null;
  lastError: string;
  portConflict: PortConflict | null;
  sessions: number;
  lastClient: { name: string; version?: string; at?: string } | null;
  lastSeen: string | null;
  toolCount: number;
  transportMode: 'stateful' | 'stateless';
  tunnel: TunnelState;
  relaySetup?: RelaySetupState;
  settings: {
    home: string;
    publicPort: number;
    tunnel: string;
    publicUrl: string;
    relayUrl: string;
    maxOutputBytes: number;
    execTimeoutMs: number;
    configFile: string;
    logFile: string;
  };
  calls: CallEntry[];
}

export interface AiStudioPlatform {
  id: 'aistudio';
  label: string;
  accent: string;
  status: 'stopped' | 'starting' | 'running' | 'conflict' | 'error';
  port: number;
  sharedWith: 'chatgpt';
  busy: boolean;
  baseDir: string;
  dirFound: boolean;
  connectorUrl: string;
  maskedUrl: string;
  relayConfigured: boolean;
  relayActive: boolean;
  relaySetup?: RelaySetupState;
  lastPing: {
    ok: boolean;
    ms: number;
    machine?: string;
    home?: string;
    platform?: string;
    error?: string;
    at: string;
  } | null;
  lastZip: {
    ok: boolean;
    zipPath?: string;
    bytes?: number;
    maskedUrl?: string;
    error?: string;
    updatedAt: string;
  } | null;
}

export interface Prefs {
  autoStart: {
    claude: boolean;
    chatgpt: boolean;
    perplexity: boolean;
  };
  activeTab: string;
  minimizeToTray: boolean;
  aiStudioAppDir: string;
}

export interface FullSnapshot {
  version: string;
  machine: string;
  home: string;
  pid: number;
  cloudflaredInstall?: CloudflaredInstallState;
  prefs: Prefs;
  platforms: {
    claude: BridgePlatform;
    chatgpt: BridgePlatform;
    perplexity: BridgePlatform;
    aistudio: AiStudioPlatform;
  };
}

export interface EngineEvent {
  type: 'event';
  event: string;
  data: any;
  ts: string;
}

export async function engineCmd<T = any>(cmd: string, args: Record<string, any> = {}): Promise<T> {
  return invoke<T>('engine_command', { cmd, args });
}

export async function subscribeEvents(handler: (ev: EngineEvent) => void): Promise<() => void> {
  return listen<EngineEvent>('steroids:event', (e) => {
    handler(e.payload);
  });
}

export async function openExternal(url: string): Promise<void> {
  await openUrl(url);
}

export async function revealFile(filePath: string): Promise<void> {
  await revealItemInDir(filePath);
}
