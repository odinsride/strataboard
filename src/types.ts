export type WorkspaceRole = 'admin' | 'member';
export type BoardRole = 'admin' | 'editor' | 'viewer';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface User {
  id: string;
  email: string;
  name: string;
  workspaceRole: WorkspaceRole;
  avatarUrl: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface DemoAccount {
  email: string;
  name: string;
  workspaceRole: WorkspaceRole;
  avatarUrl: string | null;
  roleLabel: string;
  summary: string;
}

export interface BoardSummary {
  id: string;
  keyPrefix: string;
  title: string;
  description: string;
  myRole: BoardRole;
  taskCount: number;
  swimlaneCount: number;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Column {
  id: string;
  boardId: string;
  title: string;
  position: number;
  wipLimit: number | null;
}

export interface Swimlane {
  id: string;
  boardId: string;
  title: string;
  description: string;
  position: number;
  isCollapsed: boolean;
}

export interface TaskAssignee {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
}

export interface TaskItem {
  id: string;
  boardId: string;
  taskKey: string;
  columnId: string;
  swimlaneId: string;
  title: string;
  description: string;
  priority: TaskPriority;
  dueDate: string | null;
  assigneeId: string | null;
  assignee: TaskAssignee | null;
  position: number;
  attachmentCount: number;
  commentCount: number;
  coverAttachmentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BoardMember {
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  workspaceRole: WorkspaceRole;
  isActive: boolean;
  role: BoardRole;
  addedAt: string;
}

export interface BoardDetail {
  board: {
    id: string;
    keyPrefix: string;
    title: string;
    description: string;
    myRole: BoardRole;
    createdAt: string;
    updatedAt: string;
  };
  columns: Column[];
  swimlanes: Swimlane[];
  tasks: TaskItem[];
  members: BoardMember[];
}

export interface AttachmentItem {
  id: string;
  taskId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  isImage: boolean;
  uploaderName: string;
  createdAt: string;
}

export interface ActivityEntry {
  id: string;
  boardId: string;
  boardTitle?: string;
  taskId: string | null;
  action: string;
  summary: string;
  actorId?: string | null;
  actorName: string;
  actorAvatar: string | null;
  createdAt: string;
}

export interface CommentReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  users: string[];
}

export interface TaskComment {
  id: string;
  taskId: string;
  parentId: string | null;
  authorId: string | null;
  authorName: string;
  authorAvatar: string | null;
  authorRole: BoardRole | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  editedAt: string | null;
  reactions: CommentReaction[];
}

export const REACTION_EMOJIS = [
  { emoji: '👍', label: 'Thumbs up' },
  { emoji: '👎', label: 'Thumbs down' },
  { emoji: '😄', label: 'Laugh' },
  { emoji: '🎉', label: 'Hooray' },
  { emoji: '😕', label: 'Confused' },
  { emoji: '❤️', label: 'Heart' },
  { emoji: '🚀', label: 'Rocket' },
  { emoji: '👀', label: 'Eyes' },
] as const;

export interface TaskDetailPayload {
  task: Omit<TaskItem, 'attachmentCount' | 'commentCount' | 'coverAttachmentId'> & {
    createdBy?: string | null;
  };
  attachments: AttachmentItem[];
  comments: TaskComment[];
  activity: ActivityEntry[];
}

export const PRIORITY_META: Record<
  TaskPriority,
  { label: string; textClass: string; sortWeight: number }
> = {
  urgent: {
    label: 'Urgent',
    textClass: 'text-red-600 dark:text-red-400 font-medium',
    sortWeight: 4,
  },
  high: {
    label: 'High',
    textClass: 'text-amber-700 dark:text-amber-400 font-medium',
    sortWeight: 3,
  },
  medium: {
    label: 'Medium',
    textClass: 'text-slate-600 dark:text-slate-300',
    sortWeight: 2,
  },
  low: {
    label: 'Low',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    sortWeight: 1,
  },
};

export const ROLE_LABELS: Record<BoardRole, string> = {
  admin: 'Admin',
  editor: 'Editor',
  viewer: 'Viewer',
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDueDate(isoDate: string | null): { text: string; overdue: boolean } | null {
  if (!isoDate) return null;
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3) return null;
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / (24 * 3600 * 1000));
  const formatted = target.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  if (diffDays < 0) return { text: `Overdue · ${formatted}`, overdue: true };
  if (diffDays === 0) return { text: 'Due today', overdue: false };
  return { text: `Due ${formatted}`, overdue: false };
}

export function formatTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatActionLabel(action: string): string {
  const map: Record<string, string> = {
    'board.created': 'Board created',
    'board.updated': 'Board updated',
    'member.added': 'Access granted',
    'member.role_changed': 'Role changed',
    'member.removed': 'Access revoked',
    'column.created': 'Column added',
    'column.updated': 'Column updated',
    'column.deleted': 'Column removed',
    'swimlane.created': 'Phase added',
    'swimlane.updated': 'Phase updated',
    'swimlane.deleted': 'Phase removed',
    'task.created': 'Task created',
    'task.updated': 'Task updated',
    'task.moved': 'Task moved',
    'task.deleted': 'Task deleted',
    'attachment.uploaded': 'File uploaded',
    'attachment.deleted': 'File removed',
    'comment.created': 'Comment added',
    'comment.replied': 'Thread reply',
    'comment.deleted': 'Comment removed',
  };
  return map[action] ?? action;
}
