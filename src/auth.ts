import type { Env } from './types';

export class AuthManager {
  constructor(private env: Env) {}

  parseApiTokens(): Map<string, string> {
    const tokens = new Map<string, string>();
    if (!this.env.API_TOKENS) {
      return tokens;
    }

    const tokenList = this.env.API_TOKENS.split(',').map((t) => t.trim());
    for (const token of tokenList) {
      if (token.includes(':')) {
        const [name, value] = token.split(':', 2);
        tokens.set(value.trim(), name.trim());
      } else {
        tokens.set(token, 'default');
      }
    }

    return tokens;
  }

  constantTimeCompare(a: string, b: string): boolean {
    if (a.length !== b.length) {
      return false;
    }

    let result = 0;
    for (let i = 0; i < a.length; i++) {
      result |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }

    return result === 0;
  }

  validateBearerToken(authHeader: string | null): boolean {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return false;
    }

    const token = authHeader.substring(7);
    const validTokens = this.parseApiTokens();

    for (const validToken of validTokens.keys()) {
      if (this.constantTimeCompare(token, validToken)) {
        return true;
      }
    }

    return false;
  }

  async getStoredAccessToken(): Promise<string | null> {
    const tokensJson = await this.env.TOKENS.get('google_tokens');
    if (!tokensJson) {
      return null;
    }

    const tokens = JSON.parse(tokensJson);
    
    if (Date.now() >= tokens.expires_at - 60000) {
      const refreshed = await this.refreshAccessToken(tokens.refresh_token);
      await this.env.TOKENS.put('google_tokens', JSON.stringify(refreshed));
      return refreshed.access_token;
    }

    return tokens.access_token;
  }

  async refreshAccessToken(refreshToken: string) {
    const response = await fetch('https://oauth2.googleapis.com/token', {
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
      throw new Error('Token refresh failed');
    }

    const data = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    return {
      access_token: data.access_token,
      refresh_token: refreshToken,
      expires_at: Date.now() + data.expires_in * 1000,
    };
  }

  sanitizeForLogging(text: string): string {
    return text.replace(/Bearer\s+[^\s]+/gi, 'Bearer [REDACTED]');
  }
}
