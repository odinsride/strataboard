import type {
  ActivityEntry,
  AttachmentItem,
  BoardDetail,
  BoardMember,
  BoardRole,
  BoardSummary,
  DemoAccount,
  TaskComment,
  TaskDetailPayload,
  TaskPriority,
  User,
  WorkspaceRole,
} from './types';

// Auth bearer token is kept strictly in JS memory (never persisted to localStorage/sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.error === 'string') message = data.error;
    } catch {
      // Ignore parse errors
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

export const api = {
  getAuthConfig: () =>
    request<{ demoAuthEnabled: boolean; demoAccounts: DemoAccount[] }>('/auth/config'),

  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  demoLogin: (email: string) =>
    request<{ token: string; user: User }>('/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  register: (name: string, email: string, password: string) =>
    request<{ token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),

  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  getUsers: () => request<{ users: User[] }>('/users'),

  createUser: (payload: {
    name: string;
    email: string;
    password: string;
    workspaceRole: WorkspaceRole;
  }) =>
    request<{ user: User }>('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (
    userId: string,
    payload: { name?: string; workspaceRole?: WorkspaceRole; isActive?: boolean }
  ) =>
    request<{ user: User }>(`/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  resetUserPassword: (userId: string, newPassword: string) =>
    request<{ ok: boolean }>(`/users/${userId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    }),

  getBoards: () => request<{ boards: BoardSummary[] }>('/boards'),

  createBoard: (payload: {
    title: string;
    keyPrefix?: string;
    description?: string;
    columns?: string[];
    swimlanes?: string[];
  }) =>
    request<{ board: BoardSummary }>('/boards', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getBoard: (boardId: string) => request<BoardDetail>(`/boards/${boardId}`),

  updateBoard: (boardId: string, payload: { title?: string; description?: string }) =>
    request<{ ok: boolean }>(`/boards/${boardId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteBoard: (boardId: string) =>
    request<{ ok: boolean }>(`/boards/${boardId}`, { method: 'DELETE' }),

  addBoardMember: (boardId: string, userId: string, role: BoardRole) =>
    request<{ member: BoardMember }>(`/boards/${boardId}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId, role }),
    }),

  updateBoardMemberRole: (boardId: string, userId: string, role: BoardRole) =>
    request<{ ok: boolean; role: BoardRole }>(`/boards/${boardId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  removeBoardMember: (boardId: string, userId: string) =>
    request<{ ok: boolean }>(`/boards/${boardId}/members/${userId}`, {
      method: 'DELETE',
    }),

  createColumn: (boardId: string, title: string, wipLimit?: number | null) =>
    request<{ column: { id: string; title: string } }>(`/boards/${boardId}/columns`, {
      method: 'POST',
      body: JSON.stringify({ title, wipLimit }),
    }),

  updateColumn: (
    boardId: string,
    columnId: string,
    payload: { title?: string; wipLimit?: number | null; moveDirection?: 'left' | 'right' }
  ) =>
    request<{ ok: boolean }>(`/boards/${boardId}/columns/${columnId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteColumn: (boardId: string, columnId: string) =>
    request<{ ok: boolean }>(`/boards/${boardId}/columns/${columnId}`, {
      method: 'DELETE',
    }),

  createSwimlane: (boardId: string, title: string, description?: string) =>
    request<{ swimlane: { id: string; title: string } }>(`/boards/${boardId}/swimlanes`, {
      method: 'POST',
      body: JSON.stringify({ title, description }),
    }),

  updateSwimlane: (
    boardId: string,
    swimlaneId: string,
    payload: { title?: string; description?: string; moveDirection?: 'up' | 'down' }
  ) =>
    request<{ ok: boolean }>(`/boards/${boardId}/swimlanes/${swimlaneId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteSwimlane: (boardId: string, swimlaneId: string) =>
    request<{ ok: boolean }>(`/boards/${boardId}/swimlanes/${swimlaneId}`, {
      method: 'DELETE',
    }),

  createTask: (
    boardId: string,
    payload: {
      title: string;
      description?: string;
      columnId: string;
      swimlaneId: string;
      priority?: TaskPriority;
      dueDate?: string | null;
      assigneeId?: string | null;
    }
  ) =>
    request<{ id: string; taskKey: string }>(`/boards/${boardId}/tasks`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getTaskDetail: (taskId: string) => request<TaskDetailPayload>(`/tasks/${taskId}`),

  updateTask: (
    taskId: string,
    payload: {
      title?: string;
      description?: string;
      priority?: TaskPriority;
      dueDate?: string | null;
      assigneeId?: string | null;
      columnId?: string;
      swimlaneId?: string;
    }
  ) =>
    request<{ ok: boolean }>(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  moveTask: (taskId: string, columnId: string, swimlaneId: string, position: number) =>
    request<{ ok: boolean }>(`/tasks/${taskId}/move`, {
      method: 'PATCH',
      body: JSON.stringify({ columnId, swimlaneId, position }),
    }),

  deleteTask: (taskId: string) =>
    request<{ ok: boolean }>(`/tasks/${taskId}`, { method: 'DELETE' }),

  uploadAttachment: (taskId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ attachment: AttachmentItem }>(`/tasks/${taskId}/attachments`, {
      method: 'POST',
      body: form,
    });
  },

  deleteAttachment: (attachmentId: string) =>
    request<{ ok: boolean }>(`/attachments/${attachmentId}`, {
      method: 'DELETE',
    }),

  fetchAttachmentBlobUrl: async (attachmentId: string): Promise<string> => {
    const headers = new Headers();
    if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
    const res = await fetch(`/api/attachments/${attachmentId}/content`, { headers });
    if (!res.ok) throw new Error('Unable to load attachment');
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },

  downloadAttachment: async (attachmentId: string, filename: string): Promise<void> => {
    const headers = new Headers();
    if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
    const res = await fetch(`/api/attachments/${attachmentId}/content?download=1`, { headers });
    if (!res.ok) throw new Error('Unable to download attachment');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  getBoardActivity: (boardId: string) =>
    request<{ activity: ActivityEntry[] }>(`/boards/${boardId}/activity`),

  getGlobalActivity: () => request<{ activity: ActivityEntry[] }>('/activity'),

  createComment: (taskId: string, body: string, parentId?: string | null) =>
    request<{ commentId: string; comments: TaskComment[] }>(`/tasks/${taskId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body, parentId: parentId ?? null }),
    }),

  updateComment: (commentId: string, body: string) =>
    request<{ ok: boolean; comments: TaskComment[] }>(`/comments/${commentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    }),

  deleteComment: (commentId: string) =>
    request<{ ok: boolean; comments: TaskComment[] }>(`/comments/${commentId}`, {
      method: 'DELETE',
    }),

  toggleCommentReaction: (commentId: string, emoji: string) =>
    request<{ active: boolean; comments: TaskComment[] }>(`/comments/${commentId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),
};
