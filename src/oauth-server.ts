import type { Env } from './types';

export interface OAuthClient {
  client_id: string;
  client_secret?: string;
  redirect_uris: string[];
  client_name?: string;
  token_endpoint_auth_method?: string;
  created_at: number;
}

export interface AuthorizationRequest {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: 'S256';
  state: string;
  scope: string;
  response_type: 'code';
}

export interface AuthorizationCode {
  code: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  user_email: string;
  expires_at: number;
}

export class OAuthServer {
  constructor(private env: Env, private baseUrl: string) {}

  async getWellKnownResourceMetadata(resource?: string) {
    return {
      resource: resource || this.baseUrl,
      authorization_servers: [`${this.baseUrl}`],
    };
  }

  async getWellKnownAuthorizationServerMetadata() {
    return {
      issuer: this.baseUrl,
      authorization_endpoint: `${this.baseUrl}/oauth/authorize`,
      token_endpoint: `${this.baseUrl}/oauth/token`,
      registration_endpoint: `${this.baseUrl}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      scopes_supported: ['tasks'],
      service_documentation: `${this.baseUrl}`,
    };
  }

  async registerClient(request: {
    redirect_uris: string[];
    client_name?: string;
    grant_types?: string[];
    response_types?: string[];
    token_endpoint_auth_method?: string;
  }): Promise<OAuthClient> {
    if (!request.redirect_uris || request.redirect_uris.length === 0) {
      throw new Error('redirect_uris is required');
    }

    // Validate redirect URIs: https or loopback http
    for (const uri of request.redirect_uris) {
      try {
        const url = new URL(uri);
        if (url.protocol === 'https:') {
          continue;
        }
        if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')) {
          continue;
        }
        throw new Error(`Invalid redirect_uri: ${uri}. Must be https or loopback http (localhost/127.0.0.1)`);
      } catch (e) {
        throw new Error(`Invalid redirect_uri format: ${uri}`);
      }
    }

    const clientId = this.generateId('client');
    const authMethod = request.token_endpoint_auth_method || 'client_secret_post';
    const isPublicClient = authMethod === 'none';
    const clientSecret = isPublicClient ? undefined : this.generateSecret();

    const client: OAuthClient = {
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uris: request.redirect_uris,
      client_name: request.client_name,
      token_endpoint_auth_method: authMethod,
      created_at: Date.now(),
    };

    await this.env.TOKENS.put(`oauth_client:${clientId}`, JSON.stringify(client));

    return client;
  }

  async getClient(clientId: string): Promise<OAuthClient | null> {
    const data = await this.env.TOKENS.get(`oauth_client:${clientId}`);
    if (!data) return null;
    return JSON.parse(data) as OAuthClient;
  }

  async validateRedirectUri(clientId: string, redirectUri: string): Promise<boolean> {
    const client = await this.getClient(clientId);
    if (!client) return false;
    
    // Exact match for registered URIs
    if (client.redirect_uris.includes(redirectUri)) {
      return true;
    }

    // For loopback URIs, allow any port if the base is registered
    try {
      const redirectUrl = new URL(redirectUri);
      if (redirectUrl.protocol === 'http:' && 
          (redirectUrl.hostname === 'localhost' || redirectUrl.hostname === '127.0.0.1' || redirectUrl.hostname === '[::1]')) {
        for (const registeredUri of client.redirect_uris) {
          const registeredUrl = new URL(registeredUri);
          if (registeredUrl.protocol === 'http:' &&
              registeredUrl.hostname === redirectUrl.hostname &&
              registeredUrl.pathname === redirectUrl.pathname) {
            return true;
          }
        }
      }
    } catch (e) {
      // Invalid URL, fall through to false
    }
    
    return false;
  }

  async createAuthorizationCode(
    clientId: string,
    redirectUri: string,
    codeChallenge: string,
    userEmail: string,
    scope: string
  ): Promise<string> {
    const code = this.generateSecret();
    const authCode: AuthorizationCode = {
      code,
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      user_email: userEmail,
      expires_at: Date.now() + 600000,
    };

    await this.env.TOKENS.put(`auth_code:${code}`, JSON.stringify(authCode), {
      expirationTtl: 600,
    });

    return code;
  }

  async getAuthorizationCode(code: string): Promise<AuthorizationCode | null> {
    const data = await this.env.TOKENS.get(`auth_code:${code}`);
    if (!data) return null;
    return JSON.parse(data) as AuthorizationCode;
  }

  async deleteAuthorizationCode(code: string): Promise<void> {
    await this.env.TOKENS.delete(`auth_code:${code}`);
  }

  async createAccessToken(
    clientId: string,
    userEmail: string,
    scope: string
  ): Promise<{ access_token: string; refresh_token: string; expires_in: number }> {
    const accessToken = this.generateSecret();
    const refreshToken = this.generateSecret();

    const accessTokenHash = await this.hashToken(accessToken);
    const refreshTokenHash = await this.hashToken(refreshToken);

    const tokenData = {
      client_id: clientId,
      user_email: userEmail,
      scope,
      created_at: Date.now(),
      expires_at: Date.now() + 3600000,
    };

    await this.env.TOKENS.put(`access_token:${accessTokenHash}`, JSON.stringify(tokenData), {
      expirationTtl: 3600,
    });

    const refreshData = {
      client_id: clientId,
      user_email: userEmail,
      scope,
      created_at: Date.now(),
    };

    await this.env.TOKENS.put(`refresh_token:${refreshTokenHash}`, JSON.stringify(refreshData));

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: 3600,
    };
  }

  async validateAccessToken(token: string): Promise<{ user_email: string; scope: string } | null> {
    const tokenHash = await this.hashToken(token);
    const data = await this.env.TOKENS.get(`access_token:${tokenHash}`);
    if (!data) return null;
    
    const tokenData = JSON.parse(data) as {
      user_email: string;
      scope: string;
      expires_at: number;
    };

    if (Date.now() >= tokenData.expires_at) {
      return null;
    }

    return {
      user_email: tokenData.user_email,
      scope: tokenData.scope,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<{
    access_token: string;
    refresh_token: string;
    expires_in: number;
  } | null> {
    const refreshTokenHash = await this.hashToken(refreshToken);
    const data = await this.env.TOKENS.get(`refresh_token:${refreshTokenHash}`);
    if (!data) return null;

    const refreshData = JSON.parse(data) as {
      client_id: string;
      user_email: string;
      scope: string;
    };

    await this.env.TOKENS.delete(`refresh_token:${refreshTokenHash}`);

    return this.createAccessToken(refreshData.client_id, refreshData.user_email, refreshData.scope);
  }

  async verifyPKCE(codeVerifier: string, codeChallenge: string): Promise<boolean> {
    const encoder = new TextEncoder();
    const data = encoder.encode(codeVerifier);
    
    const hash = await crypto.subtle.digest('SHA-256', data);
    const base64 = btoa(String.fromCharCode(...new Uint8Array(hash)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    return base64 === codeChallenge;
  }

  generateId(prefix: string): string {
    const array = new Uint8Array(16);
    crypto.getRandomValues(array);
    const id = Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
    return `${prefix}_${id}`;
  }

  generateSecret(): string {
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  parseBasicAuth(authHeader: string): { username: string; password: string } | null {
    if (!authHeader.startsWith('Basic ')) return null;
    
    try {
      const encoded = authHeader.substring(6);
      const decoded = atob(encoded);
      const [username, password] = decoded.split(':', 2);
      return { username, password };
    } catch {
      return null;
    }
  }

  async hashToken(token: string): Promise<string> {
    const encoder = new TextEncoder();
    const data = encoder.encode(token);
    const hash = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  }
}
