import net from "net";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 25639;

export class TeamSpeakError extends Error {
  id: number;

  constructor(message: string, id: number) {
    super(message);
    this.id = id;
  }
}

function tsEscape(value: unknown): string {
  return String(value).replace(/[\\/ |\n\r\t\x07\b\f\v]/g, (c) => {
    switch (c) {
      case "\\":
        return "\\\\";
      case "/":
        return "\\/";
      case " ":
        return "\\s";
      case "|":
        return "\\p";
      case "\n":
        return "\\n";
      case "\r":
        return "\\r";
      case "\t":
        return "\\t";
      case "\x07":
        return "\\a";
      case "\b":
        return "\\b";
      case "\f":
        return "\\f";
      case "\v":
        return "\\v";
      default:
        return c;
    }
  });
}

function tsUnescape(value: unknown): string {
  return String(value).replace(/\\(.)/g, (m, c) => {
    switch (c) {
      case "\\":
        return "\\";
      case "/":
        return "/";
      case "s":
        return " ";
      case "p":
        return "|";
      case "a":
        return "\x07";
      case "b":
        return "\b";
      case "f":
        return "\f";
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      case "v":
        return "\v";
      default:
        return c;
    }
  });
}

type TsRecord = Record<string, string | true>;

// One "line" of a ClientQuery response can hold several records separated
// by "|" (e.g. a channel list) - each record is a run of key=value tokens.
function parseLine(line: string): TsRecord[] {
  return line
    .trim()
    .split("|")
    .map((part) => {
      const record: TsRecord = {};
      for (const tok of part.trim().split(" ")) {
        if (!tok) continue;
        const idx = tok.indexOf("=");
        if (idx === -1) record[tok] = true;
        else record[tok.slice(0, idx)] = tsUnescape(tok.slice(idx + 1));
      }
      return record;
    });
}

const RECONNECT_MS = 3000;

interface QueueItem {
  cmd: string;
  resolve: (lines: string[]) => void;
  reject: (err: Error) => void;
  lines: string[];
}

export interface TeamSpeakClientOptions {
  host?: string;
  port?: string | number;
  apiKey?: string;
}

export interface VoiceStatus {
  clid: string;
  cid: string;
  micMuted: boolean;
  deafened: boolean;
}

export interface TeamSpeakStatus extends VoiceStatus {
  channels: TsRecord[];
}

export class TeamSpeakClient {
  private host: string;
  private port: number;
  private apiKey: string | undefined;

  private socket: net.Socket | null = null;
  private buffer = "";
  private bannerLinesRemaining = 0;
  private queue: QueueItem[] = [];
  private current: QueueItem | null = null;

  private connected = false;
  private authorized = false;
  private _connecting = false;
  private _lastAttempt = 0;

