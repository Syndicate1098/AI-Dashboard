import fs from "fs";
import path from "path";
import { WebSocket } from "ws";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 5899;
const RECONNECT_MS = 3000;

const APP_KEY_FILE = path.join(__dirname, "..", ".teamspeak-apikey.json");
const APP_IDENTIFIER = "com.aidashboard.teamspeak";
const APP_VERSION = "1.0.0";
const APP_NAME = "AI Dashboard";
const APP_DESCRIPTION = "Second-monitor dashboard TeamSpeak panel";

export class TeamSpeakError extends Error {
  id: number;

  constructor(message: string, id: number) {
    super(message);
    this.id = id;
  }
}

// TeamSpeak 6 replaced the classic ClientQuery TCP plugin with "Remote Apps",
// a WebSocket API on a different port. Connecting apps aren't handed a
// static API key from a settings screen - instead the first auth request
// triggers an in-client approval popup, and the server grants an API key in
// its response that we cache here so future connects skip the popup.
function loadSavedApiKey(): string {
  try {
    return JSON.parse(fs.readFileSync(APP_KEY_FILE, "utf8")).apiKey || "";
  } catch {
    return "";
  }
}

function saveApiKey(apiKey: string): void {
  fs.writeFileSync(APP_KEY_FILE, JSON.stringify({ apiKey }), "utf8");
}

export interface TeamSpeakChannel {
  cid: string;
  name: string;
  parentId: string;
}

interface RemoteAppsChannel {
  id: string;
  parentId: string;
  properties?: { name?: string };
}

interface RemoteAppsChannelInfo {
  rootChannels?: RemoteAppsChannel[];
  subChannels?: Record<string, RemoteAppsChannel[]>;
}

// Flattens the { rootChannels, subChannels: { [parentId]: Channel[] } } tree
// the Remote Apps API returns into a flat list for the UI.
function flattenChannels(channelInfo?: RemoteAppsChannelInfo): TeamSpeakChannel[] {
  if (!channelInfo) return [];
  const out: TeamSpeakChannel[] = [];
  const walk = (channels?: RemoteAppsChannel[]) => {
    for (const ch of channels || []) {
      out.push({ cid: ch.id, name: ch.properties?.name ?? ch.id, parentId: ch.parentId });
      walk(channelInfo.subChannels?.[ch.id]);
    }
  };
  walk(channelInfo.rootChannels);
  return out;
}

interface RemoteAppsClientProperties {
  inputMuted?: number;
  outputMuted?: number;
  [key: string]: unknown;
}

interface RemoteAppsClientInfo {
  id: number;
  channelId: string;
  properties: RemoteAppsClientProperties;
}

interface RemoteAppsConnection {
  id: number;
  clientId: number;
  channelInfos: RemoteAppsChannelInfo;
  clientInfos: RemoteAppsClientInfo[];
}

interface RemoteAppsAuthPayload {
  apiKey?: string;
  currentConnectionId?: number;
  connections?: RemoteAppsConnection[];
}

interface RemoteAppsMessage {
  type: string;
  status?: { code: number; message?: string };
  payload?: Record<string, unknown>;
}

export interface TeamSpeakClientOptions {
  host?: string;
  port?: string | number;
  apiKey?: string;
  enabled?: boolean;
}

interface TeamSpeakState {
  channels: TeamSpeakChannel[];
  cid: string | null;
  clid: number | null;
  micMuted: boolean;
  deafened: boolean;
}

export interface TeamSpeakStatus {
  channels: TeamSpeakChannel[];
  cid: string | null;
  clid: number | null;
  micMuted: boolean;
  deafened: boolean;
}

export class TeamSpeakClient {
  private host: string;
  private port: number;
  private apiKey: string;
  private enabled: boolean;

  private ws: WebSocket | null = null;
  private connected = false;
  private authorized = false;
  private _connecting = false;
  private _lastAttempt = 0;

  private state: TeamSpeakState = { channels: [], cid: null, clid: null, micMuted: false, deafened: false };

  constructor({ host, port, apiKey, enabled }: TeamSpeakClientOptions) {
    this.host = host || DEFAULT_HOST;
    this.port = Number(port) || DEFAULT_PORT;
    this.apiKey = apiKey || loadSavedApiKey();
    this.enabled = Boolean(enabled);
  }

  isConfigured(): boolean {
    return this.enabled;
  }

  isReady(): boolean {
    return this.connected && this.authorized;
  }

