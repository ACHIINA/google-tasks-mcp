import { OAuthManager } from './oauth';
import { OAuthServer } from './oauth-server';
import { RestAPI } from './api';
import { MCPHTTPHandler } from './mcp-http';
import { AuthManager } from './auth';
import { getOpenAPISpec } from './openapi';
import type { Env, PendingOAuthState } from './types';

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const baseUrl = `${url.protocol}//${url.host}`;
    const oauthManager = new OAuthManager(env, baseUrl);
    const oauthServer = new OAuthServer(env, baseUrl);
    const authManager = new AuthManager(env);

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Expose-Headers': 'WWW-Authenticate',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    if (url.pathname === '/.well-known/oauth-protected-resource') {
      return new Response(JSON.stringify(await oauthServer.getWellKnownResourceMetadata(), null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    if (url.pathname === '/.well-known/oauth-protected-resource/mcp') {
      return new Response(JSON.stringify(await oauthServer.getWellKnownResourceMetadata(`${baseUrl}/mcp`), null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    if (url.pathname === '/.well-known/oauth-authorization-server' ||
        url.pathname === '/.well-known/oauth-authorization-server/mcp' ||
        url.pathname === '/.well-known/openid-configuration') {
      return new Response(
        JSON.stringify(await oauthServer.getWellKnownAuthorizationServerMetadata(), null, 2),
        {
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          },
        }
      );
    }

    if (url.pathname === '/oauth/register' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          redirect_uris: string[];
          client_name?: string;
          grant_types?: string[];
          response_types?: string[];
        };

        const client = await oauthServer.registerClient(body);

        const responseBody: any = {
          client_id: client.client_id,
          client_name: client.client_name,
          redirect_uris: client.redirect_uris,
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: client.token_endpoint_auth_method || 'client_secret_post',
        };

        if (client.client_secret) {
          responseBody.client_secret = client.client_secret;
        }

        return new Response(
          JSON.stringify(responseBody),
          {
            status: 201,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
            },
          }
        );
      } catch (error) {
        return new Response(
          JSON.stringify({
            error: 'invalid_request',
            error_description: error instanceof Error ? error.message : 'Invalid registration request',
          }),
          {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
    }

    if (url.pathname === '/oauth/authorize' && request.method === 'GET') {
      const clientId = url.searchParams.get('client_id');
      const redirectUri = url.searchParams.get('redirect_uri');
      const codeChallenge = url.searchParams.get('code_challenge');
      const codeChallengeMethod = url.searchParams.get('code_challenge_method');
      const mcpState = url.searchParams.get('state');
      const responseType = url.searchParams.get('response_type');

      if (responseType !== 'code') {
        return new Response('Unsupported response_type', { status: 400 });
      }

      if (!clientId || !redirectUri) {
        return new Response('Missing required parameters', { status: 400 });
      }

      if (codeChallenge && codeChallengeMethod !== 'S256') {
        return new Response('Only S256 code_challenge_method is supported', { status: 400 });
      }

      const isValidRedirect = await oauthServer.validateRedirectUri(clientId, redirectUri);
      if (!isValidRedirect) {
        return new Response('Invalid redirect_uri for this client', { status: 400 });
      }

      const oauthState = oauthServer.generateSecret();
      const googleAuthUrl = oauthManager.getAuthorizationUrl(oauthState);

      const pendingState: PendingOAuthState = {
        oauth_state: oauthState,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge || undefined,
        mcp_state: mcpState || undefined,
        created_at: Date.now(),
      };

      await oauthManager.savePendingState(pendingState);

      return Response.redirect(googleAuthUrl, 302);
    }

    if (url.pathname === '/oauth/callback') {
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');

      if (!code || !state) {
        return new Response('Invalid OAuth callback', { status: 400 });
      }

      try {
        const pendingState = await oauthManager.getPendingState(state);
        if (!pendingState) {
          return new Response('Invalid or expired state', { status: 400 });
        }

        const tokens = await oauthManager.exchangeCode(code);
        await env.TOKENS.put('google_tokens', JSON.stringify(tokens));

        if (pendingState.client_id && pendingState.redirect_uri) {
          const authCode = await oauthServer.createAuthorizationCode(
            pendingState.client_id,
            pendingState.redirect_uri,
            pendingState.code_challenge || '',
            tokens.email,
            'tasks'
          );

          await oauthManager.deletePendingState(state);

          const redirectUrl = new URL(pendingState.redirect_uri);
          redirectUrl.searchParams.set('code', authCode);
          if (pendingState.mcp_state) {
            redirectUrl.searchParams.set('state', pendingState.mcp_state);
          }

          return Response.redirect(redirectUrl.toString(), 302);
        } else {
          await oauthManager.deletePendingState(state);

          return new Response(
            `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Success</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 600px; margin: 100px auto; padding: 0 20px; text-align: center; }
    .success { color: #0f9d58; font-size: 24px; margin-bottom: 20px; }
  </style>
</head>
<body>
  <div class="success">✓ Google account connected successfully!</div>
  <p>Your Google Tasks account (${tokens.email}) is now connected.</p>
  <p>You can close this window.</p>
  <p><a href="/">Back to home</a></p>
</body>
</html>
            `,
            { headers: { 'Content-Type': 'text/html' } }
          );
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        return new Response(`OAuth error: ${message}`, { status: 500 });
      }
    }

    if (url.pathname === '/oauth/token' && request.method === 'POST') {
      try {
        const contentType = request.headers.get('content-type') || '';
        let body: Record<string, string> = {};

        if (contentType.includes('application/x-www-form-urlencoded')) {
          const formData = await request.formData();
          for (const [key, value] of formData.entries()) {
            body[key] = value.toString();
          }
        } else {
          body = (await request.json()) as Record<string, string>;
        }

        const grantType = body.grant_type;
        let clientId = body.client_id;
        let clientSecret = body.client_secret;

        const authHeader = request.headers.get('authorization');
        if (authHeader) {
          const basicAuth = oauthServer.parseBasicAuth(authHeader);
          if (basicAuth) {
            clientId = basicAuth.username;
            clientSecret = basicAuth.password;
          }
        }

        if (!clientId) {
          return new Response(
            JSON.stringify({
              error: 'invalid_request',
              error_description: 'client_id is required',
            }),
            {
              status: 400,
              headers: {
                'Content-Type': 'application/json',
              },
            }
          );
        }

        const client = await oauthServer.getClient(clientId);
        if (!client) {
          return new Response(
            JSON.stringify({
              error: 'invalid_client',
              error_description: 'Unknown client',
            }),
            {
              status: 401,
              headers: {
                'Content-Type': 'application/json',
                'WWW-Authenticate': `Bearer realm="${baseUrl}", error="invalid_client"`,
              },
            }
          );
        }

        // Public clients (token_endpoint_auth_method = "none") don't need a secret
        const isPublicClient = client.token_endpoint_auth_method === 'none';
        if (!isPublicClient) {
          if (!clientSecret || client.client_secret !== clientSecret) {
            return new Response(
              JSON.stringify({
                error: 'invalid_client',
                error_description: 'Invalid client credentials',
              }),
              {
                status: 401,
                headers: {
                  'Content-Type': 'application/json',
                  'WWW-Authenticate': `Bearer realm="${baseUrl}", error="invalid_client"`,
                },
              }
            );
          }
        }

        if (grantType === 'authorization_code') {
          const code = body.code;
          const redirectUri = body.redirect_uri;
          const codeVerifier = body.code_verifier;

          if (!code || !redirectUri) {
            return new Response(
              JSON.stringify({
                error: 'invalid_request',
                error_description: 'Missing required parameters',
              }),
              {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
              }
            );
          }

          const authCode = await oauthServer.getAuthorizationCode(code);
          if (
            !authCode ||
            authCode.client_id !== clientId ||
            authCode.redirect_uri !== redirectUri
          ) {
            return new Response(
              JSON.stringify({
                error: 'invalid_grant',
                error_description: 'Invalid authorization code',
              }),
              {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
              }
            );
          }

          if (authCode.code_challenge && codeVerifier) {
            const isValid = await oauthServer.verifyPKCE(codeVerifier, authCode.code_challenge);
            if (!isValid) {
              return new Response(
                JSON.stringify({
                  error: 'invalid_grant',
                  error_description: 'Invalid code_verifier',
                }),
                {
                  status: 400,
                  headers: { 'Content-Type': 'application/json' },
                }
              );
            }
          }

          await oauthServer.deleteAuthorizationCode(code);

          const tokens = await oauthServer.createAccessToken(
            clientId,
            authCode.user_email,
            'tasks'
          );

          return new Response(
            JSON.stringify({
              access_token: tokens.access_token,
              token_type: 'Bearer',
              expires_in: tokens.expires_in,
              refresh_token: tokens.refresh_token,
              scope: 'tasks',
            }),
            {
              headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
                Pragma: 'no-cache',
              },
            }
          );
        } else if (grantType === 'refresh_token') {
          const refreshToken = body.refresh_token;
          if (!refreshToken) {
            return new Response(
              JSON.stringify({
                error: 'invalid_request',
                error_description: 'Missing refresh_token',
              }),
              {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
              }
            );
          }

          const newTokens = await oauthServer.refreshAccessToken(refreshToken);
          if (!newTokens) {
            return new Response(
              JSON.stringify({
                error: 'invalid_grant',
                error_description: 'Invalid refresh token',
              }),
              {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
              }
            );
          }

          return new Response(
            JSON.stringify({
              access_token: newTokens.access_token,
              token_type: 'Bearer',
              expires_in: newTokens.expires_in,
              refresh_token: newTokens.refresh_token,
              scope: 'tasks',
            }),
            {
              headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
                Pragma: 'no-cache',
              },
            }
          );
        } else {
          return new Response(
            JSON.stringify({
              error: 'unsupported_grant_type',
              error_description: 'Only authorization_code and refresh_token grants are supported',
            }),
            {
              status: 400,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
      } catch (error) {
        console.error('Token endpoint error:', error);
        return new Response(
          JSON.stringify({
            error: 'server_error',
            error_description: 'Internal server error',
          }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
    }

    if (url.pathname === '/mcp') {
      const mcpHandler = new MCPHTTPHandler(env, oauthServer, authManager, baseUrl);
      return mcpHandler.handleRequest(request);
    }

    if (url.pathname === '/') {
      return new Response(
        `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Google Tasks MCP Server</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 800px; margin: 40px auto; padding: 0 20px; line-height: 1.6; }
    h1 { color: #333; }
    .section { margin: 30px 0; padding: 20px; background: #f5f5f5; border-radius: 8px; }
    code { background: #e0e0e0; padding: 2px 6px; border-radius: 3px; font-family: 'Monaco', monospace; }
    a { color: #1a73e8; }
    .endpoint { margin: 10px 0; }
  </style>
</head>
<body>
  <h1>Google Tasks MCP Server</h1>
  
  <div class="section">
    <h2>OAuth 2.1 MCP Server</h2>
    <p>This server supports OAuth 2.1 with PKCE (S256), Dynamic Client Registration, and MCP over SSE.</p>
    <div class="endpoint"><strong>MCP Endpoint:</strong> <code>${baseUrl}/mcp</code></div>
    <div class="endpoint"><strong>OAuth Metadata:</strong> <code>/.well-known/oauth-authorization-server</code></div>
    <div class="endpoint"><strong>Resource Metadata:</strong> <code>/.well-known/oauth-protected-resource</code></div>
  </div>
  
  <div class="section">
    <h2>REST API (Secondary)</h2>
    <div class="endpoint"><strong>GET</strong> <code>/openapi.json</code> - OpenAPI 3.1.0 specification</div>
    <div class="endpoint"><strong>GET</strong> <code>/privacy</code> - Privacy policy</div>
    <div class="endpoint"><strong>GET</strong> <code>/api/tasklists</code> - List task lists</div>
    <div class="endpoint"><strong>GET</strong> <code>/api/tasklists/:id/tasks</code> - List tasks</div>
    <div class="endpoint"><strong>POST</strong> <code>/api/tasklists/:id/tasks</code> - Create task</div>
  </div>
  
  <div class="section">
    <h2>First-Time Setup</h2>
    <p>Connect your Google account: <a href="/oauth/authorize">Authorize</a></p>
  </div>
</body>
</html>
        `,
        {
          headers: { 'Content-Type': 'text/html' },
        }
      );
    }

    if (url.pathname === '/openapi.json') {
      return new Response(JSON.stringify(getOpenAPISpec(baseUrl), null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    if (url.pathname === '/privacy') {
      return new Response(
        `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Privacy Policy - Google Tasks MCP Server</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 800px; margin: 40px auto; padding: 0 20px; line-height: 1.6; color: #333; }
    h1 { color: #1a1a1a; }
    h2 { color: #333; margin-top: 30px; }
    p { margin: 15px 0; }
  </style>
</head>
<body>
  <h1>Privacy Policy</h1>
  <p><strong>Last updated:</strong> December 2, 2024</p>
  
  <h2>Overview</h2>
  <p>This Google Tasks MCP Server is a personal, self-hosted API service that connects AI assistants to your Google Tasks data. It is intended for single-user personal use only.</p>
  
  <h2>Data Collection and Storage</h2>
  <p>When you authorize this service with your Google account:</p>
  <ul>
    <li>Your Google email address is collected to verify you are on the allowlist</li>
    <li>Google OAuth refresh tokens are stored encrypted in Cloudflare KV to maintain API access</li>
    <li>No task content, titles, or notes are stored by this service</li>
    <li>All task data requests are made directly to Google Tasks API in real-time</li>
  </ul>
  
  <h2>Data Usage</h2>
  <p>Your data is used only to:</p>
  <ul>
    <li>Authenticate API requests to Google Tasks on your behalf</li>
    <li>Verify your email is authorized to use this service</li>
    <li>Provide task management functionality to authorized API clients</li>
  </ul>
  
  <h2>Data Sharing</h2>
  <p>No data is shared with third parties. All interactions are between:</p>
  <ul>
    <li>You and this API service</li>
    <li>This API service and Google Tasks API</li>
    <li>Authorized AI clients you configure</li>
  </ul>
  
  <h2>Data Security</h2>
  <ul>
    <li>OAuth tokens are stored encrypted</li>
    <li>All communication uses HTTPS</li>
    <li>Access is restricted to allowlisted email addresses</li>
    <li>Supports OAuth 2.1 with PKCE</li>
  </ul>
  
  <h2>Data Retention and Deletion</h2>
  <p>To delete your data:</p>
  <ul>
    <li>Revoke access in your <a href="https://myaccount.google.com/permissions">Google Account Permissions</a></li>
    <li>Contact the service administrator to delete stored OAuth tokens from KV storage</li>
  </ul>
  
  <h2>Google API Services User Data Policy</h2>
  <p>This application's use of information received from Google APIs adheres to <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
  
  <h2>Contact</h2>
  <p>For questions about this privacy policy or data handling, contact the service administrator who deployed this instance.</p>
</body>
</html>
        `,
        {
          headers: { 'Content-Type': 'text/html' },
        }
      );
    }

    if (url.pathname.startsWith('/api/')) {
      const api = new RestAPI(env);
      return api.handleRequest(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
