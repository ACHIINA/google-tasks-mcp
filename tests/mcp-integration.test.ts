import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MCPHTTPHandler } from '../src/mcp-http';
import { OAuthServer } from '../src/oauth-server';
import { AuthManager } from '../src/auth';
import type { Env } from '../src/types';

global.fetch = vi.fn();

describe('MCP Integration', () => {
  let mockEnv: Env;
  let oauthServer: OAuthServer;
  let authManager: AuthManager;
  let mcpHandler: MCPHTTPHandler;
  const baseUrl = 'https://example.com';
  let validAccessToken: string;

  beforeEach(async () => {
    mockEnv = {
      API_TOKENS: 'test-static-token',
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
    authManager = new AuthManager(mockEnv);
    mcpHandler = new MCPHTTPHandler(mockEnv, oauthServer, authManager, baseUrl);

    const tokens = await oauthServer.createAccessToken('client_123', 'user@example.com', 'tasks');
    validAccessToken = tokens.access_token;

    const validTokenHash = await oauthServer.hashToken(validAccessToken);

    (mockEnv.TOKENS.get as any).mockImplementation(async (key: string) => {
      if (key === 'google_tokens') {
        return JSON.stringify({
          access_token: 'google-access-token',
          refresh_token: 'google-refresh-token',
          expires_at: Date.now() + 3600000,
          email: 'user@example.com',
        });
      }
      if (key === `access_token:${validTokenHash}`) {
        const tokenData = {
          client_id: 'client_123',
          user_email: 'user@example.com',
          scope: 'tasks',
          created_at: Date.now(),
          expires_at: Date.now() + 3600000,
        };
        return JSON.stringify(tokenData);
      }
      return null;
    });
  });

  describe('Authentication', () => {
    it('should return 401 without authorization header', async () => {
      const request = new Request('https://example.com/mcp', {
        method: 'POST',
        body: JSON.stringify({ jsonrpc: '2.0', method: 'initialize', id: 1 }),
      });

      const response = await mcpHandler.handleRequest(request);
      expect(response.status).toBe(401);
      expect(response.headers.get('WWW-Authenticate')).toContain('Bearer');
      expect(response.headers.get('WWW-Authenticate')).toContain('resource_metadata=');
    });

    it('should return 401 with invalid token', async () => {
      const request = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { Authorization: 'Bearer invalid-token' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'initialize', id: 1 }),
      });

      const response = await mcpHandler.handleRequest(request);
      expect(response.status).toBe(401);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe('invalid_token');
    });

    it('should accept valid OAuth token', async () => {
      const request = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validAccessToken}` },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'initialize', id: 1 }),
      });

      const response = await mcpHandler.handleRequest(request);
      expect(response.status).toBe(200);
    });
  });

  describe('JSON-RPC Protocol', () => {
    it('should handle initialize request', async () => {
      const request = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validAccessToken}` },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'initialize',
          id: 1,
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'test-client', version: '1.0.0' },
          },
        }),
      });

      const response = await mcpHandler.handleRequest(request);
      expect(response.status).toBe(200);

      const body = (await response.json()) as any;
      expect(body.jsonrpc).toBe('2.0');
      expect(body.id).toBe(1);
      expect(body.result.protocolVersion).toBe('2024-11-05');
      expect(body.result.capabilities).toHaveProperty('tools');
      expect(body.result.serverInfo).toHaveProperty('name');
      expect(body.result.serverInfo.name).toBe('google-tasks-server');
    });

    it('should handle tools/list request', async () => {
      const request = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validAccessToken}` },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'tools/list',
          id: 2,
        }),
      });

      const response = await mcpHandler.handleRequest(request);
      expect(response.status).toBe(200);

      const body = (await response.json()) as any;
      expect(body.jsonrpc).toBe('2.0');
      expect(body.id).toBe(2);
      expect(body.result.tools).toBeInstanceOf(Array);
      expect(body.result.tools.length).toBe(7);
      expect(body.result.tools[0].name).toBe('list_tasklists');
      expect(body.result.tools[0].inputSchema).toHaveProperty('type');
    });

    it('should handle tools/call request', async () => {
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => ({
          items: [
            {
              id: 'list1',
              title: 'My Tasks',
              kind: 'tasks#taskList',
              updated: '2024-01-01T00:00:00.000Z',
            },
          ],
        }),
      });

      const request = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validAccessToken}` },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'tools/call',
          id: 3,
          params: {
            name: 'list_tasklists',
            arguments: {},
          },
        }),
      });

      const response = await mcpHandler.handleRequest(request);
      expect(response.status).toBe(200);

      const body = (await response.json()) as any;
      expect(body.jsonrpc).toBe('2.0');
      expect(body.id).toBe(3);
      expect(body.result.content).toBeInstanceOf(Array);
      expect(body.result.content[0].type).toBe('text');
      const result = JSON.parse(body.result.content[0].text);
      expect(result).toBeInstanceOf(Array);
      expect(result[0].title).toBe('My Tasks');
    });

    it('should return error for unknown method', async () => {
      const request = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validAccessToken}` },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'unknown/method',
          id: 4,
        }),
      });

      const response = await mcpHandler.handleRequest(request);
      expect(response.status).toBe(200);

      const body = (await response.json()) as any;
      expect(body.jsonrpc).toBe('2.0');
      expect(body.id).toBe(4);
      expect(body.error).toBeDefined();
      expect(body.error.code).toBe(-32601);
      expect(body.error.message).toContain('Method not found');
    });
  });

  describe('Complete Flow: initialize -> tools/list -> tools/call', () => {
    it('should successfully execute a complete MCP session', async () => {
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => ({
          items: [{ id: 'list1', title: 'Tasks', kind: 'tasks#taskList', updated: '2024-01-01T00:00:00.000Z' }],
        }),
      });

      const initRequest = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validAccessToken}` },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'initialize',
          id: 1,
          params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
        }),
      });

      const initResponse = await mcpHandler.handleRequest(initRequest);
      expect(initResponse.status).toBe(200);
      const initBody = (await initResponse.json()) as any;
      expect(initBody.result.serverInfo.name).toBe('google-tasks-server');

      const toolsRequest = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validAccessToken}` },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'tools/list',
          id: 2,
        }),
      });

      const toolsResponse = await mcpHandler.handleRequest(toolsRequest);
      expect(toolsResponse.status).toBe(200);
      const toolsBody = (await toolsResponse.json()) as any;
      expect(toolsBody.result.tools.length).toBe(7);

      const callRequest = new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validAccessToken}` },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'tools/call',
          id: 3,
          params: { name: 'list_tasklists', arguments: {} },
        }),
      });

      const callResponse = await mcpHandler.handleRequest(callRequest);
      expect(callResponse.status).toBe(200);
      const callBody = (await callResponse.json()) as any;
      expect(callBody.result.content[0].type).toBe('text');

      console.log('✓ Complete MCP session flow successful');
    });
  });
});