  ensureConnected(): void {
    if (!this.isConfigured() || this.connected || this._connecting) return;
    if (Date.now() - this._lastAttempt < RECONNECT_MS) return;
    this._lastAttempt = Date.now();
    this._connect();
  }

  private _connect(): void {
    this._connecting = true;
    const ws = new WebSocket(`ws://${this.host}:${this.port}`);
    this.ws = ws;

    ws.on("open", () => {
      this.connected = true;
      this._connecting = false;
      this._sendAuth();
    });
    ws.on("message", (data) => this._onMessage(data.toString()));
    ws.on("error", () => {
      // 'close' fires right after and does the real cleanup/backoff.
    });
    ws.on("close", () => {
      this._connecting = false;
      this.connected = false;
      this.authorized = false;
      this.ws = null;
    });
  }

  private _sendAuth(): void {
    this.ws?.send(
      JSON.stringify({
        type: "auth",
        payload: {
          identifier: APP_IDENTIFIER,
          version: APP_VERSION,
          name: APP_NAME,
          description: APP_DESCRIPTION,
          content: { apiKey: this.apiKey },
        },
      })
    );
  }

  private _onMessage(raw: string): void {
    let msg: RemoteAppsMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    switch (msg.type) {
      case "auth":
        this._onAuth(msg);
        break;
      case "channels":
        this.state.channels = flattenChannels((msg.payload?.info as RemoteAppsChannelInfo) || undefined);
        break;
      case "clientMoved":
        if (msg.payload?.clientId === this.state.clid) {
          this.state.cid = msg.payload.newChannelId as string;
        }
        break;
      case "clientPropertiesUpdated":
        if (msg.payload?.clientId === this.state.clid) {
          this._applyClientProperties(msg.payload.properties as RemoteAppsClientProperties);
        }
        break;
      default:
      // Other push events (channelPropertiesUpdated, serverPropertiesUpdated, ...)
      // aren't needed for the read-only status panel yet.
    }
  }

  private _onAuth(msg: RemoteAppsMessage): void {
    if (msg.status && msg.status.code !== 0) {
      this.authorized = false;
      console.warn(
        "[teamspeak] auth rejected -",
        msg.status.message || "unknown error",
        "- open TeamSpeak and approve the connection request if prompted."
      );
      this.ws?.close();
      return;
    }

    this.authorized = true;
    const payload = (msg.payload || {}) as RemoteAppsAuthPayload;
    if (payload.apiKey && payload.apiKey !== this.apiKey) {
      this.apiKey = payload.apiKey;
      saveApiKey(payload.apiKey);
    }

    const connections = payload.connections || [];
    const conn = connections.find((c) => c.id === payload.currentConnectionId) || connections[0];
    if (conn) this._applyConnection(conn);
  }

  private _applyConnection(conn: RemoteAppsConnection): void {
    this.state.clid = conn.clientId;
    this.state.channels = flattenChannels(conn.channelInfos);

    const me = (conn.clientInfos || []).find((c) => c.id === conn.clientId);
    if (me) {
      this.state.cid = me.channelId;
      this._applyClientProperties(me.properties);
    }
  }

  private _applyClientProperties(props: RemoteAppsClientProperties = {}): void {
    if (props.inputMuted !== undefined) this.state.micMuted = Number(props.inputMuted) === 1;
    if (props.outputMuted !== undefined) this.state.deafened = Number(props.outputMuted) === 1;
  }

  async getStatus(): Promise<TeamSpeakStatus> {
    return {
      channels: this.state.channels,
      cid: this.state.cid,
      clid: this.state.clid,
      micMuted: this.state.micMuted,
      deafened: this.state.deafened,
    };
  }

  // TeamSpeak 6's Remote Apps protocol doesn't have a publicly documented
  // command for these yet - only the auth handshake and push events have
  // been reverse-engineered so far. Panel is read-only until that's confirmed.
  async moveToChannel(_cid: string): Promise<void> {
    throw new TeamSpeakError("Channel switching isn't supported yet on TeamSpeak 6 Remote Apps", 501);
  }

  async setMicMuted(_muted: boolean): Promise<void> {
    throw new TeamSpeakError("Mic mute isn't supported yet on TeamSpeak 6 Remote Apps", 501);
  }

  async setDeafened(_deafened: boolean): Promise<void> {
    throw new TeamSpeakError("Deafen isn't supported yet on TeamSpeak 6 Remote Apps", 501);
  }
}
