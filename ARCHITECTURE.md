# Google Tasks MCP Server - Architecture Summary

## Overview

A remote MCP (Model Context Protocol) server for Google Tasks, deployed on Cloudflare Workers. Implements a complete OAuth 2.1 authorization server with:
1. **MCP over SSE** with OAuth 2.1, Dynamic Client Registration, and PKCE (S256) - primary path for ChatGPT/Dots, Grok Bot, and other MCP clients
2. **REST API** with bearer token auth and OpenAPI 3.1.0 spec (secondary/fallback for non-MCP clients)

## Architecture

### Core Components

1. **OAuth 2.1 Authorization Server** (`src/oauth-server.ts`)
   - **Dynamic Client Registration (DCR)**: `/oauth/register` endpoint allows MCP clients (ChatGPT, Grok Bot) to automatically register as OAuth clients
   - **PKCE (S256)**: Proof Key for Code Exchange with SHA-256 challenge method
   - **Authorization endpoint**: `/oauth/authorize` with state management and code challenge validation
   - **Token endpoint**: `/oauth/token` supporting authorization_code and refresh_token grants
   - **Well-known metadata**: `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource`
   - Stores registered clients, authorization codes, access tokens, and refresh tokens in Cloudflare KV
   - Validates redirect URIs (supports exact match and wildcard patterns)
   - Client authentication via Basic Auth or client_secret_post

2. **Google OAuth Integration** (`src/oauth.ts`)
   - Google OAuth as upstream identity provider for user authentication
   - Exchanges Google authorization codes for access/refresh tokens
   - Automatic token refresh before expiry
   - Email allowlist enforcement (only configured emails can authorize)
   - Bridges MCP OAuth flow to Google authentication
   - Pending state management for multi-step flows

