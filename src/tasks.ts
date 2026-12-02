import type {
  GoogleTaskList,
  GoogleTask,
  ListTasksOptions,
  CreateTaskOptions,
  UpdateTaskOptions,
} from './types';

const TASKS_API_BASE = 'https://tasks.googleapis.com/tasks/v1';

export class GoogleTasksClient {
  constructor(private accessToken: string) {}

  private async fetch(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<Response> {
    const url = `${TASKS_API_BASE}${endpoint}`;
    const headers = {
      Authorization: `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
      ...options.headers,
    };

    const response = await fetch(url, { ...options, headers });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `Google Tasks API error: ${response.status} ${response.statusText} - ${errorText}`
      );
    }

    return response;
  }

  async listTaskLists(): Promise<GoogleTaskList[]> {
    const response = await this.fetch('/users/@me/lists');
    const data = (await response.json()) as { items?: GoogleTaskList[] };
    return data.items || [];
  }

  async listTasks(
    taskListId: string,
    options: ListTasksOptions = {}
  ): Promise<{ items: GoogleTask[]; nextPageToken?: string }> {
    const params = new URLSearchParams();

    if (options.showCompleted !== undefined) {
      params.append('showCompleted', String(options.showCompleted));
    }
    if (options.showHidden !== undefined) {
      params.append('showHidden', String(options.showHidden));
    }
    if (options.dueMin) {
      params.append('dueMin', options.dueMin);
    }
    if (options.dueMax) {
      params.append('dueMax', options.dueMax);
    }
    if (options.maxResults) {
      params.append('maxResults', String(options.maxResults));
    }
    if (options.pageToken) {
      params.append('pageToken', options.pageToken);
    }

    const query = params.toString();
    const endpoint = `/lists/${taskListId}/tasks${query ? `?${query}` : ''}`;
    const response = await this.fetch(endpoint);
    const data = (await response.json()) as {
      items?: GoogleTask[];
      nextPageToken?: string;
    };

    return {
      items: data.items || [],
      nextPageToken: data.nextPageToken,
    };
  }

  async createTask(
    taskListId: string,
    options: CreateTaskOptions
  ): Promise<GoogleTask> {
    const params = new URLSearchParams();
    if (options.parent) {
      params.append('parent', options.parent);
    }
    if (options.previous) {
      params.append('previous', options.previous);
    }

    const query = params.toString();
    const endpoint = `/lists/${taskListId}/tasks${query ? `?${query}` : ''}`;

    const body: Partial<GoogleTask> = {
      title: options.title,
    };
    if (options.notes) {
      body.notes = options.notes;
    }
    if (options.due) {
      body.due = options.due;
    }

    const response = await this.fetch(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    });

    return await response.json();
  }

  async updateTask(
    taskListId: string,
    taskId: string,
    options: UpdateTaskOptions
  ): Promise<GoogleTask> {
    const response = await this.fetch(`/lists/${taskListId}/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(options),
    });

    return await response.json();
  }

  async completeTask(taskListId: string, taskId: string): Promise<GoogleTask> {
    return this.updateTask(taskListId, taskId, { status: 'completed' });
  }

  async uncompleteTask(
    taskListId: string,
    taskId: string
  ): Promise<GoogleTask> {
    return this.updateTask(taskListId, taskId, { status: 'needsAction' });
  }

  async deleteTask(taskListId: string, taskId: string): Promise<void> {
    await this.fetch(`/lists/${taskListId}/tasks/${taskId}`, {
      method: 'DELETE',
    });
  }
}
