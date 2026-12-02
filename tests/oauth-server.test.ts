import { describe, it, expect, beforeEach, vi } from 'vitest';
import { OAuthServer } from '../src/oauth-server';
import type { Env } from '../src/types';

describe('OAuthServer', () => {
  let mockEnv: Env;
  let oauthServer: OAuthServer;
  const baseUrl = 'https://example.com';

  beforeEach(() => {
    mockEnv = {
      API_TOKENS: 'test-token',
      ALLOWED_EMAILS: 'user@example.com',
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      COOKIE_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
      TOKENS: {
        get: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
      } as any,
    };
    oauthServer = new OAuthServer(mockEnv, baseUrl);
  });

  describe('getWellKnownResourceMetadata', () => {
    it('should return resource metadata', async () => {
      const metadata = await oauthServer.getWellKnownResourceMetadata();
      expect(metadata.resource).toBe(baseUrl);
      expect(metadata.authorization_servers).toContain(baseUrl);
    });
  });

  describe('getWellKnownAuthorizationServerMetadata', () => {
    it('should return OAuth server metadata', async () => {
      const metadata = await oauthServer.getWellKnownAuthorizationServerMetadata();
      expect(metadata.issuer).toBe(baseUrl);
      expect(metadata.authorization_endpoint).toBe(`${baseUrl}/oauth/authorize`);
      expect(metadata.token_endpoint).toBe(`${baseUrl}/oauth/token`);
      expect(metadata.registration_endpoint).toBe(`${baseUrl}/oauth/register`);
      expect(metadata.code_challenge_methods_supported).toContain('S256');
      expect(metadata.grant_types_supported).toContain('authorization_code');
      expect(metadata.grant_types_supported).toContain('refresh_token');
    });
  });

  describe('registerClient', () => {
    it('should register a new client', async () => {
      const registration = {
        redirect_uris: ['https://client.example.com/callback'],
        client_name: 'Test Client',
      };

      const client = await oauthServer.registerClient(registration);

      expect(client.client_id).toMatch(/^client_/);
      expect(client.client_secret).toBeTruthy();
      expect(client.redirect_uris).toEqual(registration.redirect_uris);
      expect(client.client_name).toBe('Test Client');
      expect(mockEnv.TOKENS.put).toHaveBeenCalledWith(
        expect.stringContaining('oauth_client:'),
        expect.any(String)
      );
    });

    it('should reject registration without redirect_uris', async () => {
      await expect(
        oauthServer.registerClient({ redirect_uris: [] })
      ).rejects.toThrow('redirect_uris is required');
    });
  });

  describe('validateRedirectUri', () => {
    it('should validate exact match redirect URI', async () => {
      const client = await oauthServer.registerClient({
        redirect_uris: ['https://client.example.com/callback'],
      });

      (mockEnv.TOKENS.get as any).mockResolvedValue(JSON.stringify(client));

      const isValid = await oauthServer.validateRedirectUri(
        client.client_id,
        'https://client.example.com/callback'
      );
      expect(isValid).toBe(true);
    });

    it('should reject non-exact match redirect URI', async () => {
      const client = await oauthServer.registerClient({
        redirect_uris: ['https://client.example.com/callback'],
      });

      (mockEnv.TOKENS.get as any).mockResolvedValue(JSON.stringify(client));

      const isValid = await oauthServer.validateRedirectUri(
        client.client_id,
        'https://client.example.com/callback/other'
      );
      expect(isValid).toBe(false);
    });

    it('should reject invalid redirect URI', async () => {
      const client = await oauthServer.registerClient({
        redirect_uris: ['https://client.example.com/callback'],
      });

      (mockEnv.TOKENS.get as any).mockResolvedValue(JSON.stringify(client));

      const isValid = await oauthServer.validateRedirectUri(
        client.client_id,
        'https://evil.example.com/callback'
      );
      expect(isValid).toBe(false);
    });

    it('should reject non-existent client', async () => {
      (mockEnv.TOKENS.get as any).mockResolvedValue(null);

      const isValid = await oauthServer.validateRedirectUri(
        'nonexistent_client',
        'https://any.example.com/callback'
      );
      expect(isValid).toBe(false);
    });
  });

  describe('PKCE verification', () => {
    it('should verify valid code_verifier', async () => {
      const codeVerifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
      const codeChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

      const isValid = await oauthServer.verifyPKCE(codeVerifier, codeChallenge);
      expect(isValid).toBe(true);
    });

    it('should reject invalid code_verifier', async () => {
      const codeVerifier = 'wrong_verifier';
      const codeChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

      const isValid = await oauthServer.verifyPKCE(codeVerifier, codeChallenge);
      expect(isValid).toBe(false);
    });
  });

  describe('createAccessToken', () => {
    it('should create access and refresh tokens', async () => {
      const tokens = await oauthServer.createAccessToken(
        'client_123',
        'user@example.com',
        'tasks'
      );

      expect(tokens.access_token).toBeTruthy();
      expect(tokens.refresh_token).toBeTruthy();
      expect(tokens.expires_in).toBe(3600);
      expect(mockEnv.TOKENS.put).toHaveBeenCalledWith(
        expect.stringContaining('access_token:'),
        expect.any(String),
        expect.any(Object)
      );
      expect(mockEnv.TOKENS.put).toHaveBeenCalledWith(
        expect.stringContaining('refresh_token:'),
        expect.any(String)
      );
    });
  });

  describe('validateAccessToken', () => {
    it('should validate a valid access token', async () => {
      const tokens = await oauthServer.createAccessToken('client_123', 'user@example.com', 'tasks');
      
      (mockEnv.TOKENS.get as any).mockImplementation(async (key: string) => {
        if (key.startsWith('access_token:')) {
          return JSON.stringify({
            user_email: 'user@example.com',
            scope: 'tasks',
            expires_at: Date.now() + 3600000,
          });
        }
        return null;
      });

      const result = await oauthServer.validateAccessToken(tokens.access_token);
      expect(result).toEqual({
        user_email: 'user@example.com',
        scope: 'tasks',
      });
    });

    it('should reject expired access token', async () => {
      const tokenData = {
        user_email: 'user@example.com',
        scope: 'tasks',
        expires_at: Date.now() - 1000,
      };

      (mockEnv.TOKENS.get as any).mockResolvedValue(JSON.stringify(tokenData));

      const result = await oauthServer.validateAccessToken('expired_token');
      expect(result).toBeNull();
    });

    it('should reject non-existent token', async () => {
      (mockEnv.TOKENS.get as any).mockResolvedValue(null);

      const result = await oauthServer.validateAccessToken('nonexistent_token');
      expect(result).toBeNull();
    });
  });

  describe('parseBasicAuth', () => {
    it('should parse valid Basic auth header', () => {
      const auth = btoa('client_id:client_secret');
      const result = oauthServer.parseBasicAuth(`Basic ${auth}`);
      
      expect(result).toEqual({
        username: 'client_id',
        password: 'client_secret',
      });
    });

    it('should return null for non-Basic header', () => {
      expect(oauthServer.parseBasicAuth('Bearer token')).toBeNull();
      expect(oauthServer.parseBasicAuth('token')).toBeNull();
    });
  });

  describe('generateId and generateSecret', () => {
    it('should generate unique IDs', () => {
      const id1 = oauthServer.generateId('test');
      const id2 = oauthServer.generateId('test');
      
      expect(id1).toMatch(/^test_/);
      expect(id2).toMatch(/^test_/);
      expect(id1).not.toBe(id2);
    });

    it('should generate unique secrets', () => {
      const secret1 = oauthServer.generateSecret();
      const secret2 = oauthServer.generateSecret();
      
      expect(secret1).toHaveLength(64);
      expect(secret2).toHaveLength(64);
      expect(secret1).not.toBe(secret2);
    });
  });
});