3. **MCP over SSE** (`src/mcp-sse.ts`)
   - Implements Streamable HTTP transport (Server-Sent Events)
   - OAuth token validation (supports both OAuth 2.1 tokens and static bearer tokens)
   - JSON-RPC message handling for MCP protocol
   - Proper WWW-Authenticate headers on 401 responses
   - CORS support for cross-origin requests
   - Direct implementation of MCP tools (bypasses SDK's handleRequest due to compatibility)

4. **Bearer Token Auth** (`src/auth.ts`)
   - Multiple token support (comma-separated or `name:token` pairs in `API_TOKENS` env var)
   - Constant-time token comparison to prevent timing attacks
   - Shared Google token refresh logic
   - Token sanitization for logging (never logs bearer tokens)

3. **Google Tasks Client** (`src/tasks.ts`)
   - Thin wrapper around Google Tasks API v1
   - Handles all CRUD operations on task lists and tasks
   - Proper error handling with Google API error messages
   - Note: Due dates are date-only (time component is ignored by Google)

5. **REST API** (`src/api.ts`)
   - Standard HTTP endpoints mirroring MCP tools
   - Bearer token authentication (validates against `API_TOKENS`)
   - Uses stored Google tokens (requires one-time OAuth flow first)
   - Returns JSON responses with proper error codes

6. **OpenAPI Specification** (`src/openapi.ts`)
   - OpenAPI 3.1.0 format
   - Absolute server URLs derived from request host
   - Concise descriptions (<300 chars)
   - Bearer auth security scheme
   - Served at `/openapi.json` with CORS headers
   - Secondary path; primary integration is via MCP OAuth

7. **Main Worker** (`src/index.ts`)
   - Implements complete OAuth 2.1 server endpoints:
     - `POST /oauth/register` - Dynamic Client Registration
     - `GET /oauth/authorize` - Authorization with PKCE
     - `GET /oauth/callback` - Google OAuth callback
     - `POST /oauth/token` - Token exchange and refresh
   - Routes MCP requests to SSE transport (`/mcp`, `/sse`)
   - Serves OAuth metadata endpoints
   - Routes REST API requests
   - Serves home page, OpenAPI spec, and privacy policy
   - CORS handling for OPTIONS requests

### Data Storage

- **Cloudflare KV**: Stores all authentication and authorization data
  - `google_tokens`: Single user's Google credentials (access token, refresh token, expiry, email)
  - `oauth_client:{client_id}`: Registered OAuth clients (from DCR)
  - `auth_code:{code}`: Authorization codes (10-minute TTL)
  - `access_token:{token}`: MCP access tokens (1-hour TTL)
  - `refresh_token:{token}`: MCP refresh tokens (no expiry)
  - `pending_oauth:{state}`: Temporary OAuth flow state (10-minute TTL)
  - All tokens encrypted at rest by Cloudflare
  - Automatic expiration via TTL for temporary items

### Security

1. **Email Allowlist**: Only emails in `ALLOWED_EMAILS` can complete OAuth flow with Google
2. **PKCE (S256)**: Code challenge prevents authorization code interception attacks
3. **Dynamic Client Registration**: Clients auto-register with unique credentials
4. **Redirect URI Validation**: Strict validation with wildcard support
5. **Token Storage**: All tokens stored in KV, encrypted at rest by Cloudflare
6. **Token Expiration**: Access tokens expire after 1 hour; refresh tokens persist
7. **API Tokens**: Static bearer tokens for REST API, constant-time comparison
8. **HTTPS Only**: All traffic over HTTPS (enforced by Cloudflare Workers)
9. **WWW-Authenticate Headers**: Proper OAuth error responses with metadata links
10. **No Token Logging**: All tokens redacted in logs

## Manual Steps Required by User

### 1. Google Cloud Project Setup
- Create project
- Enable Google Tasks API
- Configure OAuth consent screen (External type)
  - Add scope: `https://www.googleapis.com/auth/tasks`
  - Add user to test users
  - **Publish to production** to prevent 7-day token expiry
- Create OAuth client (Web application)
  - Add redirect URI: `https://<worker-url>/oauth/callback`
- Note down Client ID and Client Secret

### 2. Cloudflare Workers Setup
- Create Cloudflare account (free tier)
- Install Node.js 18+ and Wrangler CLI
- Clone/download project
- Create KV namespace: `wrangler kv:namespace create TOKENS`
- Update `wrangler.toml` with KV namespace IDs

### 3. Set Secrets
```bash
wrangler secret put GOOGLE_CLIENT_ID
wrangler secret put GOOGLE_CLIENT_SECRET
wrangler secret put COOKIE_ENCRYPTION_KEY  # 32-byte hex string
wrangler secret put ALLOWED_EMAILS  # comma-separated emails
wrangler secret put API_TOKENS  # comma-separated tokens or name:token pairs
```

### 4. Deploy
```bash
wrangler deploy
```

### 5. Connect Google Account (One-Time)
Visit `https://<worker-url>/oauth/authorize` to authorize and store Google tokens.
This step is required before REST API or MCP will work.

### 6. Update OAuth Redirect URI
Update the Google Cloud Console OAuth client redirect URI to match the deployed worker URL.

## Client Integration

### ChatGPT
**Primary path: MCP with OAuth 2.1**

1. Settings → Plugins/MCP Servers → Add custom MCP server
2. Enter URL: `https://<worker-url>/mcp`
3. ChatGPT performs Dynamic Client Registration automatically
4. OAuth flow: User signs in with Google (allowlisted email)
5. ChatGPT stores OAuth credentials and refreshes tokens automatically

**How it works:**
- ChatGPT calls `/oauth/register` to get client_id/client_secret
- Redirects user to `/oauth/authorize` with PKCE challenge
- User authenticates with Google → server redirects back to ChatGPT with code
- ChatGPT exchanges code for access_token at `/oauth/token` (verifies PKCE)
- Access MCP endpoints at `/mcp` with `Authorization: Bearer <access_token>`

### AI Assistants
**Primary path: MCP with OAuth 2.1 (same as ChatGPT)**

1. Add custom MCP server: `https://<worker-url>/mcp`
2. Select OAuth 2.1 authentication
3. AI assistant performs DCR and OAuth flow automatically
4. User signs in with Google when prompted

**Fallback: Static bearer token**
- Use API token from `API_TOKENS` environment variable
- Less secure, no dynamic registration

### Google Antigravity (Gemini)
**OAuth or bearer token**

```json
{
  "mcpServers": {
    "google-tasks": {
      "url": "https://<worker-url>/mcp",
      "auth": { "type": "oauth2" }
    }
  }
}
```

### cURL Example
```bash
curl -H "Authorization: Bearer <token>" \
  https://<worker-url>/api/tasklists
```

## Implementation Notes

### OAuth 2.1 Compliance
- **Dynamic Client Registration**: Fully implemented per RFC 7591
- **PKCE**: S256 method required for all authorization_code grants
- **Token Endpoint Auth**: Supports client_secret_post and client_secret_basic
- **Metadata Discovery**: Both authorization server and protected resource metadata endpoints
- **Redirect URI Validation**: Exact match and wildcard patterns
- **WWW-Authenticate**: Proper OAuth error responses per RFC 6750

### MCP over SSE
- Direct JSON-RPC implementation (SDK compatibility limitations)
- Event stream format: `data: <json>\n\n`
- Bearer token validation supports both OAuth tokens and static API tokens
- CORS enabled for cross-origin access

### Notes
Various AI assistants can connect via MCP OAuth. The REST API + OpenAPI path is secondary; prefer MCP OAuth when available.

### Token Expiry
- **Google tokens**: Publish app to "Production" to prevent 7-day expiry (unverified app warning is expected for personal use)
- **MCP access tokens**: 1-hour expiry, refreshed automatically via refresh_token grant
- **MCP refresh tokens**: No expiry, manually revocable
- **API tokens**: No expiry, manual rotation recommended

### Limitations & Considerations

1. **Single Google Account**: Current design stores one `google_tokens` entry. All MCP clients share this Google account's Tasks data. Multi-user support would require per-user token storage keyed by email.

2. **Rate Limiting**: No rate limiting implemented. Cloudflare Workers has built-in DDoS protection, but per-user rate limits could be added if needed.

3. **Client Secret Rotation**: Registered clients store secrets in KV. No automatic rotation; manual cleanup required for stale clients.

4. **Redirect URI Wildcards**: Supports `/*` suffix for flexibility. More restrictive patterns could be added if needed.

5. **CORS**: Currently allows all origins (`*`). Could be restricted to specific domains if needed.

## Testing

- 54 unit tests covering all major components
- Tests use mocked fetch for Google APIs
- Test coverage:
  - OAuth 2.1 server: DCR, PKCE verification, token generation/validation, redirect URI validation
  - Bearer token auth: validation, constant-time comparison, allowlist enforcement
  - Google Tasks API: all CRUD operations with error handling
  - REST API: authentication, all endpoints, error cases
  - Token sanitization for logs

No end-to-end OAuth flow test yet (would require mocking Google OAuth).

## Development

```bash
npm install
npm run typecheck  # TypeScript type checking
npm test          # Run unit tests
npm run lint      # ESLint
wrangler dev      # Local development (OAuth won't work without public URL)
wrangler deploy   # Deploy to Cloudflare
```

## Maintenance

### Revoking Access
1. User: Google Account Permissions page → Remove app access
2. Admin: `wrangler kv:key delete google_tokens --namespace-id=<id>`

### Rotating API Tokens
```bash
wrangler secret put API_TOKENS
# Enter new comma-separated tokens, excluding revoked ones
```

### Monitoring
- Check Cloudflare Workers dashboard for logs and metrics
- Look for `google_tokens` key in KV to verify OAuth connection
- Test endpoints with curl to verify functionality
