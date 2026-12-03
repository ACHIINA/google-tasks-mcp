import { describe, it, expect } from 'vitest';
import worker from '../src/index';
import { ExecutionContext } from '@cloudflare/workers-types';

const env: any = {
  TOKENS: {
    get: async () => null,
    put: async () => {},
    delete: async () => {},
  },
  GOOGLE_CLIENT_ID: 'test-client-id',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  COOKIE_ENCRYPTION_KEY: '0'.repeat(64),
  ALLOWED_EMAILS: 'test@example.com',
  API_TOKENS: 'test-token',
};

const ctx: ExecutionContext = {} as ExecutionContext;

describe('Google Antigravity OAuth Compatibility', () => {

  describe('Protected Resource Metadata', () => {
    it('should serve /.well-known/oauth-protected-resource', async () => {
      const req = new Request('https://example.com/.well-known/oauth-protected-resource');
      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(200);
      const data = (await resp.json()) as Record<string, any>;
      expect(data).toHaveProperty('resource');
      expect(data).toHaveProperty('authorization_servers');
      expect(Array.isArray(data.authorization_servers)).toBe(true);
      expect(data.authorization_servers.length).toBeGreaterThan(0);
    });

    it('should serve /.well-known/oauth-protected-resource/mcp with /mcp resource', async () => {
      const req = new Request('https://example.com/.well-known/oauth-protected-resource/mcp');
      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(200);
      const data = (await resp.json()) as Record<string, any>;
      expect(data.resource).toMatch(/\/mcp$/);
      expect(data).toHaveProperty('authorization_servers');
    });
  });

  describe('Authorization Server Metadata', () => {
    it('should include "none" in token_endpoint_auth_methods_supported', async () => {
      const req = new Request('https://example.com/.well-known/oauth-authorization-server');
      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(200);
      const data = (await resp.json()) as Record<string, any>;
      expect(data.token_endpoint_auth_methods_supported).toContain('none');
      expect(data.token_endpoint_auth_methods_supported).toContain('client_secret_post');
      expect(data.token_endpoint_auth_methods_supported).toContain('client_secret_basic');
    });

    it('should include S256 in code_challenge_methods_supported', async () => {
      const req = new Request('https://example.com/.well-known/oauth-authorization-server');
      const resp = await worker.fetch(req, env, ctx);
      const data = (await resp.json()) as Record<string, any>;
      expect(data.code_challenge_methods_supported).toContain('S256');
    });

    it('should have registration_endpoint', async () => {
      const req = new Request('https://example.com/.well-known/oauth-authorization-server');
      const resp = await worker.fetch(req, env, ctx);
      const data = (await resp.json()) as Record<string, any>;
      expect(data).toHaveProperty('registration_endpoint');
      expect(data.registration_endpoint).toMatch(/\/oauth\/register$/);
    });

    it('should serve /.well-known/openid-configuration as alias', async () => {
      const req = new Request('https://example.com/.well-known/openid-configuration');
      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(200);
      const data = (await resp.json()) as Record<string, any>;
      expect(data).toHaveProperty('issuer');
      expect(data).toHaveProperty('authorization_endpoint');
    });
  });

  describe('Dynamic Client Registration - Public Clients', () => {
    it('should accept public client registration (token_endpoint_auth_method: none)', async () => {
      const req = new Request('https://example.com/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          redirect_uris: ['https://antigravity.google/oauth-callback'],
          client_name: 'Antigravity Test',
          token_endpoint_auth_method: 'none',
        }),
      });

      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(201);
      const data = (await resp.json()) as Record<string, any>;
      expect(data).toHaveProperty('client_id');
      expect(data).not.toHaveProperty('client_secret');
      expect(data.token_endpoint_auth_method).toBe('none');
    });

    it('should accept loopback http redirect URIs', async () => {
      const req = new Request('https://example.com/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          redirect_uris: ['http://127.0.0.1:8080/callback', 'http://localhost:3000/callback'],
          client_name: 'Loopback Client',
          token_endpoint_auth_method: 'none',
        }),
      });

      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(201);
      const data = (await resp.json()) as Record<string, any>;
      expect(data.redirect_uris).toContain('http://127.0.0.1:8080/callback');
      expect(data.redirect_uris).toContain('http://localhost:3000/callback');
    });

    it('should reject non-loopback http URIs', async () => {
      const req = new Request('https://example.com/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          redirect_uris: ['http://example.com/callback'],
          client_name: 'Bad HTTP Client',
        }),
      });

      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(400);
    });

    it('should still support confidential clients with client_secret', async () => {
      const req = new Request('https://example.com/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          redirect_uris: ['https://example.com/callback'],
          client_name: 'Confidential Client',
          token_endpoint_auth_method: 'client_secret_post',
        }),
      });

      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(201);
      const data = (await resp.json()) as Record<string, any>;
      expect(data).toHaveProperty('client_id');
      expect(data).toHaveProperty('client_secret');
      expect(data.token_endpoint_auth_method).toBe('client_secret_post');
    });
  });

  describe('401 WWW-Authenticate Headers', () => {
    it('should use resource_metadata parameter (not resource)', async () => {
      const req = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
        }),
      });

      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(401);
      const wwwAuth = resp.headers.get('www-authenticate');
      expect(wwwAuth).toBeTruthy();
      expect(wwwAuth).toContain('resource_metadata=');
      expect(wwwAuth).toMatch(/resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource\/mcp"/);
      expect(wwwAuth).not.toContain('resource="');
    });

    it('should expose WWW-Authenticate via CORS', async () => {
      const req = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
        }),
      });

      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(401);
      const exposeHeaders = resp.headers.get('access-control-expose-headers');
      expect(exposeHeaders).toBeTruthy();
      expect(exposeHeaders?.toLowerCase()).toContain('www-authenticate');
    });
  });

  describe('CORS Preflight', () => {
    it('should expose WWW-Authenticate in OPTIONS response', async () => {
      const req = new Request('https://example.com/mcp', {
        method: 'OPTIONS',
      });

      const resp = await worker.fetch(req, env, ctx);
      expect(resp.status).toBe(200);
      const exposeHeaders = resp.headers.get('access-control-expose-headers');
      expect(exposeHeaders).toBeTruthy();
      expect(exposeHeaders?.toLowerCase()).toContain('www-authenticate');
    });
  });
});
