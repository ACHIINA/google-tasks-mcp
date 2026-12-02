# Google Tasks MCP Server - Setup Checklist

**Note**: This is a personal project provided as-is with no warranty or support.

## Prerequisites
- Node.js 18+ installed
- Cloudflare account (free tier)
- Google account for testing

## Setup Steps

### 1. Google Cloud Project
```bash
# 1.1 Create project at https://console.cloud.google.com/
# 1.2 Enable Google Tasks API
# 1.3 Configure OAuth consent screen:
#     - Type: External
#     - Add scope: https://www.googleapis.com/auth/tasks
#     - Add your email as test user
#     - **IMPORTANT**: Publish to Production (Testing mode expires tokens after 7 days)
# 1.4 Create OAuth client (Web application)
#     - Add redirect URI: https://YOUR-WORKER-NAME.workers.dev/oauth/callback
#     - Note: Update this after deployment with actual worker URL
#     - Save Client ID and Client Secret
```

### 2. Install Dependencies
```bash
cd mcp-google-tasks-server
npm install
```

### 3. Create Cloudflare KV Namespace
```bash
# Create production namespace
npx wrangler kv namespace create TOKENS

# Update wrangler.toml with the returned ID:
# [[kv_namespaces]]
# binding = "TOKENS"
# id = "<paste-id-here>"

# Create preview namespace
npx wrangler kv namespace create TOKENS --preview

# Update wrangler.toml preview_id with returned ID
```

### 4. Set Secrets
```bash
# Google OAuth credentials
npx wrangler secret put GOOGLE_CLIENT_ID
# Paste your Google Client ID and press Enter

npx wrangler secret put GOOGLE_CLIENT_SECRET
# Paste your Google Client Secret and press Enter

# Cookie encryption key (generate with openssl)
openssl rand -hex 32
npx wrangler secret put COOKIE_ENCRYPTION_KEY
# Paste the generated 64-character hex string and press Enter

# Allowed email addresses (your Google account)
npx wrangler secret put ALLOWED_EMAILS
# Enter: you@example.com (or comma-separated list)

# API tokens (optional, for REST API fallback)
openssl rand -base64 32
npx wrangler secret put API_TOKENS
# Paste the generated token (optional: name:token format for multiple)
```

### 5. Deploy
```bash
npx wrangler deploy

# Note your worker URL, e.g.:
# https://YOUR_SUBDOMAIN.workers.dev
```

### 6. Update Google OAuth Redirect URI
```bash
# Go to Google Cloud Console → APIs & Services → Credentials
# Edit your OAuth client
# Update redirect URI with actual worker URL:
# https://YOUR_SUBDOMAIN.workers.dev/oauth/callback
# Save
```

### 7. Connect Google Account (One-Time)
```bash
# Visit in browser:
# https://YOUR-WORKER-URL.workers.dev/oauth/authorize

# Sign in with your Google account (must be in ALLOWED_EMAILS)
# Grant permissions
# You should see "Google account connected successfully!"
```

### 8. Connect AI Clients

#### ChatGPT
- Official doc: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
- Settings → Plugins/MCP Servers → Add custom server
- URL: `https://YOUR_SUBDOMAIN.workers.dev/mcp`
- ChatGPT handles OAuth flow automatically

#### AI Assistant
- AI Assistant Settings → MCP Servers → Add Server
- URL: `https://YOUR_SUBDOMAIN.workers.dev/mcp`
- Select OAuth 2.1 authentication
- Follow OAuth flow

#### Verification
Test in ChatGPT or your AI assistant:
- "List my task lists"
- "Create a task called 'Test' in my default list"

## Required Secrets Summary
```bash
GOOGLE_CLIENT_ID          # From Google Cloud Console
GOOGLE_CLIENT_SECRET      # From Google Cloud Console
COOKIE_ENCRYPTION_KEY     # 64-char hex (openssl rand -hex 32)
ALLOWED_EMAILS            # you@example.com
API_TOKENS                # Optional: for REST API fallback
```

## Required KV Namespaces
```toml
[[kv_namespaces]]
binding = "TOKENS"
id = "<your-production-id>"
preview_id = "<your-preview-id>"
```

## Troubleshooting

### "Email not in allowlist"
- Check ALLOWED_EMAILS secret matches your Google email exactly
- Use: `npx wrangler secret list` to verify secrets are set

### "Token expired after 7 days"
- Publish OAuth consent screen to Production (not Testing mode)
- Google Cloud Console → APIs & Services → OAuth consent screen → Publish App

### "Invalid redirect_uri"
- Ensure exact match between Google Console and worker URL
- No trailing slashes
- Must use deployed worker URL (not localhost)

### Worker not deploying
- Check KV namespace IDs in wrangler.toml
- Verify all secrets are set: `npx wrangler secret list`
- Try: `npx wrangler deploy --dry-run` first

## Development

```bash
npm run typecheck    # TypeScript type checking
npm test            # Run 62 unit tests
npm run lint        # ESLint
npx wrangler dev    # Local development (OAuth won't work without public URL)
```

## Security Notes
- Only emails in ALLOWED_EMAILS can authorize
- OAuth tokens hashed (SHA-256) before storage
- PKCE (S256) required for all authorization flows
- Refresh tokens rotated on use
- Email verification checked on Google callback
