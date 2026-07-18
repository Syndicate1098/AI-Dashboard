const fs = require("fs");
const path = require("path");

const TOKEN_FILE = path.join(__dirname, "..", ".spotify-tokens.json");
const AUTH_BASE = "https://accounts.spotify.com";
const API_BASE = "https://api.spotify.com/v1";
const SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing";

class SpotifyError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

class SpotifyClient {
  constructor({ clientId, clientSecret, redirectUri }) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.redirectUri = redirectUri;
    this.accessToken = null;
    this.accessExpiresAt = 0;
    this.refreshToken = null;
    this._loadTokens();
  }

  isConfigured() {
    return Boolean(this.clientId && this.clientSecret && this.redirectUri);
  }

  isAuthorized() {
    return Boolean(this.refreshToken);
  }

  _loadTokens() {
    try {
      const data = JSON.parse(fs.readFileSync(TOKEN_FILE, "utf8"));
      this.refreshToken = data.refreshToken || null;
    } catch {
      this.refreshToken = null;
    }
  }

  _saveTokens() {
    fs.writeFileSync(TOKEN_FILE, JSON.stringify({ refreshToken: this.refreshToken }), "utf8");
  }

  _authHeader() {
    return "Basic " + Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64");
  }

  getAuthorizeUrl(state) {
    const params = new URLSearchParams({
      response_type: "code",
      client_id: this.clientId,
      scope: SCOPES,
      redirect_uri: this.redirectUri,
      state,
    });
    return `${AUTH_BASE}/authorize?${params}`;
  }

  async exchangeCode(code) {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: this.redirectUri,
    });
    const res = await fetch(`${AUTH_BASE}/api/token`, {
      method: "POST",
      headers: {
        Authorization: this._authHeader(),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    const data = await res.json();
    if (!res.ok) throw new SpotifyError(data.error_description || "token exchange failed", res.status);
    this.accessToken = data.access_token;
    this.accessExpiresAt = Date.now() + data.expires_in * 1000;
    this.refreshToken = data.refresh_token || this.refreshToken;
    this._saveTokens();
  }

  async _refresh() {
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
    const data = await res.json();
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

  async _ensureAccessToken() {
    if (this.accessToken && Date.now() < this.accessExpiresAt - 5000) return this.accessToken;
    return this._refresh();
  }

  async _request(method, endpoint, { query, body } = {}) {
    const token = await this._ensureAccessToken();
    const url = new URL(`${API_BASE}${endpoint}`);
    if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);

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
        const data = await res.json();
        message = data.error?.message || message;
      } catch {
        // ignore non-JSON error bodies
      }
      throw new SpotifyError(message, res.status);
    }

    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  getPlaybackState() {
    return this._request("GET", "/me/player");
  }

  play() {
    return this._request("PUT", "/me/player/play");
  }

  pause() {
    return this._request("PUT", "/me/player/pause");
  }

  next() {
    return this._request("POST", "/me/player/next");
  }

  previous() {
    return this._request("POST", "/me/player/previous");
  }

  setVolume(percent) {
    return this._request("PUT", "/me/player/volume", { query: { volume_percent: percent } });
  }
}

module.exports = { SpotifyClient, SpotifyError };
