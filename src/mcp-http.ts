import { GoogleTasksClient } from './tasks';
import { OAuthServer } from './oauth-server';
import { AuthManager } from './auth';
import type { Env } from './types';

interface JSONRPCRequest {
  jsonrpc: '2.0';
  id?: string | number;
  method: string;
  params?: any;
}

interface JSONRPCResponse {
  jsonrpc: '2.0';
  id?: string | number;
  result?: any;
  error?: {
    code: number;
    message: string;
    data?: any;
  };
}

export class MCPHTTPHandler {
  constructor(
    private env: Env,
    private oauthServer: OAuthServer,
    private authManager: AuthManager,
    private baseUrl: string
  ) {}

  async handleRequest(request: Request): Promise<Response> {
    const authHeader = request.headers.get('authorization');

    if (!authHeader) {
      return new Response(
        JSON.stringify({
          error: 'unauthorized',
          error_description: 'Authorization required',
        }),
        {
          status: 401,
          headers: {
            'Content-Type': 'application/json',
            'WWW-Authenticate': `Bearer resource_metadata="${this.baseUrl}/.well-known/oauth-protected-resource/mcp"`,
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Expose-Headers': 'WWW-Authenticate',
          },
        }
      );
    }

    if (!authHeader.startsWith('Bearer ')) {
      return new Response(
        JSON.stringify({
          error: 'invalid_request',
          error_description: 'Invalid authorization header format',
        }),
        {
          status: 401,
          headers: {
            'Content-Type': 'application/json',
            'WWW-Authenticate': `Bearer resource_metadata="${this.baseUrl}/.well-known/oauth-protected-resource/mcp", error="invalid_request"`,
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Expose-Headers': 'WWW-Authenticate',
          },
        }
      );
    }

    const token = authHeader.substring(7);
    const oauthTokenData = await this.oauthServer.validateAccessToken(token);
    const isStaticToken = this.authManager.validateBearerToken(authHeader);

    if (!oauthTokenData && !isStaticToken) {
      return new Response(
        JSON.stringify({
          error: 'invalid_token',
          error_description: 'Invalid or expired token',
        }),
        {
          status: 401,
          headers: {
            'Content-Type': 'application/json',
            'WWW-Authenticate': `Bearer resource_metadata="${this.baseUrl}/.well-known/oauth-protected-resource/mcp", error="invalid_token"`,
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Expose-Headers': 'WWW-Authenticate',
          },
        }
      );
    }

    if (request.method !== 'POST') {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          error: {
            code: -32600,
            message: 'Invalid request: Only POST method is supported',
          },
        }),
        {
          status: 405,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          },
        }
      );
    }

    try {
      const rpcRequest = (await request.json()) as JSONRPCRequest;

      if (rpcRequest.jsonrpc !== '2.0') {
        const errorResponse = this.errorResponse(rpcRequest.id, -32600, 'Invalid JSON-RPC version');
        return new Response(JSON.stringify(errorResponse), {
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }

      const response = await this.handleRPCRequest(rpcRequest);
      return new Response(JSON.stringify(response), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      });
    } catch (error) {
      const errorResponse = this.errorResponse(undefined, -32700, 'Parse error');
      return new Response(JSON.stringify(errorResponse), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
  }

  private async handleRPCRequest(request: JSONRPCRequest): Promise<JSONRPCResponse> {
    try {
      switch (request.method) {
        case 'initialize':
          return Promise.resolve(this.handleInitialize(request));
        
        case 'tools/list':
          return Promise.resolve(this.handleToolsList(request));
        
        case 'tools/call':
          return await this.handleToolsCall(request);
        
        default:
          return Promise.resolve(this.errorResponse(request.id, -32601, `Method not found: ${request.method}`));
      }
    } catch (error) {
      return Promise.resolve(
        this.errorResponse(
          request.id,
          -32603,
          error instanceof Error ? error.message : 'Internal error'
        )
      );
    }
  }

  private handleInitialize(request: JSONRPCRequest): JSONRPCResponse {
    return {
      jsonrpc: '2.0',
      id: request.id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: {
          tools: {},
        },
        serverInfo: {
          name: 'google-tasks-server',
          version: '1.0.0',
        },
      },
    };
  }

  private handleToolsList(request: JSONRPCRequest): JSONRPCResponse {
    return {
      jsonrpc: '2.0',
      id: request.id,
      result: {
        tools: [
          {
            name: 'list_tasklists',
            description: 'List all task lists for the authenticated user',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
          {
            name: 'list_tasks',
            description: 'List tasks in a task list. Google Tasks due dates are date-only.',
            inputSchema: {
              type: 'object',
              properties: {
                taskListId: { type: 'string', description: 'The ID of the task list' },
                showCompleted: { type: 'boolean', description: 'Include completed tasks' },
                showHidden: { type: 'boolean', description: 'Include hidden tasks' },
                dueMin: { type: 'string', description: 'Lower bound for due date (RFC 3339)' },
                dueMax: { type: 'string', description: 'Upper bound for due date (RFC 3339)' },
                maxResults: { type: 'number', description: 'Maximum number of tasks' },
                pageToken: { type: 'string', description: 'Token for pagination' },
              },
              required: ['taskListId'],
            },
          },
          {
            name: 'create_task',
            description: 'Create a new task. Due dates are date-only (YYYY-MM-DD format).',
            inputSchema: {
              type: 'object',
              properties: {
                taskListId: { type: 'string', description: 'The ID of the task list' },
                title: { type: 'string', description: 'Title of the task' },
                notes: { type: 'string', description: 'Notes/description' },
                due: { type: 'string', description: 'Due date in RFC 3339 format' },
                parent: { type: 'string', description: 'Parent task ID for subtask' },
                previous: { type: 'string', description: 'Previous sibling task ID' },
              },
              required: ['taskListId', 'title'],
            },
          },
          {
            name: 'update_task',
            description: 'Update an existing task',
            inputSchema: {
              type: 'object',
              properties: {
                taskListId: { type: 'string' },
                taskId: { type: 'string' },
                title: { type: 'string' },
                notes: { type: 'string' },
                due: { type: 'string' },
                status: { type: 'string', enum: ['needsAction', 'completed'] },
              },
              required: ['taskListId', 'taskId'],
            },
          },
          {
            name: 'complete_task',
            description: 'Mark a task as completed',
            inputSchema: {
              type: 'object',
              properties: {
                taskListId: { type: 'string' },
                taskId: { type: 'string' },
              },
              required: ['taskListId', 'taskId'],
            },
          },
          {
            name: 'uncomplete_task',
            description: 'Mark a task as not completed',
            inputSchema: {
              type: 'object',
              properties: {
                taskListId: { type: 'string' },
                taskId: { type: 'string' },
              },
              required: ['taskListId', 'taskId'],
            },
          },
          {
            name: 'delete_task',
            description: 'Delete a task',
            inputSchema: {
              type: 'object',
              properties: {
                taskListId: { type: 'string' },
                taskId: { type: 'string' },
              },
              required: ['taskListId', 'taskId'],
            },
          },
        ],
      },
    };
  }

  private async handleToolsCall(request: JSONRPCRequest): Promise<JSONRPCResponse> {
    const accessToken = await this.authManager.getStoredAccessToken();
    if (!accessToken) {
      return this.errorResponse(
        request.id,
        -32603,
        'Google account not connected. Please complete the OAuth flow first at /oauth/authorize'
      );
    }

    const client = new GoogleTasksClient(accessToken);
    const { name, arguments: args } = request.params || {};

    if (!name) {
      return this.errorResponse(request.id, -32602, 'Missing tool name');
    }

    try {
      let result: any;

      switch (name) {
        case 'list_tasklists':
          result = await client.listTaskLists();
          break;
        case 'list_tasks':
          result = await client.listTasks(args.taskListId, args);
          break;
        case 'create_task':
          result = await client.createTask(args.taskListId, args);
          break;
        case 'update_task':
          result = await client.updateTask(args.taskListId, args.taskId, args);
          break;
        case 'complete_task':
          result = await client.completeTask(args.taskListId, args.taskId);
          break;
        case 'uncomplete_task':
          result = await client.uncompleteTask(args.taskListId, args.taskId);
          break;
        case 'delete_task':
          await client.deleteTask(args.taskListId, args.taskId);
          result = { success: true };
          break;
        default:
          return this.errorResponse(request.id, -32601, `Unknown tool: ${name}`);
      }

      return {
        jsonrpc: '2.0',
        id: request.id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        },
      };
    } catch (error) {
      return this.errorResponse(
        request.id,
        -32603,
        error instanceof Error ? error.message : 'Tool execution failed'
      );
    }
  }

  private errorResponse(
    id: string | number | undefined,
    code: number,
    message: string
  ): JSONRPCResponse {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code,
        message,
      },
    };
  }
}
