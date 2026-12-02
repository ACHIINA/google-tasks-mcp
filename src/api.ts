import { GoogleTasksClient } from './tasks';
import { AuthManager } from './auth';
import type { Env, CreateTaskOptions, UpdateTaskOptions } from './types';

export class RestAPI {
  private authManager: AuthManager;

  constructor(private env: Env) {
    this.authManager = new AuthManager(env);
  }

  async handleRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (!this.authManager.validateBearerToken(request.headers.get('Authorization'))) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized: Invalid or missing bearer token' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const accessToken = await this.authManager.getStoredAccessToken();
    if (!accessToken) {
      return new Response(
        JSON.stringify({
          error: 'Google account not connected. Please complete the OAuth flow first at /oauth/authorize',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const client = new GoogleTasksClient(accessToken);

    try {
      if (url.pathname === '/api/tasklists' && request.method === 'GET') {
        const lists = await client.listTaskLists();
        return new Response(JSON.stringify(lists), {
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const tasklistMatch = url.pathname.match(/^\/api\/tasklists\/([^/]+)\/tasks$/);
      if (tasklistMatch && request.method === 'GET') {
        const taskListId = tasklistMatch[1];
        const params = url.searchParams;
        const result = await client.listTasks(taskListId, {
          showCompleted: params.get('showCompleted') === 'true',
          showHidden: params.get('showHidden') === 'true',
          dueMin: params.get('dueMin') || undefined,
          dueMax: params.get('dueMax') || undefined,
          maxResults: params.get('maxResults') ? parseInt(params.get('maxResults')!) : undefined,
          pageToken: params.get('pageToken') || undefined,
        });
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (tasklistMatch && request.method === 'POST') {
        const taskListId = tasklistMatch[1];
        const body = (await request.json()) as Partial<CreateTaskOptions>;
        
        if (!body.title) {
          return new Response(
            JSON.stringify({ error: 'title is required' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const task = await client.createTask(taskListId, body as CreateTaskOptions);
        return new Response(JSON.stringify(task), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const taskMatch = url.pathname.match(/^\/api\/tasklists\/([^/]+)\/tasks\/([^/]+)$/);
      if (taskMatch && request.method === 'PATCH') {
        const [, taskListId, taskId] = taskMatch;
        const body = (await request.json()) as UpdateTaskOptions;
        const task = await client.updateTask(taskListId, taskId, body);
        return new Response(JSON.stringify(task), {
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (taskMatch && request.method === 'DELETE') {
        const [, taskListId, taskId] = taskMatch;
        await client.deleteTask(taskListId, taskId);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const completeMatch = url.pathname.match(/^\/api\/tasklists\/([^/]+)\/tasks\/([^/]+)\/complete$/);
      if (completeMatch && request.method === 'POST') {
        const [, taskListId, taskId] = completeMatch;
        const task = await client.completeTask(taskListId, taskId);
        return new Response(JSON.stringify(task), {
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const uncompleteMatch = url.pathname.match(/^\/api\/tasklists\/([^/]+)\/tasks\/([^/]+)\/uncomplete$/);
      if (uncompleteMatch && request.method === 'POST') {
        const [, taskListId, taskId] = uncompleteMatch;
        const task = await client.uncompleteTask(taskListId, taskId);
        return new Response(JSON.stringify(task), {
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(
        JSON.stringify({ error: 'Not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    } catch (error) {
      console.error('API error:', error instanceof Error ? error.message : String(error));
      return new Response(
        JSON.stringify({
          error: error instanceof Error ? error.message : 'Internal server error',
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }
  }
}
