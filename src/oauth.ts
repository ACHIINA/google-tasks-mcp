import type { Env, GoogleTokens, PendingOAuthState } from './types';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';

export class OAuthManager {
  constructor(private env: Env, private baseUrl: string) {}

  getAuthorizationUrl(state: string): string {
    const redirectUri = `${this.baseUrl}/oauth/callback`;
    const params = new URLSearchParams({
      client_id: this.env.GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile https://www.googleapis.com/auth/tasks',
      access_type: 'offline',
      prompt: 'consent',
      state,
    });

    return `${GOOGLE_AUTH_URL}?${params.toString()}`;
  }

  async savePendingState(state: PendingOAuthState): Promise<void> {
    await this.env.TOKENS.put(
      `pending_oauth:${state.oauth_state}`,
      JSON.stringify(state),
      { expirationTtl: 600 }
    );
  }

  async getPendingState(oauthState: string): Promise<PendingOAuthState | null> {
    const data = await this.env.TOKENS.get(`pending_oauth:${oauthState}`);
    if (!data) return null;
    return JSON.parse(data) as PendingOAuthState;
  }

  async deletePendingState(oauthState: string): Promise<void> {
    await this.env.TOKENS.delete(`pending_oauth:${oauthState}`);
  }

  async exchangeCode(code: string): Promise<GoogleTokens> {
    const redirectUri = `${this.baseUrl}/oauth/callback`;
    const response = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        code,
        client_id: this.env.GOOGLE_CLIENT_ID,
        client_secret: this.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Token exchange failed: ${errorText}`);
    }

    const data = (await response.json()) as {
      access_token: string;
      refresh_token: string;
      expires_in: number;
      id_token?: string;
    };

    let email: string | undefined;
    let emailVerified: boolean = false;

    if (data.id_token) {
      try {
        const payload = this.decodeIdToken(data.id_token);
        email = payload.email;
        emailVerified = this.checkEmailVerified(payload);
      } catch (error) {
        console.error('Failed to decode id_token, falling back to userinfo endpoint');
      }
    }

    if (!email || !emailVerified) {
      const userInfoResponse = await fetch(GOOGLE_USERINFO_URL, {
        headers: {
          Authorization: `Bearer ${data.access_token}`,
        },
      });

      if (!userInfoResponse.ok) {
        throw new Error('Failed to fetch user info from Google');
      }

      const userInfo = (await userInfoResponse.json()) as Record<string, any>;
      email = userInfo.email;
      emailVerified = this.checkEmailVerified(userInfo);
    }

    if (!email) {
      throw new Error('Email claim missing from Google response');
    }

    if (!emailVerified) {
      throw new Error('Email not verified by Google (email_verified claim is false or missing)');
    }

    if (!this.isEmailAllowed(email)) {
      throw new Error(`Email ${email} is not in the allowlist`);
    }

    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + data.expires_in * 1000,
      email,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<GoogleTokens> {
    const response = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        client_id: this.env.GOOGLE_CLIENT_ID,
        client_secret: this.env.GOOGLE_CLIENT_SECRET,
        grant_type: 'refresh_token',
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Token refresh failed: ${errorText}`);
    }

    const data = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };

    const userInfoResponse = await fetch(GOOGLE_USERINFO_URL, {
      headers: {
        Authorization: `Bearer ${data.access_token}`,
      },
    });

    const userInfo = (await userInfoResponse.json()) as { email: string };

    return {
      access_token: data.access_token,
      refresh_token: refreshToken,
      expires_at: Date.now() + data.expires_in * 1000,
      email: userInfo.email,
    };
  }

  async getValidAccessToken(sessionId: string): Promise<string | null> {
    const tokensJson = await this.env.TOKENS.get(sessionId);
    if (!tokensJson) {
      return null;
    }

    let tokens: GoogleTokens = JSON.parse(tokensJson);

    if (Date.now() >= tokens.expires_at - 60000) {
      tokens = await this.refreshAccessToken(tokens.refresh_token);
      await this.env.TOKENS.put(sessionId, JSON.stringify(tokens));
    }

    return tokens.access_token;
  }

  async saveTokens(sessionId: string, tokens: GoogleTokens): Promise<void> {
    await this.env.TOKENS.put(sessionId, JSON.stringify(tokens));
  }

  isEmailAllowed(email: string): boolean {
    const allowedEmails = this.env.ALLOWED_EMAILS.split(',').map((e) =>
      e.trim().toLowerCase()
    );
    return allowedEmails.includes(email.trim().toLowerCase());
  }

  decodeIdToken(idToken: string): Record<string, any> {
    const parts = idToken.split('.');
    if (parts.length !== 3) {
      throw new Error('Invalid id_token format');
    }
    
    const payload = parts[1];
    const decoded = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(decoded);
  }

  checkEmailVerified(claims: Record<string, any>): boolean {
    const emailVerified = claims.email_verified ?? claims.verified_email;
    
    if (emailVerified === true || emailVerified === 'true') {
      return true;
    }
    
    if (emailVerified === false || emailVerified === 'false') {
      return false;
    }
    
    return false;
  }

  generateSessionId(): string {
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    return Array.from(array, (byte) => byte.toString(16).padStart(2, '0')).join(
      ''
    );
  }

  async encryptCookie(data: string): Promise<string> {
    const encoder = new TextEncoder();
    const keyMaterial = encoder.encode(this.env.COOKIE_ENCRYPTION_KEY);
    const key = await crypto.subtle.importKey(
      'raw',
      keyMaterial.slice(0, 32),
      { name: 'AES-GCM' },
      false,
      ['encrypt']
    );

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoder.encode(data)
    );

    const combined = new Uint8Array(iv.length + encrypted.byteLength);
    combined.set(iv);
    combined.set(new Uint8Array(encrypted), iv.length);

    return btoa(String.fromCharCode(...combined));
  }

  async decryptCookie(encrypted: string): Promise<string> {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const keyMaterial = encoder.encode(this.env.COOKIE_ENCRYPTION_KEY);
    const key = await crypto.subtle.importKey(
      'raw',
      keyMaterial.slice(0, 32),
      { name: 'AES-GCM' },
      false,
      ['decrypt']
    );

    const combined = Uint8Array.from(atob(encrypted), (c) => c.charCodeAt(0));
    const iv = combined.slice(0, 12);
    const data = combined.slice(12);

    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      data
    );

    return decoder.decode(decrypted);
  }
}
