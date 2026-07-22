import fs from "fs";
import path from "path";

const TOKEN_FILE = path.join(__dirname, "..", ".spotify-tokens.json");
const AUTH_BASE = "https://accounts.spotify.com";
const API_BASE = "https://api.spotify.com/v1";
const SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing";

export class SpotifyError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface SpotifyClientOptions {
  clientId: string | undefined;
  clientSecret: string | undefined;
  redirectUri: string | undefined;
}

interface StoredTokens {
  refreshToken?: string | null;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  error_description?: string;
}

export class SpotifyClient {
  private clientId: string | undefined;
  private clientSecret: string | undefined;
  private redirectUri: string | undefined;
  private accessToken: string | null = null;
  private accessExpiresAt = 0;
  private refreshToken: string | null = null;

  constructor({ clientId, clientSecret, redirectUri }: SpotifyClientOptions) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.redirectUri = redirectUri;
    this._loadTokens();
  }

  isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret && this.redirectUri);
  }

  isAuthorized(): boolean {
    return Boolean(this.refreshToken);
  }

  private _loadTokens(): void {
    try {
      const data = JSON.parse(fs.readFileSync(TOKEN_FILE, "utf8")) as StoredTokens;
      this.refreshToken = data.refreshToken || null;
    } catch {
      this.refreshToken = null;
    }
  }

  private _saveTokens(): void {
    fs.writeFileSync(TOKEN_FILE, JSON.stringify({ refreshToken: this.refreshToken }), "utf8");
  }

  private _authHeader(): string {
    return "Basic " + Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64");
  }

  getAuthorizeUrl(state: string): string {
    const params = new URLSearchParams({
      response_type: "code",
      client_id: this.clientId || "",
      scope: SCOPES,
      redirect_uri: this.redirectUri || "",
      state,
    });
    return `${AUTH_BASE}/authorize?${params}`;
  }

  async exchangeCode(code: string): Promise<void> {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: this.redirectUri || "",
    });
    const res = await fetch(`${AUTH_BASE}/api/token`, {
      method: "POST",
      headers: {
        Authorization: this._authHeader(),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    const data = (await res.json()) as TokenResponse;
    if (!res.ok) throw new SpotifyError(data.error_description || "token exchange failed", res.status);
    this.accessToken = data.access_token;
    this.accessExpiresAt = Date.now() + data.expires_in * 1000;
    this.refreshToken = data.refresh_token || this.refreshToken;
    this._saveTokens();
  }

  private async _refresh(): Promise<string> {
    if (!this.refreshToken) throw new SpotifyError("not authorized", 401);
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: this.refreshToken,
    });
    const res = await fetch(`${AUTH_BASE}/api/token`, {
      method: "POST",
      headers: {
        Authorization: this._authHeader(),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    const data = (await res.json()) as TokenResponse;
    if (!res.ok) {
      if (res.status === 400) {
        // Refresh token was revoked/invalid - the user needs to reconnect.
        this.refreshToken = null;
        this._saveTokens();
      }
      throw new SpotifyError(data.error_description || "token refresh failed", res.status);
    }
    this.accessToken = data.access_token;
    this.accessExpiresAt = Date.now() + data.expires_in * 1000;
    if (data.refresh_token) {
      this.refreshToken = data.refresh_token;
      this._saveTokens();
    }
    return this.accessToken;
  }

  private async _ensureAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessExpiresAt - 5000) return this.accessToken;
    return this._refresh();
  }

  private async _request(
    method: string,
    endpoint: string,
    { query, body }: { query?: Record<string, string | number>; body?: unknown } = {}
  ): Promise<any> {
    const token = await this._ensureAccessToken();
    const url = new URL(`${API_BASE}${endpoint}`);
    if (query) for (const [k, val] of Object.entries(query)) url.searchParams.set(k, String(val));

    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (res.status === 204) return null;
    if (res.status === 404) throw new SpotifyError("no active Spotify device - open Spotify somewhere first", 404);
    if (res.status === 403) throw new SpotifyError("action not permitted (Spotify Premium required)", 403);
    if (!res.ok) {
      let message = `Spotify API error (${res.status})`;
      try {
        const data = (await res.json()) as { error?: { message?: string } };
        message = data.error?.message || message;
      } catch {
        // ignore non-JSON error bodies
      }
      throw new SpotifyError(message, res.status);
    }

    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  getPlaybackState(): Promise<any> {
    return this._request("GET", "/me/player");
  }

  play(): Promise<any> {
    return this._request("PUT", "/me/player/play");
  }

  pause(): Promise<any> {
    return this._request("PUT", "/me/player/pause");
  }

  next(): Promise<any> {
    return this._request("POST", "/me/player/next");
  }

  previous(): Promise<any> {
    return this._request("POST", "/me/player/previous");
  }

  setVolume(percent: number): Promise<any> {
    return this._request("PUT", "/me/player/volume", { query: { volume_percent: percent } });
  }
}