  constructor({ host, port, apiKey }: TeamSpeakClientOptions) {
    this.host = host || DEFAULT_HOST;
    this.port = Number(port) || DEFAULT_PORT;
    this.apiKey = apiKey;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  isReady(): boolean {
    return this.connected && this.authorized;
  }

  // Called on a timer by the server - cheap no-op unless we're actually
  // disconnected and due for a retry.
  ensureConnected(): void {
    if (!this.isConfigured() || this.connected || this._connecting) return;
    if (Date.now() - this._lastAttempt < RECONNECT_MS) return;
    this._lastAttempt = Date.now();
    this._connect();
  }

  private _connect(): void {
    this._connecting = true;
    this.bannerLinesRemaining = 2; // ClientQuery greets with two banner lines
    const socket = net.createConnection({ host: this.host, port: this.port });
    this.socket = socket;
    socket.setEncoding("utf8");
    socket.setTimeout(10000);

    socket.on("data", (chunk) => this._onData(chunk.toString()));
    socket.on("timeout", () => socket.destroy(new Error("timed out")));
    socket.on("error", () => {
      // 'close' fires right after and does the real cleanup/backoff.
    });
    socket.on("close", () => {
      this._connecting = false;
      this.connected = false;
      this.authorized = false;
      this.socket = null;
      this.buffer = "";
      this._failAll(new TeamSpeakError("TeamSpeak ClientQuery not connected", -1));
    });
  }

  private _onData(chunk: string): void {
    // ClientQuery terminates lines with "\n\r" (LF then CR, not the usual
    // CRLF) - strip all \r outright rather than trying to match order.
    this.buffer += chunk.replace(/\r/g, "");
    let idx: number;
    while ((idx = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 1);
      this._onLine(line);
    }
  }

  private _onLine(line: string): void {
    if (this.bannerLinesRemaining > 0) {
      this.bannerLinesRemaining--;
      if (this.bannerLinesRemaining === 0) {
        this.connected = true;
        this._connecting = false;
        this._authenticate();
      }
      return;
    }

    if (!line.trim()) return;
    const current = this.current;
    if (!current) return; // unsolicited notify line - we don't subscribe to any

    if (line.startsWith("error ")) {
      const info = parseLine(line)[0] || {};
      const id = Number(info.id || 0);
      this.current = null;
      if (id === 0) current.resolve(current.lines);
      else current.reject(new TeamSpeakError(tsUnescape(info.msg || "unknown error"), id));
      this._pump();
    } else {
      current.lines.push(line);
    }
  }

  private async _authenticate(): Promise<void> {
    try {
      await this._enqueue(`auth apikey=${tsEscape(this.apiKey)}`);
      this.authorized = true;
    } catch (err) {
      this.authorized = false;
      console.warn("[teamspeak] auth failed - check TEAMSPEAK_APIKEY:", (err as Error).message);
      this.socket?.destroy();
    }
  }

  private _enqueue(cmd: string): Promise<string[]> {
    return new Promise((resolve, reject) => {
      this.queue.push({ cmd, resolve, reject, lines: [] });
      this._pump();
    });
  }

  private _pump(): void {
    if (this.current || !this.socket || this.socket.destroyed) return;
    const next = this.queue.shift();
    if (!next) return;
    this.current = next;
    this.socket.write(next.cmd + "\n");
  }

  private _failAll(err: Error): void {
    if (this.current) {
      this.current.reject(err);
      this.current = null;
    }
    const pending = this.queue;
    this.queue = [];
    for (const item of pending) item.reject(err);
  }

  async command(cmd: string): Promise<TsRecord[]> {
    if (!this.isReady()) throw new TeamSpeakError("TeamSpeak ClientQuery not connected", -1);
    const lines = await this._enqueue(cmd);
    return lines.flatMap(parseLine);
  }

  async whoami(): Promise<TsRecord> {
    const [me] = await this.command("whoami");
    return me;
  }

  async listChannels(): Promise<TsRecord[]> {
    return this.command("channellist");
  }

  async getVoiceStatus(): Promise<VoiceStatus> {
    const me = await this.whoami();
    const clid = me.clid as string;
    const [vars] = await this.command(`clientvariable clid=${clid} client_input_muted client_output_muted`);
    return {
      clid,
      cid: me.cid as string,
      micMuted: vars.client_input_muted === "1",
      deafened: vars.client_output_muted === "1",
    };
  }

  async moveToChannel(cid: string): Promise<void> {
    const me = await this.whoami();
    await this.command(`clientmove clid=${me.clid} cid=${cid}`);
  }

  async setMicMuted(muted: boolean): Promise<void> {
    await this.command(`clientupdate CLIENT_INPUT_MUTED=${muted ? 1 : 0}`);
  }

  async setDeafened(deafened: boolean): Promise<void> {
    await this.command(`clientupdate CLIENT_OUTPUT_MUTED=${deafened ? 1 : 0}`);
  }

  async getStatus(): Promise<TeamSpeakStatus> {
    const [channels, voice] = await Promise.all([this.listChannels(), this.getVoiceStatus()]);
    return { channels, ...voice };
  }
}
