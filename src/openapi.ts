export function getOpenAPISpec(baseUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Google Tasks API',
      version: '1.0.0',
      description: 'Manage Google Tasks: list task lists, create/update/complete/delete tasks. Date-only due dates.',
    },
    servers: [
      {
        url: `${baseUrl}/api`,
        description: 'Production server',
      },
    ],
    security: [
      {
        bearerAuth: [],
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'API Key',
          description: 'Bearer token authentication (API key)',
        },
      },
      schemas: {
        TaskList: {
          type: 'object',
          properties: {
            kind: { type: 'string' },
            id: { type: 'string' },
            title: { type: 'string' },
            updated: { type: 'string', format: 'date-time' },
            selfLink: { type: 'string' },
          },
        },
        Task: {
          type: 'object',
          properties: {
            kind: { type: 'string' },
            id: { type: 'string' },
            title: { type: 'string' },
            updated: { type: 'string', format: 'date-time' },
            selfLink: { type: 'string' },
            parent: { type: 'string' },
            position: { type: 'string' },
            notes: { type: 'string' },
            status: {
              type: 'string',
              enum: ['needsAction', 'completed'],
            },
            due: {
              type: 'string',
              format: 'date-time',
              description: 'Date-only in practice (time component ignored)',
            },
            completed: { type: 'string', format: 'date-time' },
            deleted: { type: 'boolean' },
            hidden: { type: 'boolean' },
            webViewLink: { type: 'string' },
          },
        },
        CreateTaskRequest: {
          type: 'object',
          required: ['title'],
          properties: {
            title: { type: 'string' },
            notes: { type: 'string' },
            due: { type: 'string', format: 'date-time' },
            parent: { type: 'string' },
            previous: { type: 'string' },
          },
        },
        UpdateTaskRequest: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            notes: { type: 'string' },
            due: { type: 'string', format: 'date-time' },
            status: {
              type: 'string',
              enum: ['needsAction', 'completed'],
            },
          },
        },
        Error: {
          type: 'object',
          properties: {
            error: { type: 'string' },
          },
        },
      },
    },
    paths: {
      '/tasklists': {
        get: {
          summary: 'List all task lists',
          description: 'Retrieve all task lists for the authenticated user',
          operationId: 'listTaskLists',
          responses: {
            '200': {
              description: 'Success',
              content: {
                'application/json': {
                  schema: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/TaskList' },
                  },
                },
              },
            },
            '401': {
              description: 'Unauthorized',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Error' },
                },
              },
            },
          },
        },
      },
      '/tasklists/{taskListId}/tasks': {
        get: {
          summary: 'List tasks',
          description: 'Get all tasks in a specific task list with optional filters',
          operationId: 'listTasks',
          parameters: [
            {
              name: 'taskListId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
            {
              name: 'showCompleted',
              in: 'query',
              schema: { type: 'boolean' },
            },
            {
              name: 'showHidden',
              in: 'query',
              schema: { type: 'boolean' },
            },
            {
              name: 'dueMin',
              in: 'query',
              schema: { type: 'string', format: 'date-time' },
            },
            {
              name: 'dueMax',
              in: 'query',
              schema: { type: 'string', format: 'date-time' },
            },
            {
              name: 'maxResults',
              in: 'query',
              schema: { type: 'integer' },
            },
            {
              name: 'pageToken',
              in: 'query',
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': {
              description: 'Success',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      items: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/Task' },
                      },
                      nextPageToken: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          summary: 'Create task',
          description: 'Create a new task in a task list. Due dates are date-only (time ignored).',
          operationId: 'createTask',
          parameters: [
            {
              name: 'taskListId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateTaskRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Created',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Task' },
                },
              },
            },
            '400': {
              description: 'Bad request',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Error' },
                },
              },
            },
          },
        },
      },
      '/tasklists/{taskListId}/tasks/{taskId}': {
        patch: {
          summary: 'Update task',
          description: 'Update title, notes, due date, or status of an existing task',
          operationId: 'updateTask',
          parameters: [
            {
              name: 'taskListId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
            {
              name: 'taskId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UpdateTaskRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Success',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Task' },
                },
              },
            },
          },
        },
        delete: {
          summary: 'Delete task',
          description: 'Permanently delete a task',
          operationId: 'deleteTask',
          parameters: [
            {
              name: 'taskListId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
            {
              name: 'taskId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': {
              description: 'Success',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/tasklists/{taskListId}/tasks/{taskId}/complete': {
        post: {
          summary: 'Complete task',
          description: 'Mark a task as completed',
          operationId: 'completeTask',
          parameters: [
            {
              name: 'taskListId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
            {
              name: 'taskId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': {
              description: 'Success',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Task' },
                },
              },
            },
          },
        },
      },
      '/tasklists/{taskListId}/tasks/{taskId}/uncomplete': {
        post: {
          summary: 'Uncomplete task',
          description: 'Mark a completed task as not completed (needs action)',
          operationId: 'uncompleteTask',
          parameters: [
            {
              name: 'taskListId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
            {
              name: 'taskId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': {
              description: 'Success',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Task' },
                },
              },
            },
          },
        },
      },
    },
  };
}
