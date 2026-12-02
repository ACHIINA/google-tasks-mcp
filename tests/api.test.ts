import { describe, it, expect, beforeEach, vi } from 'vitest';
import { RestAPI } from '../src/api';
import type { Env } from '../src/types';

global.fetch = vi.fn();

describe('RestAPI', () => {
  let mockEnv: Env;
  let api: RestAPI;

  beforeEach(() => {
    mockEnv = {
      API_TOKENS: 'valid-token',
      ALLOWED_EMAILS: 'user@example.com',
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      COOKIE_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
      TOKENS: {
        get: vi.fn().mockResolvedValue(
          JSON.stringify({
            access_token: 'google-access-token',
            refresh_token: 'google-refresh-token',
            expires_at: Date.now() + 3600000,
          })
        ),
        put: vi.fn(),
      } as any,
    };
    api = new RestAPI(mockEnv);
    vi.clearAllMocks();
  });

  describe('Authentication', () => {
    it('should reject requests without bearer token', async () => {
      const request = new Request('https://example.com/api/tasklists', {
        method: 'GET',
      });

      const response = await api.handleRequest(request);
      expect(response.status).toBe(401);
      const body = (await response.json()) as { error: string };
      expect(body.error).toContain('Unauthorized');
    });

    it('should reject requests with invalid bearer token', async () => {
      const request = new Request('https://example.com/api/tasklists', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer invalid-token',
        },
      });

      const response = await api.handleRequest(request);
      expect(response.status).toBe(401);
    });

    it('should accept requests with valid bearer token', async () => {
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => ({ items: [] }),
      });

      const request = new Request('https://example.com/api/tasklists', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer valid-token',
        },
      });

      const response = await api.handleRequest(request);
      expect(response.status).toBe(200);
    });
  });

  describe('GET /api/tasklists', () => {
    it('should return task lists', async () => {
      const mockLists = [
        { id: 'list1', title: 'My Tasks', kind: 'tasks#taskList', updated: '2024-01-01T00:00:00.000Z' },
      ];

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => ({ items: mockLists }),
      });

      const request = new Request('https://example.com/api/tasklists', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer valid-token',
        },
      });

      const response = await api.handleRequest(request);
      expect(response.status).toBe(200);
      const body = (await response.json()) as typeof mockLists;
      expect(body).toEqual(mockLists);
    });
  });

  describe('POST /api/tasklists/:id/tasks', () => {
    it('should create a task', async () => {
      const mockTask = {
        id: 'task1',
        title: 'New Task',
        status: 'needsAction',
        kind: 'tasks#task',
        updated: '2024-01-01T00:00:00.000Z',
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => mockTask,
      });

      const request = new Request('https://example.com/api/tasklists/list1/tasks', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'New Task' }),
      });

      const response = await api.handleRequest(request);
      expect(response.status).toBe(201);
      const body = (await response.json()) as { title: string };
      expect(body.title).toBe('New Task');
    });

    it('should reject task creation without title', async () => {
      const request = new Request('https://example.com/api/tasklists/list1/tasks', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ notes: 'Only notes' }),
      });

      const response = await api.handleRequest(request);
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: string };
      expect(body.error).toContain('title is required');
    });
  });

  describe('PATCH /api/tasklists/:id/tasks/:taskId', () => {
    it('should update a task', async () => {
      const mockTask = {
        id: 'task1',
        title: 'Updated Task',
        status: 'needsAction',
        kind: 'tasks#task',
        updated: '2024-01-01T00:00:00.000Z',
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => mockTask,
      });

      const request = new Request('https://example.com/api/tasklists/list1/tasks/task1', {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer valid-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Updated Task' }),
      });

      const response = await api.handleRequest(request);
      expect(response.status).toBe(200);
      const body = (await response.json()) as { title: string };
      expect(body.title).toBe('Updated Task');
    });
  });

  describe('DELETE /api/tasklists/:id/tasks/:taskId', () => {
    it('should delete a task', async () => {
      (global.fetch as any).mockResolvedValue({
        ok: true,
      });

      const request = new Request('https://example.com/api/tasklists/list1/tasks/task1', {
        method: 'DELETE',
        headers: {
          Authorization: 'Bearer valid-token',
        },
      });

      const response = await api.handleRequest(request);
      expect(response.status).toBe(200);
      const body = (await response.json()) as { success: boolean };
      expect(body.success).toBe(true);
    });
  });

  describe('POST /api/tasklists/:id/tasks/:taskId/complete', () => {
    it('should complete a task', async () => {
      const mockTask = {
        id: 'task1',
        title: 'Task',
        status: 'completed',
        kind: 'tasks#task',
        updated: '2024-01-01T00:00:00.000Z',
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => mockTask,
      });

      const request = new Request(
        'https://example.com/api/tasklists/list1/tasks/task1/complete',
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer valid-token',
          },
        }
      );

      const response = await api.handleRequest(request);
      expect(response.status).toBe(200);
      const body = (await response.json()) as { status: string };
      expect(body.status).toBe('completed');
    });
  });

  describe('Error Handling', () => {
    it('should return 404 for unknown routes', async () => {
      const request = new Request('https://example.com/api/unknown', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer valid-token',
        },
      });

      const response = await api.handleRequest(request);
      expect(response.status).toBe(404);
    });

    it('should handle Google API errors', async () => {
      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        text: async () => 'Google API error',
      });

      const request = new Request('https://example.com/api/tasklists', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer valid-token',
        },
      });

      const response = await api.handleRequest(request);
      expect(response.status).toBe(500);
    });
  });
});
