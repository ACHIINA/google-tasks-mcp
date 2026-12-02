export interface Env {
  TOKENS: KVNamespace;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  COOKIE_ENCRYPTION_KEY: string;
  ALLOWED_EMAILS: string;
  API_TOKENS: string;
}

export interface PendingOAuthState {
  oauth_state: string;
  client_id?: string;
  redirect_uri?: string;
  code_challenge?: string;
  mcp_state?: string;
  created_at: number;
}

export interface GoogleTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  email: string;
}

export interface GoogleTaskList {
  kind: string;
  id: string;
  title: string;
  updated: string;
  selfLink?: string;
}

export interface GoogleTask {
  kind: string;
  id: string;
  etag?: string;
  title: string;
  updated: string;
  selfLink?: string;
  parent?: string;
  position?: string;
  notes?: string;
  status: 'needsAction' | 'completed';
  due?: string;
  completed?: string;
  deleted?: boolean;
  hidden?: boolean;
  links?: Array<{
    type: string;
    description: string;
    link: string;
  }>;
  webViewLink?: string;
}

export interface ListTasksOptions {
  showCompleted?: boolean;
  showHidden?: boolean;
  dueMin?: string;
  dueMax?: string;
  maxResults?: number;
  pageToken?: string;
}

export interface CreateTaskOptions {
  title: string;
  notes?: string;
  due?: string;
  parent?: string;
  previous?: string;
}

export interface UpdateTaskOptions {
  title?: string;
  notes?: string;
  due?: string;
  status?: 'needsAction' | 'completed';
}
