# Google Tasks MCP サーバー

このプロジェクトは、Google Tasksに複数のAIアシスタントからアクセスできるようにするリモートMCPサーバーです。**ChatGPT**、**AI assistants**、**Gemini**などのクライアントから利用できます。

---

**English**: This is a remote MCP (Model Context Protocol) server for Google Tasks, deployable on Cloudflare Workers. Supports OAuth 2.1 with PKCE, Dynamic Client Registration, and connects to ChatGPT, AI assistants, and other MCP clients. Personal project provided as-is with no warranty or support.

---

## 概要

**MCP（Model Context Protocol）**とは、AIアシスタントが外部サービスに接続するための標準的な方法です。このサーバーは、AIアシスタントがあなたのGoogle Tasksを読み書きできるようにします。

**Cloudflare Workers**とは、世界中のサーバーでコードを実行できる無料のホスティングサービスです。常に稼働し続け、管理の手間がほとんどありません。

## 主な機能

### OAuth 2.1対応リモートMCPサーバー（主要機能）
- **Dynamic Client Registration（DCR）**: AIクライアントが自動的に登録できます
- **PKCE（S256）**: 安全な認証フロー
- **Streamable HTTP（SSE）**: MCP over Server-Sent Events
- **ChatGPT、Grok Bot、Gemini対応**: 標準OAuth 2.1で複数のクライアントをサポート

### MCPツール
- `list_tasklists` - すべてのタスクリストを表示
- `list_tasks` - タスクリスト内のタスクを表示（完了済み/非表示タスクの表示、期限によるフィルタリング、ページネーション対応）
- `create_task` - 新しいタスクを作成（タイトル、メモ、期限、親タスク/順序指定可能）
- `update_task` - タスクを更新（タイトル、メモ、期限、ステータス）
- `complete_task` - タスクを完了済みにする
- `uncomplete_task` - タスクを未完了に戻す
- `delete_task` - タスクを削除

### REST API（補助機能）
Bearer Token認証を使用した標準的なREST APIも利用可能です。
- `GET /api/tasklists` - タスクリスト一覧
- `GET /api/tasklists/:id/tasks` - タスク一覧
- `POST /api/tasklists/:id/tasks` - タスク作成
- その他のCRUD操作

**注意**: Google Tasksの期限（`due`）は日付のみで、時刻は無視されます。

## 認証とセキュリティ

- サーバーは**OAuth 2.1認証サーバー**として機能します
- **Google OAuth**を上流のID提供者として使用（ユーザーがGoogleでサインイン）
- **Dynamic Client Registration**: AIクライアントは自動的にOAuthクライアントとして登録されます
- **PKCE（S256）**: コード交換の証明鍵で、より安全な認証を実現
- **許可リスト**: 設定したGoogleアカウントのメールアドレス（環境変数`ALLOWED_EMAILS`）のみがアクセスできます
- **トークンの暗号化保存**: すべてのトークンはCloudflare KVに暗号化して保存されます

## セットアップ手順

### 1. Google Cloudプロジェクトの設定

