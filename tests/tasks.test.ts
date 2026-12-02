import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GoogleTasksClient } from '../src/tasks';

global.fetch = vi.fn();

describe('GoogleTasksClient', () => {
  let client: GoogleTasksClient;
  const mockAccessToken = 'test-access-token';

  beforeEach(() => {
    client = new GoogleTasksClient(mockAccessToken);
    vi.clearAllMocks();
  });

  describe('listTaskLists', () => {
    it('should fetch task lists successfully', async () => {
      const mockResponse = {
        items: [
          { id: 'list1', title: 'My Tasks', kind: 'tasks#taskList', updated: '2024-01-01T00:00:00.000Z' },
          { id: 'list2', title: 'Work', kind: 'tasks#taskList', updated: '2024-01-01T00:00:00.000Z' },
        ],
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await client.listTaskLists();

      expect(global.fetch).toHaveBeenCalledWith(
        'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${mockAccessToken}`,
          }),
        })
      );
      expect(result).toEqual(mockResponse.items);
    });

    it('should handle empty task lists', async () => {
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => ({}),
      });

      const result = await client.listTaskLists();
      expect(result).toEqual([]);
    });

    it('should throw error on API failure', async () => {
      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () => 'Invalid credentials',
      });

      await expect(client.listTaskLists()).rejects.toThrow('Google Tasks API error');
    });
  });

  describe('listTasks', () => {
    it('should fetch tasks with options', async () => {
      const mockResponse = {
        items: [
          {
            id: 'task1',
            title: 'Test Task',
            status: 'needsAction',
            kind: 'tasks#task',
            updated: '2024-01-01T00:00:00.000Z',
          },
        ],
        nextPageToken: 'next-token',
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await client.listTasks('list1', {
        showCompleted: true,
        maxResults: 10,
      });

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('showCompleted=true'),
        expect.any(Object)
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('maxResults=10'),
        expect.any(Object)
      );
      expect(result.items).toEqual(mockResponse.items);
      expect(result.nextPageToken).toBe('next-token');
    });
  });

  describe('createTask', () => {
    it('should create a task with all options', async () => {
      const mockTask = {
        id: 'new-task',
        title: 'New Task',
        notes: 'Task notes',
        due: '2024-12-31T00:00:00.000Z',
        status: 'needsAction',
        kind: 'tasks#task',
        updated: '2024-01-01T00:00:00.000Z',
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => mockTask,
      });

      const result = await client.createTask('list1', {
        title: 'New Task',
        notes: 'Task notes',
        due: '2024-12-31T00:00:00.000Z',
      });

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/lists/list1/tasks'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            title: 'New Task',
            notes: 'Task notes',
            due: '2024-12-31T00:00:00.000Z',
          }),
        })
      );
      expect(result).toEqual(mockTask);
    });

    it('should create a task with only title', async () => {
      const mockTask = {
        id: 'new-task',
        title: 'Simple Task',
        status: 'needsAction',
        kind: 'tasks#task',
        updated: '2024-01-01T00:00:00.000Z',
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => mockTask,
      });

      await client.createTask('list1', { title: 'Simple Task' });

      expect(global.fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: JSON.stringify({ title: 'Simple Task' }),
        })
      );
    });
  });

  describe('updateTask', () => {
    it('should update task fields', async () => {
      const mockTask = {
        id: 'task1',
        title: 'Updated Task',
        status: 'completed',
        kind: 'tasks#task',
        updated: '2024-01-01T00:00:00.000Z',
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => mockTask,
      });

      const result = await client.updateTask('list1', 'task1', {
        title: 'Updated Task',
        status: 'completed',
      });

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/lists/list1/tasks/task1'),
        expect.objectContaining({
          method: 'PATCH',
        })
      );
      expect(result).toEqual(mockTask);
    });
  });

  describe('completeTask', () => {
    it('should mark task as completed', async () => {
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

      await client.completeTask('list1', 'task1');

      expect(global.fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ status: 'completed' }),
        })
      );
    });
  });

  describe('uncompleteTask', () => {
    it('should mark task as needs action', async () => {
      const mockTask = {
        id: 'task1',
        title: 'Task',
        status: 'needsAction',
        kind: 'tasks#task',
        updated: '2024-01-01T00:00:00.000Z',
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: async () => mockTask,
      });

      await client.uncompleteTask('list1', 'task1');

      expect(global.fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: JSON.stringify({ status: 'needsAction' }),
        })
      );
    });
  });

  describe('deleteTask', () => {
    it('should delete a task', async () => {
      (global.fetch as any).mockResolvedValue({
        ok: true,
      });

      await client.deleteTask('list1', 'task1');

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/lists/list1/tasks/task1'),
        expect.objectContaining({
          method: 'DELETE',
        })
      );
    });
  });
});
