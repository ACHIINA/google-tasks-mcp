import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { GoogleTasksClient } from './tasks';
import type { ListTasksOptions, CreateTaskOptions, UpdateTaskOptions } from './types';

export function createMCPServer(getAccessToken: () => Promise<string>) {
  const server = new Server(
    {
      name: 'google-tasks-server',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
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
          description:
            'List tasks in a task list. Google Tasks due dates are date-only (no time component).',
          inputSchema: {
            type: 'object',
            properties: {
              taskListId: {
                type: 'string',
                description: 'The ID of the task list',
              },
              showCompleted: {
                type: 'boolean',
                description: 'Include completed tasks (default: false)',
              },
              showHidden: {
                type: 'boolean',
                description: 'Include hidden tasks (default: false)',
              },
              dueMin: {
                type: 'string',
                description: 'Lower bound for due date (RFC 3339 timestamp)',
              },
              dueMax: {
                type: 'string',
                description: 'Upper bound for due date (RFC 3339 timestamp)',
              },
              maxResults: {
                type: 'number',
                description: 'Maximum number of tasks to return',
              },
              pageToken: {
                type: 'string',
                description: 'Token for pagination',
              },
            },
            required: ['taskListId'],
          },
        },
        {
          name: 'create_task',
          description:
            'Create a new task. Google Tasks due dates are date-only (YYYY-MM-DD format, stored as RFC 3339 timestamp but time is ignored).',
          inputSchema: {
            type: 'object',
            properties: {
              taskListId: {
                type: 'string',
                description: 'The ID of the task list',
              },
              title: {
                type: 'string',
                description: 'Title of the task',
              },
              notes: {
                type: 'string',
                description: 'Notes/description for the task',
              },
              due: {
                type: 'string',
                description:
                  'Due date in RFC 3339 format (e.g. 2024-12-31T00:00:00Z). Time component is ignored.',
              },
              parent: {
                type: 'string',
                description: 'Parent task ID for creating a subtask',
              },
              previous: {
                type: 'string',
                description: 'Previous sibling task ID for ordering',
              },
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
              taskListId: {
                type: 'string',
                description: 'The ID of the task list',
              },
              taskId: {
                type: 'string',
                description: 'The ID of the task',
              },
              title: {
                type: 'string',
                description: 'New title for the task',
              },
              notes: {
                type: 'string',
                description: 'New notes/description',
              },
              due: {
                type: 'string',
                description: 'New due date in RFC 3339 format',
              },
              status: {
                type: 'string',
                enum: ['needsAction', 'completed'],
                description: 'Task status',
              },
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
              taskListId: {
                type: 'string',
                description: 'The ID of the task list',
              },
              taskId: {
                type: 'string',
                description: 'The ID of the task',
              },
            },
            required: ['taskListId', 'taskId'],
          },
        },
        {
          name: 'uncomplete_task',
          description: 'Mark a task as not completed (needs action)',
          inputSchema: {
            type: 'object',
            properties: {
              taskListId: {
                type: 'string',
                description: 'The ID of the task list',
              },
              taskId: {
                type: 'string',
                description: 'The ID of the task',
              },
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
              taskListId: {
                type: 'string',
                description: 'The ID of the task list',
              },
              taskId: {
                type: 'string',
                description: 'The ID of the task',
              },
            },
            required: ['taskListId', 'taskId'],
          },
        },
      ],
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const accessToken = await getAccessToken();
    const client = new GoogleTasksClient(accessToken);

    try {
      switch (request.params.name) {
        case 'list_tasklists': {
          const lists = await client.listTaskLists();
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(lists, null, 2),
              },
            ],
          };
        }

        case 'list_tasks': {
          const args = request.params.arguments as unknown as {
            taskListId: string;
          } & ListTasksOptions;
          const result = await client.listTasks(args.taskListId, {
            showCompleted: args.showCompleted,
            showHidden: args.showHidden,
            dueMin: args.dueMin,
            dueMax: args.dueMax,
            maxResults: args.maxResults,
            pageToken: args.pageToken,
          });
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(result, null, 2),
              },
            ],
          };
        }

        case 'create_task': {
          const args = request.params.arguments as unknown as {
            taskListId: string;
          } & CreateTaskOptions;
          const task = await client.createTask(args.taskListId, {
            title: args.title,
            notes: args.notes,
            due: args.due,
            parent: args.parent,
            previous: args.previous,
          });
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(task, null, 2),
              },
            ],
          };
        }

        case 'update_task': {
          const args = request.params.arguments as unknown as {
            taskListId: string;
            taskId: string;
          } & UpdateTaskOptions;
          const task = await client.updateTask(
            args.taskListId,
            args.taskId,
            {
              title: args.title,
              notes: args.notes,
              due: args.due,
              status: args.status,
            }
          );
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(task, null, 2),
              },
            ],
          };
        }

        case 'complete_task': {
          const args = request.params.arguments as {
            taskListId: string;
            taskId: string;
          };
          const task = await client.completeTask(args.taskListId, args.taskId);
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(task, null, 2),
              },
            ],
          };
        }

        case 'uncomplete_task': {
          const args = request.params.arguments as {
            taskListId: string;
            taskId: string;
          };
          const task = await client.uncompleteTask(args.taskListId, args.taskId);
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(task, null, 2),
              },
            ],
          };
        }

        case 'delete_task': {
          const args = request.params.arguments as {
            taskListId: string;
            taskId: string;
          };
          await client.deleteTask(args.taskListId, args.taskId);
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ success: true }, null, 2),
              },
            ],
          };
        }

        default:
          throw new Error(`Unknown tool: ${request.params.name}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ error: message }, null, 2),
          },
        ],
        isError: true,
      };
    }
  });

  return server;
}

export async function runStdioServer(accessToken: string) {
  const server = createMCPServer(async () => accessToken);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