#### 1.1 プロジェクトの作成
1. [Google Cloud Console](https://console.cloud.google.com/)にアクセス
2. 新しいプロジェクトを作成（例: 「My Tasks MCP Server」）
3. **プロジェクトID**をメモしておく

#### 1.2 Google Tasks APIの有効化
1. 左側のメニューから「APIとサービス」→「ライブラリ」を選択
2. 「Google Tasks API」を検索
3. 「有効にする」をクリック

#### 1.3 OAuth同意画面の設定
1. 「APIとサービス」→「OAuth同意画面」を選択
2. ユーザータイプで「外部」を選択（個人用の場合）
3. アプリ情報を入力:
   - アプリ名: 「Google Tasks MCP Server」など
   - ユーザーサポートメール: あなたのメールアドレス
   - 開発者の連絡先情報: あなたのメールアドレス
4. 「スコープ」の設定:
   - 「スコープを追加または削除」をクリック
   - `https://www.googleapis.com/auth/tasks` を追加
5. 「テストユーザー」にあなた自身のGoogleアカウントのメールアドレスを追加

#### 1.4 本番環境への公開（重要）
**注意**: アプリを「テスト」モードのままにすると、更新トークンが7日後に期限切れになります。個人使用の場合は「本番環境」に公開することをお勧めします。

1. OAuth同意画面で「アプリを公開」をクリック
2. 未確認アプリの警告が表示されますが、これは個人使用では正常です
3. 初回ログイン時に「このアプリは確認されていません」という警告が表示されます
4. 「詳細」→「[アプリ名]に移動（安全でない）」をクリックして続行

**なぜ警告が表示されるのか**: Googleの確認プロセスは、多数のユーザーを持つ公開アプリ向けです。個人用アプリの場合、あなた自身がアプリの所有者なので、この警告を安全にスキップできます。

#### 1.5 OAuthクライアントの作成
1. 「APIとサービス」→「認証情報」を選択
2. 「認証情報を作成」→「OAuthクライアントID」をクリック
3. アプリケーションの種類: 「ウェブアプリケーション」
4. 名前: 「MCP Server」など
5. 「承認済みのリダイレクトURI」に以下を追加:
   - `https://YOUR_SUBDOMAIN.workers.dev/oauth/callback`
   - 注: 最初は仮のURLを入力し、Cloudflare Workersをデプロイした後に正確なURLに更新します
   - ChatGPTなどのAIクライアントは、Dynamic Client Registrationを通じて自動的にリダイレクトURIを登録します
6. 「作成」をクリック
7. **クライアントID**と**クライアントシークレット**をメモしておく（後で使用します）

### 2. Cloudflare Workersの設定

#### 2.1 Cloudflareアカウントの作成
1. [Cloudflare](https://cloudflare.com)にアクセスしてアカウントを作成（無料）
2. Workers & Pagesのセクションに移動

#### 2.2 Node.jsとWranglerのインストール
**Node.js**はJavaScriptを実行するための環境です。**Wrangler**はCloudflare Workersを管理するためのコマンドラインツールです。

1. [Node.js](https://nodejs.org/)（バージョン18以上）をインストール
2. ターミナル（Macの場合）またはコマンドプロンプト（Windowsの場合）を開く
3. 以下のコマンドを実行:
   ```bash
   npm install -g wrangler
   ```
4. Cloudflareにログイン:
   ```bash
   wrangler login
   ```
   ブラウザが開き、Cloudflareアカウントへのアクセスを許可するよう求められます

#### 2.3 プロジェクトのセットアップ
1. このリポジトリをクローン（ダウンロード）するか、コードファイルをダウンロード
2. ターミナルでプロジェクトのディレクトリに移動:
   ```bash
   cd path/to/mcp-google-tasks-server
   ```
3. 依存関係をインストール:
   ```bash
   npm install
   ```

#### 2.4 KVネームスペースの作成
**KV（Key-Value）ストレージ**は、データを保存するためのCloudflareのデータベースのようなものです。ここにGoogleのトークンとOAuthクライアント情報を保存します。

1. KVネームスペースを作成:
   ```bash
   wrangler kv:namespace create TOKENS
   ```
2. 本番用のIDが表示されるので、`wrangler.toml`ファイルの`id`を更新:
   ```toml
   [[kv_namespaces]]
   binding = "TOKENS"
   id = "ここに表示されたIDを貼り付け"
   ```
3. プレビュー用のネームスペースも作成:
   ```bash
   wrangler kv:namespace create TOKENS --preview
   ```
4. `wrangler.toml`の`preview_id`も更新

#### 2.5 シークレットの設定
**シークレット**は、パスワードのような機密情報を安全に保存する方法です。

1. Googleクライアント情報を設定:
   ```bash
   wrangler secret put GOOGLE_CLIENT_ID
   # 表示されたら、メモしておいたクライアントIDを貼り付けてEnter

   wrangler secret put GOOGLE_CLIENT_SECRET
   # 表示されたら、クライアントシークレットを貼り付けてEnter
   ```

2. Cookie暗号化キーを生成して設定:
   ```bash
   # Macの場合:
   openssl rand -hex 32
   
   # Windowsの場合（PowerShell）:
   -join ((1..32) | ForEach-Object { "{0:X2}" -f (Get-Random -Maximum 256) })
   
   # 生成された32バイトの16進数文字列をコピー
   wrangler secret put COOKIE_ENCRYPTION_KEY
   # 貼り付けてEnter
   ```

3. 許可するメールアドレスを設定（あなたのGoogleアカウント）:
   ```bash
   wrangler secret put ALLOWED_EMAILS
   # あなたのメールアドレスを入力（複数の場合はカンマ区切り）
   # 例: you@example.com,another@example.com
   ```

4. APIトークンを生成して設定（REST API用、オプション）:
   ```bash
   # ランダムなトークンを生成（Macの場合）:
   openssl rand -base64 32
   
   # 生成されたトークンをコピー
   wrangler secret put API_TOKENS
   # トークンを貼り付けてEnter
   # 複数のトークンを設定する場合: token1,grokbot:token2,custom:token3
   ```

#### 2.6 デプロイ
1. ワーカーをデプロイ:
   ```bash
   wrangler deploy
   ```
2. デプロイが成功すると、URLが表示されます（例: `https://YOUR_SUBDOMAIN.workers.dev`）
3. このURLをメモしておく

#### 2.7 OAuth リダイレクトURIの更新（オプション）
Dynamic Client Registrationを使用する場合、ChatGPTやGrok Botは自動的にリダイレクトURIを登録します。ただし、手動で接続する場合は、Google Cloud Consoleで実際のWorkers URLを追加してください。

1. [Google Cloud Console](https://console.cloud.google.com/)に戻る
2. 「APIとサービス」→「認証情報」
3. 作成したOAuthクライアントIDをクリック
4. 「承認済みのリダイレクトURI」に追加:
   - `https://YOUR_SUBDOMAIN.workers.dev/oauth/callback`
5. 「保存」をクリック

### 3. Google アカウントの接続（初回のみ）

**注意**: ChatGPTやGrok BotなどのMCPクライアントは、OAuth認証フローを自動的に処理します。このステップは、REST APIを使用する場合、またはトラブルシューティングのためにGoogleアカウントが接続されているか確認したい場合にのみ必要です。

手動で接続する場合:

1. ブラウザで以下のURLにアクセス:
   ```
   https://YOUR_SUBDOMAIN.workers.dev/oauth/authorize
   ```
2. Googleのログイン画面が表示されます
3. 許可リストに追加したGoogleアカウントでログイン
4. アプリが未確認であることの警告が表示された場合:
   - 「詳細」をクリック
   - 「[アプリ名]に移動（安全でない）」をクリック
5. アクセス許可を確認し、「許可」をクリック
6. 「Google account connected successfully!」というメッセージが表示されれば完了

**MCPクライアント（ChatGPT、Grok Bot）を使用する場合**: このステップをスキップし、直接クライアントからサーバーに接続してください。クライアントが自動的にOAuth認証を処理します。

## 使い方

### ChatGPT（Dotsを含む）での設定

**公式ドキュメント**: [Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

**注意**: 以下の手順は、2024年12月時点の情報に基づいています。ChatGPTのMCP接続機能は開発中の可能性があり、実際のUIや手順は異なる場合があります。最新の情報は上記の公式ドキュメントを参照してください。

#### 設定手順（推定）

ChatGPTでカスタムMCPサーバーを追加するには（正確なUIは確認が必要）:

1. ChatGPTの設定またはプラグイン画面を開く
2. カスタムMCPサーバーまたはコネクターの追加オプションを探す
3. サーバーURLを入力:
   ```
   https://YOUR_SUBDOMAIN.workers.dev/mcp
   ```
4. ChatGPTが自動的にOAuth 2.1フローを開始:
   - Dynamic Client Registration（自動）
   - Googleログイン画面へリダイレクト
   - 許可リストに登録したGoogleアカウントでログイン
   - アクセス許可を承認
   - ChatGPTに戻り、接続完了

5. 接続後、ChatGPTで以下のようなリクエストができます:
   - 「タスクリストを表示して」
   - 「明日までに提出する課題というタスクを作成して」

#### Dots（ChatGPTベース）について
Dotsは ChatGPT を基盤としているため、ChatGPT と同じMCPサーバー接続機能を使用すると考えられます。具体的な設定方法は、Dotsのドキュメントを参照してください。

**重要**: 
- 許可リスト（`ALLOWED_EMAILS`）に登録されているGoogleアカウントのみがサーバーを使用できます
- ChatGPTまたはDotsから接続する際、そのGoogleアカウントでログインしてください
- この機能は特定のChatGPTプラン（Plus、Pro、または開発者モード）で利用可能な場合があります

### AIアシスタント（Cursor等）での設定

**AIアシスタント**の設定例です。

**注意**: Grok BotのMCPサーバー接続機能の正確な設定方法は、Cursorのバージョンや機能によって異なる可能性があります。以下は一般的な手順です。

#### 設定手順（推定）

1. AIアシスタントの設定を開く
2. MCP ServersまたはCustom Connectorsのセクションを探す
3. 新しいサーバーを追加:
   ```
   https://YOUR_SUBDOMAIN.workers.dev/mcp
   ```
5. 認証方法を選択:
   - **OAuth 2.1**（推奨）: 自動的にOAuthフローが開始されます
   - または**Bearer Token**: 静的APIトークンを入力

6. OAuth認証を選択した場合:
   - ブラウザが開き、Googleログイン画面へ
   - 許可リストに登録したGoogleアカウントでログイン
   - アクセス許可を承認
   - AIアシスタントに戻り、接続完了

7. 接続後、AIアシスタントで以下のようなリクエストができます:
   - 「タスクリストを表示して」
   - 「明日までに提出する課題というタスクを作成して」

**トラブルシューティング**: AIアシスタントでOAuth接続がうまく動作しない場合は、Bearer Token認証（`API_TOKENS`シークレットに設定したトークン）をフォールバックとして使用できます。

### その他のMCPクライアント

**注意**: Google AntigravityやGeminiのMCP統合機能についての正確な情報は確認できていません。以下は推定される設定例です。

他のMCPクライアント（Gemini、Claude Desktop、カスタムクライアントなど）でこのサーバーを使用する場合、一般的な設定は以下の形式になる可能性があります:

```json
{
  "mcpServers": {
    "google-tasks": {
      "url": "https://your-worker-name.workers.dev/mcp",
      "auth": {
        "type": "oauth2"
      }
    }
  }
}
```

または、OAuth 2.1がサポートされていない場合、Bearer Token認証:

```json
{
  "mcpServers": {
    "google-tasks": {
      "url": "https://your-worker-name.workers.dev/mcp",
      "auth": {
        "type": "bearer",
        "token": "your-api-token-here"
      }
    }
  }
}
```

**実際の設定方法は、使用するクライアントのドキュメントを参照してください。**

### REST API（補助機能）

REST APIは、MCP未対応のクライアント向けに提供されています。Bearer Token認証を使用します。

#### curlでの使用例

タスクリストを取得:
```bash
curl -H "Authorization: Bearer YOUR_API_TOKEN" \
  https://YOUR_SUBDOMAIN.workers.dev/api/tasklists
```

タスクを作成:
```bash
curl -X POST \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"新しいタスク","notes":"詳細メモ","due":"2024-12-31T00:00:00Z"}' \
  https://YOUR_SUBDOMAIN.workers.dev/api/tasklists/YOUR_TASKLIST_ID/tasks
```

タスクを完了:
```bash
curl -X POST \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  https://YOUR_SUBDOMAIN.workers.dev/api/tasklists/YOUR_TASKLIST_ID/tasks/TASK_ID/complete
```

## OAuth 2.1について（技術情報）

このサーバーは、以下の標準的なOAuth 2.1機能を実装しています:

### メタデータエンドポイント
- `/.well-known/oauth-authorization-server` - OAuth認証サーバーのメタデータ
- `/.well-known/oauth-protected-resource` - 保護されたリソースのメタデータ

### Dynamic Client Registration
AIクライアント（ChatGPT、Grok Botなど）は、`/oauth/register`エンドポイントを通じて自動的にOAuthクライアントとして登録されます。手動登録は不要です。

### PKCE（Proof Key for Code Exchange）
S256メソッドを使用した安全な認証フローをサポートしています。これにより、認証コードの傍受攻撃を防ぎます。

### サポートされている認証フロー
1. **Authorization Code Grant with PKCE**: ChatGPT、Grok Botなどが使用
2. **Refresh Token Grant**: アクセストークンの自動更新

## トークンの管理

### 新しいAPIトークンの追加（REST API用）
```bash
openssl rand -base64 32  # 新しいトークンを生成
wrangler secret put API_TOKENS
# 既存のトークンと新しいトークンをカンマ区切りで入力
```

### トークンの無効化
```bash
wrangler secret put API_TOKENS
# 有効なトークンのみを入力（無効化したいトークンは含めない）
```

### アクセスの完全な取り消し
1. Googleアカウントの権限ページにアクセス:
   - [https://myaccount.google.com/permissions](https://myaccount.google.com/permissions)
2. 「Google Tasks MCP Server」を見つけて「アクセスを削除」をクリック
3. KVストレージからトークンを削除（オプション）:
   ```bash
   wrangler kv:key delete google_tokens --namespace-id=YOUR_NAMESPACE_ID
   ```

## トラブルシューティング

### ChatGPTで「接続できません」エラーが表示される
- サーバーがデプロイされているか確認: `https://YOUR_SUBDOMAIN.workers.dev/`にアクセスしてホームページが表示されるか確認
- OAuth メタデータエンドポイントが応答するか確認: `https://YOUR_SUBDOMAIN.workers.dev/.well-known/oauth-authorization-server`
- Google アカウントが接続されているか確認（セットアップ手順3を完了してください）

### 「Email not in allowlist」エラーが表示される
- `ALLOWED_EMAILS`シークレットにあなたのGoogleアカウントのメールアドレスが含まれているか確認
- メールアドレスのスペルミスがないか確認
- 複数のメールアドレスはカンマで区切る（例: `user1@example.com,user2@example.com`）

### 「Token refresh failed」エラーが表示される
- Google Cloud Consoleで認証情報が正しく設定されているか確認
- アプリが「本番環境」に公開されているか確認（テストモードの場合、7日後にトークンが期限切れになります）
- 必要に応じて`/oauth/authorize`から再度ログイン

### Google Tasks APIのエラー
- Google Cloud ConsoleでGoogle Tasks APIが有効になっているか確認
- OAuthスコープに`https://www.googleapis.com/auth/tasks`が含まれているか確認

### 開発モードでのテスト
ローカルでテストする場合:
```bash
wrangler dev
```
これにより、`localhost:8787`でサーバーが起動します。ただし、OAuthリダイレクトには実際のデプロイされたURLが必要です。

## セキュリティに関する注意事項

- **トークンを公開しない**: APIトークンやGoogle認証情報を絶対に共有したり、公開リポジトリにコミットしたりしないでください
- **許可リストを使用**: `ALLOWED_EMAILS`には信頼できるメールアドレスのみを含めてください
- **HTTPSを使用**: すべての通信はHTTPS経由で行われます（Cloudflare Workersは自動的にHTTPSを提供します）
- **PKCE**: ChatGPTやGrok Botとの接続には、PKCEによる安全な認証フローを使用します

## ファイル構成

```
mcp-google-tasks-server/
├── src/
│   ├── index.ts         # メインのWorkerエントリーポイント
│   ├── oauth.ts         # Google OAuth管理
│   ├── oauth-server.ts  # OAuth 2.1サーバー実装（DCR、PKCE）
│   ├── auth.ts          # Bearer Token認証
│   ├── api.ts           # REST APIエンドポイント
│   ├── mcp.ts           # MCPプロトコル実装（stdio）
│   ├── mcp-sse.ts       # MCP over SSE実装
│   ├── tasks.ts         # Google Tasks APIラッパー
│   ├── types.ts         # TypeScript型定義
│   └── openapi.ts       # OpenAPI 3.1.0仕様
├── tests/               # ユニットテスト
├── package.json         # プロジェクト依存関係
├── tsconfig.json        # TypeScript設定
├── wrangler.toml        # Cloudflare Workers設定
├── README.md            # このファイル
└── ARCHITECTURE.md      # アーキテクチャドキュメント（英語）
```

## 開発者向け情報

### テストの実行
```bash
npm install       # 依存関係をインストール
npm run typecheck # TypeScript型チェック
npm test          # ユニットテストを実行
npm run lint      # ESLintを実行
```

### OAuth 2.1フローのテスト
54個のユニットテストが、以下をカバーしています:
- Dynamic Client Registration
- PKCE検証
- トークン生成と検証
- リダイレクトURIの検証
- Google Tasks APIの操作

## ライセンス

MIT License - 詳細は[LICENSE](LICENSE)ファイルを参照してください。

## 免責事項

このプロジェクトは個人的なプロジェクトとして提供されており、**いかなる保証もありません**。商用利用や本番環境での使用については自己責任でお願いします。サポートは提供されません。

## 注意事項

- **Testing モード**: Google OAuth consent screenを「Testing」モードのままにすると、更新トークンが7日で失効し、毎週再ログインが必要になります。個人使用の場合は「Production」に公開することをお勧めします。
- **未確認アプリの警告**: 個人使用のアプリでは、Googleの確認プロセスを経ていないため「このアプリは確認されていません」という警告が表示されますが、これは正常です。
