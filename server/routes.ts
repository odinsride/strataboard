import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  BoardRole,
  DEMO_ACCOUNTS,
  DbUser,
  SafeUser,
  TaskPriority,
  UPLOAD_DIR,
  WorkspaceRole,
  createSession,
  db,
  getEffectiveBoardRole,
  getUserByToken,
  hasBoardRole,
  hashPassword,
  logActivity,
  revokeSession,
  toSafeUser,
  verifyPassword,
} from './db.js';

declare global {
  namespace Express {
    interface Request {
      user?: SafeUser;
      authToken?: string;
    }
  }
}

const router = express.Router();

const DEMO_AUTH_ENABLED = process.env.ENABLE_DEMO_AUTH !== 'false';

const ALLOWED_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high', 'urgent']);
const ALLOWED_BOARD_ROLES = new Set<BoardRole>(['admin', 'editor', 'viewer']);
const ALLOWED_WORKSPACE_ROLES = new Set<WorkspaceRole>(['admin', 'member']);
const ALLOWED_REACTION_EMOJIS = ['👍', '👎', '😄', '🎉', '😕', '❤️', '🚀', '👀'] as const;
const ALLOWED_REACTION_SET = new Set<string>(ALLOWED_REACTION_EMOJIS);

// Safe image MIME types for inline rendering (intentionally excludes SVG to prevent script execution)
const INLINE_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream', // checked against strict extension allowlist below
]);

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.pdf',
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  }),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB cap
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error('Unsupported file extension. Allowed: PNG, JPG, WebP, GIF, PDF, TXT, MD, CSV, JSON, DOC/X, XLS/X.'));
      return;
    }
    if (!ALLOWED_UPLOAD_MIMES.has(file.mimetype)) {
      cb(new Error('Unsupported file MIME type.'));
      return;
    }
    cb(null, true);
  },
});

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const user = getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }
  req.user = user;
  req.authToken = token;
  next();
}

function requireWorkspaceAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user || req.user.workspaceRole !== 'admin') {
    res.status(403).json({ error: 'Workspace administrator privileges required' });
    return;
  }
  next();
}

function assertBoardAccess(boardId: string, user: SafeUser, minRole: BoardRole, res: Response): BoardRole | null {
  const boardExists = db.prepare('SELECT id FROM boards WHERE id = ?').get(boardId);
  if (!boardExists) {
    res.status(404).json({ error: 'Board not found' });
    return null;
  }
  const role = getEffectiveBoardRole(boardId, user);
  if (!hasBoardRole(role, minRole)) {
    res.status(403).json({ error: `Requires ${minRole} access on this board` });
    return null;
  }
  return role;
}

function safeUnlinkUpload(storedName: string): void {
  const resolved = path.resolve(UPLOAD_DIR, storedName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
  } catch {
    // Ignore already-removed files
  }
}

function sanitizeDownloadFilename(name: string): string {
  return name.replace(/["\\\r\n]/g, '_').slice(0, 180) || 'attachment';
}

function getTaskCommentsPayload(taskId: string, boardId: string, currentUserId: string) {
  const commentRows = db
    .prepare(
      `SELECT c.*,
              u.name AS author_name,
              u.email AS author_email,
              u.avatar_url AS author_avatar,
              u.workspace_role AS author_workspace_role,
              bm.role AS author_board_role
       FROM task_comments c
       LEFT JOIN users u ON u.id = c.author_id
       LEFT JOIN board_members bm ON bm.board_id = ? AND bm.user_id = c.author_id
       WHERE c.task_id = ?
       ORDER BY c.created_at ASC`
    )
    .all(boardId, taskId) as Array<Record<string, unknown>>;

  const reactionRows = db
    .prepare(
      `SELECT r.comment_id, r.user_id, r.emoji, u.name AS user_name
       FROM comment_reactions r
       INNER JOIN task_comments c ON c.id = r.comment_id
       LEFT JOIN users u ON u.id = r.user_id
       WHERE c.task_id = ?
       ORDER BY r.created_at ASC`
    )
    .all(taskId) as Array<{
    comment_id: string;
    user_id: string;
    emoji: string;
    user_name: string | null;
  }>;

  const reactionsByComment = new Map<
    string,
    Map<string, { emoji: string; count: number; reactedByMe: boolean; users: string[] }>
  >();

  for (const r of reactionRows) {
    let emojiMap = reactionsByComment.get(r.comment_id);
    if (!emojiMap) {
      emojiMap = new Map();
      reactionsByComment.set(r.comment_id, emojiMap);
    }
    const existing = emojiMap.get(r.emoji);
    const userName = r.user_name ?? 'Team member';
    if (existing) {
      existing.count += 1;
      if (r.user_id === currentUserId) existing.reactedByMe = true;
      existing.users.push(userName);
    } else {
      emojiMap.set(r.emoji, {
        emoji: r.emoji,
        count: 1,
        reactedByMe: r.user_id === currentUserId,
        users: [userName],
      });
    }
  }

  return commentRows.map((c) => {
    const emojiMap = reactionsByComment.get(String(c.id));
    const effectiveRole =
      (c.author_board_role as BoardRole | null) ??
      (c.author_workspace_role === 'admin' ? 'admin' : null);

    return {
      id: String(c.id),
      taskId: String(c.task_id),
      parentId: c.parent_id ? String(c.parent_id) : null,
      authorId: c.author_id ? String(c.author_id) : null,
      authorName: c.author_name ? String(c.author_name) : 'Former member',
      authorAvatar: c.author_avatar ? String(c.author_avatar) : null,
      authorRole: effectiveRole,
      body: String(c.body),
      createdAt: String(c.created_at),
      updatedAt: String(c.updated_at),
      editedAt: c.edited_at ? String(c.edited_at) : null,
      reactions: emojiMap ? Array.from(emojiMap.values()) : [],
    };
  });
}

// ---------- Health ----------
router.get('/health', (_req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok', database: 'sqlite', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'error' });
  }
});

// ---------- Auth ----------
router.get('/auth/config', (_req, res) => {
  res.json({
    demoAuthEnabled: DEMO_AUTH_ENABLED,
    demoAccounts: DEMO_AUTH_ENABLED ? DEMO_ACCOUNTS : [],
  });
});

router.post('/auth/login', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required' });
    return;
  }

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as DbUser | undefined;
  if (!row) {
    res.status(401).json({
      error: 'No account found for that email. Switch to Register to create one, or use Quick Demo Sign-In above.',
    });
    return;
  }
  if (row.is_active !== 1) {
    res.status(403).json({ error: 'This account has been deactivated by a Workspace Admin.' });
    return;
  }
  if (!verifyPassword(password, row.password_salt, row.password_hash)) {
    const isDemoAccount = DEMO_AUTH_ENABLED && DEMO_ACCOUNTS.some((a) => a.email === email);
    res.status(401).json({
      error: isDemoAccount
        ? 'Demo accounts sign in via the Quick Demo Sign-In buttons above (unless an admin sets a password for them).'
        : 'Incorrect password. Double-check your password or ask a Workspace Admin to reset it.',
    });
    return;
  }

  const token = createSession(row.id);
  res.json({ token, user: toSafeUser(row) });
});

router.post('/auth/demo-login', (req, res) => {
  if (!DEMO_AUTH_ENABLED) {
    res.status(403).json({ error: 'Demo login is disabled on this server' });
    return;
  }
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const isAllowedDemo = DEMO_ACCOUNTS.some((a) => a.email === email);
  if (!isAllowedDemo) {
    res.status(400).json({ error: 'Unknown demo account' });
    return;
  }

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as DbUser | undefined;
  if (!row || row.is_active !== 1) {
    res.status(404).json({ error: 'Demo account is unavailable' });
    return;
  }

  const token = createSession(row.id);
  res.json({ token, user: toSafeUser(row) });
});

router.post('/auth/register', (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Name must be between 2 and 80 characters' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Please enter a valid email address' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists' });
    return;
  }

  const demoEmails = DEMO_ACCOUNTS.map((a) => a.email);
  const nonDemoUsers = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM users WHERE email NOT IN (${demoEmails.map(() => '?').join(',')})`
      )
      .get(...demoEmails) as { c: number }
  ).c;
  const workspaceRole: WorkspaceRole = nonDemoUsers === 0 ? 'admin' : 'member';
  const id = crypto.randomUUID();
  const { salt, hash } = hashPassword(password);
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, password_salt, workspace_role, avatar_url, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, 1, ?)`
  ).run(id, email, name, hash, salt, workspaceRole, nowIso);

  // In demo workspaces, grant newly registered users access to the sample boards immediately
  if (DEMO_AUTH_ENABLED) {
    const sampleBoards = db
      .prepare("SELECT id FROM boards WHERE id IN ('brd-platform-v2', 'brd-selfhosted-infra')")
      .all() as Array<{ id: string }>;
    const boardRole: BoardRole = workspaceRole === 'admin' ? 'admin' : 'editor';
    for (const sampleBoard of sampleBoards) {
      db.prepare(
        'INSERT OR IGNORE INTO board_members (board_id, user_id, role, added_at) VALUES (?, ?, ?, ?)'
      ).run(sampleBoard.id, id, boardRole, nowIso);
      logActivity({
        boardId: sampleBoard.id,
        actorId: id,
        action: 'member.added',
        summary: `${name} joined the board as ${boardRole === 'admin' ? 'Admin' : 'Editor'}`,
      });
    }
  }

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as DbUser;
  const token = createSession(id);
  res.status(201).json({ token, user: toSafeUser(created) });
});

router.post('/auth/change-password', requireAuth, (req, res) => {
  const user = req.user!;
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters' });
    return;
  }

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as DbUser | undefined;
  if (!row) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const isDemoAccount = DEMO_AUTH_ENABLED && DEMO_ACCOUNTS.some((a) => a.email === row.email);
  if (!isDemoAccount) {
    if (!currentPassword || !verifyPassword(currentPassword, row.password_salt, row.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect' });
      return;
    }
  }

  const { salt, hash } = hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(
    hash,
    salt,
    user.id
  );
  res.json({ ok: true });
});

router.post('/auth/logout', requireAuth, (req, res) => {
  if (req.authToken) revokeSession(req.authToken);
  res.json({ ok: true });
});

router.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// ---------- Users (Built-in User Management) ----------
router.get('/users', requireAuth, (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM users ORDER BY workspace_role ASC, name ASC')
    .all() as DbUser[];
  res.json({ users: rows.map(toSafeUser) });
});

router.post('/users', requireAuth, requireWorkspaceAdmin, (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const workspaceRole: WorkspaceRole = ALLOWED_WORKSPACE_ROLES.has(req.body?.workspaceRole)
    ? req.body.workspaceRole
    : 'member';

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Name must be between 2 and 80 characters' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Please enter a valid email address' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Temporary password must be at least 8 characters' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'A user with this email already exists' });
    return;
  }

  const id = crypto.randomUUID();
  const { salt, hash } = hashPassword(password);
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, password_salt, workspace_role, avatar_url, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, 1, ?)`
  ).run(id, email, name, hash, salt, workspaceRole, nowIso);

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as DbUser;
  res.status(201).json({ user: toSafeUser(created) });
});

router.patch('/users/:userId', requireAuth, requireWorkspaceAdmin, (req, res) => {
  const { userId } = req.params;
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const nextName =
    typeof req.body?.name === 'string' && req.body.name.trim().length >= 2
      ? req.body.name.trim().slice(0, 80)
      : target.name;

  const nextRole: WorkspaceRole = ALLOWED_WORKSPACE_ROLES.has(req.body?.workspaceRole)
    ? req.body.workspaceRole
    : target.workspace_role;

  const nextActive =
    typeof req.body?.isActive === 'boolean' ? (req.body.isActive ? 1 : 0) : target.is_active;

  // Prevent removing/deactivating the last active workspace admin
  if (target.workspace_role === 'admin' && (nextRole !== 'admin' || nextActive === 0)) {
    const activeAdmins = (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE workspace_role = 'admin' AND is_active = 1")
        .get() as { c: number }
    ).c;
    if (activeAdmins <= 1) {
      res.status(400).json({ error: 'Cannot demote or deactivate the last active Workspace Admin' });
      return;
    }
  }

  db.prepare('UPDATE users SET name = ?, workspace_role = ?, is_active = ? WHERE id = ?').run(
    nextName,
    nextRole,
    nextActive,
    userId
  );

  if (nextActive === 0) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;
  res.json({ user: toSafeUser(updated) });
});

router.post('/users/:userId/reset-password', requireAuth, requireWorkspaceAdmin, (req, res) => {
  const { userId } = req.params;
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters' });
    return;
  }

  const target = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const { salt, hash } = hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(
    hash,
    salt,
    userId
  );
  // Revoke existing sessions for the target user if resetting someone else's password
  if (userId !== req.user!.id) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
  res.json({ ok: true });
});

// ---------- Boards ----------
router.get('/boards', requireAuth, (req, res) => {
  const user = req.user!;
  const rows =
    user.workspaceRole === 'admin'
      ? (db
          .prepare(
            `SELECT b.*,
                    COALESCE(bm.role, 'admin') AS my_role,
                    (SELECT COUNT(*) FROM tasks t WHERE t.board_id = b.id) AS task_count,
                    (SELECT COUNT(*) FROM swimlanes s WHERE s.board_id = b.id) AS swimlane_count,
                    (SELECT COUNT(*) FROM board_members m WHERE m.board_id = b.id) AS member_count
             FROM boards b
             LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = ?
             WHERE b.is_archived = 0
             ORDER BY b.created_at ASC`
          )
          .all(user.id) as Array<Record<string, unknown>>)
      : (db
          .prepare(
            `SELECT b.*,
                    bm.role AS my_role,
                    (SELECT COUNT(*) FROM tasks t WHERE t.board_id = b.id) AS task_count,
                    (SELECT COUNT(*) FROM swimlanes s WHERE s.board_id = b.id) AS swimlane_count,
                    (SELECT COUNT(*) FROM board_members m WHERE m.board_id = b.id) AS member_count
             FROM boards b
             INNER JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = ?
             WHERE b.is_archived = 0
             ORDER BY b.created_at ASC`
          )
          .all(user.id) as Array<Record<string, unknown>>);

  res.json({
    boards: rows.map((r) => ({
      id: r.id,
      keyPrefix: r.key_prefix,
      title: r.title,
      description: r.description,
      myRole: r.my_role,
      taskCount: r.task_count,
      swimlaneCount: r.swimlane_count,
      memberCount: r.member_count,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  });
});

router.post('/boards', requireAuth, (req, res) => {
  const user = req.user!;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 400) : '';
  const rawKey = typeof req.body?.keyPrefix === 'string' ? req.body.keyPrefix.trim().toUpperCase() : '';
  const keyPrefix = (rawKey.replace(/[^A-Z0-9]/g, '') || title.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3) || 'PRJ').slice(0, 5);

  if (title.length < 2 || title.length > 80) {
    res.status(400).json({ error: 'Board title must be between 2 and 80 characters' });
    return;
  }

  const inputColumns: string[] = Array.isArray(req.body?.columns)
    ? req.body.columns.map((c: unknown) => String(c).trim()).filter(Boolean).slice(0, 8)
    : ['Backlog', 'In Progress', 'In Review', 'Done'];

  const inputSwimlanes: string[] = Array.isArray(req.body?.swimlanes)
    ? req.body.swimlanes.map((s: unknown) => String(s).trim()).filter(Boolean).slice(0, 8)
    : ['Phase 1: Planning', 'Phase 2: Execution', 'Phase 3: Launch'];

  const columnsToCreate = inputColumns.length > 0 ? inputColumns : ['To Do', 'In Progress', 'Done'];
  const swimlanesToCreate = inputSwimlanes.length > 0 ? inputSwimlanes : ['Phase 1: Core Work'];

  const boardId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const createBoardTx = db.transaction(() => {
    db.prepare(
      `INSERT INTO boards (id, key_prefix, title, description, created_by, is_archived, task_seq, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)`
    ).run(boardId, keyPrefix, title, description, user.id, nowIso, nowIso);

    db.prepare('INSERT INTO board_members (board_id, user_id, role, added_at) VALUES (?, ?, ?, ?)').run(
      boardId,
      user.id,
      'admin',
      nowIso
    );

    const insertCol = db.prepare(
      'INSERT INTO columns (id, board_id, title, position, wip_limit, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
    );
    columnsToCreate.forEach((colTitle, idx) => {
      insertCol.run(crypto.randomUUID(), boardId, colTitle.slice(0, 40), idx, nowIso);
    });

    const insertLane = db.prepare(
      'INSERT INTO swimlanes (id, board_id, title, description, position, is_collapsed, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
    );
    swimlanesToCreate.forEach((laneTitle, idx) => {
      insertLane.run(crypto.randomUUID(), boardId, laneTitle.slice(0, 60), '', idx, nowIso);
    });

    logActivity({
      boardId,
      actorId: user.id,
      action: 'board.created',
      summary: `Created board ${title} with ${columnsToCreate.length} columns and ${swimlanesToCreate.length} phase swimlanes`,
    });
  });

  createBoardTx();

  res.status(201).json({
    board: {
      id: boardId,
      keyPrefix,
      title,
      description,
      myRole: 'admin',
      taskCount: 0,
      swimlaneCount: swimlanesToCreate.length,
      memberCount: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });
});

router.get('/boards/:boardId', requireAuth, (req, res) => {
  const { boardId } = req.params;
  const role = assertBoardAccess(boardId, req.user!, 'viewer', res);
  if (!role) return;

  const board = db.prepare('SELECT * FROM boards WHERE id = ?').get(boardId) as Record<string, unknown>;
  const columns = db
    .prepare('SELECT * FROM columns WHERE board_id = ? ORDER BY position ASC')
    .all(boardId) as Array<Record<string, unknown>>;
  const swimlanes = db
    .prepare('SELECT * FROM swimlanes WHERE board_id = ? ORDER BY position ASC')
    .all(boardId) as Array<Record<string, unknown>>;
  const tasks = db
    .prepare(
      `SELECT t.*,
              u.name AS assignee_name,
              u.email AS assignee_email,
              u.avatar_url AS assignee_avatar,
              (SELECT COUNT(*) FROM attachments a WHERE a.task_id = t.id) AS attachment_count,
              (SELECT COUNT(*) FROM task_comments c WHERE c.task_id = t.id) AS comment_count,
              (SELECT a.id FROM attachments a
               WHERE a.task_id = t.id AND a.mime_type IN ('image/jpeg','image/png','image/webp','image/gif')
               ORDER BY a.created_at ASC LIMIT 1) AS cover_attachment_id
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.board_id = ?
       ORDER BY t.position ASC, t.created_at ASC`
    )
    .all(boardId) as Array<Record<string, unknown>>;

  const members = db
    .prepare(
      `SELECT bm.role, bm.added_at, u.id, u.name, u.email, u.avatar_url, u.workspace_role, u.is_active
       FROM board_members bm
       INNER JOIN users u ON u.id = bm.user_id
       WHERE bm.board_id = ?
       ORDER BY CASE bm.role WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END, u.name ASC`
    )
    .all(boardId) as Array<Record<string, unknown>>;

  res.json({
    board: {
      id: board.id,
      keyPrefix: board.key_prefix,
      title: board.title,
      description: board.description,
      myRole: role,
      createdAt: board.created_at,
      updatedAt: board.updated_at,
    },
    columns: columns.map((c) => ({
      id: c.id,
      boardId: c.board_id,
      title: c.title,
      position: c.position,
      wipLimit: c.wip_limit,
    })),
    swimlanes: swimlanes.map((s) => ({
      id: s.id,
      boardId: s.board_id,
      title: s.title,
      description: s.description,
      position: s.position,
      isCollapsed: s.is_collapsed === 1,
    })),
    tasks: tasks.map((t) => ({
      id: t.id,
      boardId: t.board_id,
      taskKey: t.task_key,
      columnId: t.column_id,
      swimlaneId: t.swimlane_id,
      title: t.title,
      description: t.description,
      priority: t.priority,
      dueDate: t.due_date,
      assigneeId: t.assignee_id,
      assignee: t.assignee_id
        ? {
            id: t.assignee_id,
            name: t.assignee_name,
            email: t.assignee_email,
            avatarUrl: t.assignee_avatar,
          }
        : null,
      position: t.position,
      attachmentCount: t.attachment_count,
      commentCount: t.comment_count,
      coverAttachmentId: t.cover_attachment_id ?? null,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
    })),
    members: members.map((m) => ({
      userId: m.id,
      name: m.name,
      email: m.email,
      avatarUrl: m.avatar_url,
      workspaceRole: m.workspace_role,
      isActive: m.is_active === 1,
      role: m.role,
      addedAt: m.added_at,
    })),
  });
});

router.patch('/boards/:boardId', requireAuth, (req, res) => {
  const { boardId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  const existing = db.prepare('SELECT * FROM boards WHERE id = ?').get(boardId) as Record<string, unknown>;
  const title =
    typeof req.body?.title === 'string' && req.body.title.trim().length >= 2
      ? req.body.title.trim().slice(0, 80)
      : String(existing.title);
  const description =
    typeof req.body?.description === 'string'
      ? req.body.description.trim().slice(0, 400)
      : String(existing.description);
  const nowIso = new Date().toISOString();

  db.prepare('UPDATE boards SET title = ?, description = ?, updated_at = ? WHERE id = ?').run(
    title,
    description,
    nowIso,
    boardId
  );

  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'board.updated',
    summary: `Updated board details for ${title}`,
  });

  res.json({ ok: true, title, description, updatedAt: nowIso });
});

router.delete('/boards/:boardId', requireAuth, (req, res) => {
  const { boardId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  // Clean up attachment files on disk before cascading delete
  const files = db
    .prepare(
      `SELECT a.stored_name FROM attachments a
       INNER JOIN tasks t ON t.id = a.task_id
       WHERE t.board_id = ?`
    )
    .all(boardId) as Array<{ stored_name: string }>;

  db.prepare('DELETE FROM boards WHERE id = ?').run(boardId);
  files.forEach((f) => safeUnlinkUpload(f.stored_name));

  res.json({ ok: true });
});

// ---------- Board Members (Per-Board RBAC) ----------
router.post('/boards/:boardId/members', requireAuth, (req, res) => {
  const { boardId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
  const role: BoardRole = ALLOWED_BOARD_ROLES.has(req.body?.role) ? req.body.role : 'viewer';

  const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser | undefined;
  if (!targetUser) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO board_members (board_id, user_id, role, added_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(board_id, user_id) DO UPDATE SET role = excluded.role`
  ).run(boardId, userId, role, nowIso);

  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'member.added',
    summary: `Granted ${targetUser.name} ${role} access on this board`,
    metadata: { targetUserId: userId, role },
  });

  res.status(201).json({
    member: {
      userId: targetUser.id,
      name: targetUser.name,
      email: targetUser.email,
      avatarUrl: targetUser.avatar_url,
      workspaceRole: targetUser.workspace_role,
      isActive: targetUser.is_active === 1,
      role,
      addedAt: nowIso,
    },
  });
});

router.patch('/boards/:boardId/members/:userId', requireAuth, (req, res) => {
  const { boardId, userId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  const role: BoardRole = req.body?.role;
  if (!ALLOWED_BOARD_ROLES.has(role)) {
    res.status(400).json({ error: 'Invalid board role' });
    return;
  }

  const current = db
    .prepare('SELECT role FROM board_members WHERE board_id = ? AND user_id = ?')
    .get(boardId, userId) as { role: BoardRole } | undefined;
  if (!current) {
    res.status(404).json({ error: 'Member not found on this board' });
    return;
  }

  if (current.role === 'admin' && role !== 'admin') {
    const adminCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM board_members WHERE board_id = ? AND role = 'admin'")
        .get(boardId) as { c: number }
    ).c;
    if (adminCount <= 1) {
      res.status(400).json({ error: 'Board must keep at least one Board Admin' });
      return;
    }
  }

  db.prepare('UPDATE board_members SET role = ? WHERE board_id = ? AND user_id = ?').run(role, boardId, userId);

  const targetUser = db.prepare('SELECT name FROM users WHERE id = ?').get(userId) as { name: string } | undefined;
  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'member.role_changed',
    summary: `Changed ${targetUser?.name ?? 'member'}'s role from ${current.role} to ${role}`,
    metadata: { targetUserId: userId, fromRole: current.role, toRole: role },
  });

  res.json({ ok: true, role });
});

router.delete('/boards/:boardId/members/:userId', requireAuth, (req, res) => {
  const { boardId, userId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  const current = db
    .prepare('SELECT role FROM board_members WHERE board_id = ? AND user_id = ?')
    .get(boardId, userId) as { role: BoardRole } | undefined;
  if (!current) {
    res.status(404).json({ error: 'Member not found on this board' });
    return;
  }

  if (current.role === 'admin') {
    const adminCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM board_members WHERE board_id = ? AND role = 'admin'")
        .get(boardId) as { c: number }
    ).c;
    if (adminCount <= 1) {
      res.status(400).json({ error: 'Cannot remove the last Board Admin' });
      return;
    }
  }

  const targetUser = db.prepare('SELECT name FROM users WHERE id = ?').get(userId) as { name: string } | undefined;
  db.prepare('DELETE FROM board_members WHERE board_id = ? AND user_id = ?').run(boardId, userId);

  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'member.removed',
    summary: `Removed ${targetUser?.name ?? 'member'} from board`,
  });

  res.json({ ok: true });
});

// ---------- Columns ----------
router.post('/boards/:boardId/columns', requireAuth, (req, res) => {
  const { boardId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 40) : '';
  const wipLimit =
    typeof req.body?.wipLimit === 'number' && Number.isInteger(req.body.wipLimit) && req.body.wipLimit > 0
      ? req.body.wipLimit
      : null;

  if (title.length < 1) {
    res.status(400).json({ error: 'Column title is required' });
    return;
  }

  const maxPos = (
    db.prepare('SELECT COALESCE(MAX(position), -1) as m FROM columns WHERE board_id = ?').get(boardId) as {
      m: number;
    }
  ).m;

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  db.prepare(
    'INSERT INTO columns (id, board_id, title, position, wip_limit, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, boardId, title, maxPos + 1, wipLimit, nowIso);

  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'column.created',
    summary: `Added status column "${title}"`,
  });

  res.status(201).json({
    column: { id, boardId, title, position: maxPos + 1, wipLimit },
  });
});

router.patch('/boards/:boardId/columns/:columnId', requireAuth, (req, res) => {
  const { boardId, columnId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  const col = db
    .prepare('SELECT * FROM columns WHERE id = ? AND board_id = ?')
    .get(columnId, boardId) as Record<string, unknown> | undefined;
  if (!col) {
    res.status(404).json({ error: 'Column not found' });
    return;
  }

  const nextTitle =
    typeof req.body?.title === 'string' && req.body.title.trim().length > 0
      ? req.body.title.trim().slice(0, 40)
      : String(col.title);

  const nextWip =
    req.body?.wipLimit === null
      ? null
      : typeof req.body?.wipLimit === 'number' && Number.isInteger(req.body.wipLimit) && req.body.wipLimit > 0
      ? req.body.wipLimit
      : (col.wip_limit as number | null);

  const direction = req.body?.moveDirection as 'left' | 'right' | undefined;

  const updateTx = db.transaction(() => {
    db.prepare('UPDATE columns SET title = ?, wip_limit = ? WHERE id = ?').run(nextTitle, nextWip, columnId);

    if (direction === 'left' || direction === 'right') {
      const allCols = db
        .prepare('SELECT id, position FROM columns WHERE board_id = ? ORDER BY position ASC')
        .all(boardId) as Array<{ id: string; position: number }>;
      const idx = allCols.findIndex((c) => c.id === columnId);
      const swapIdx = direction === 'left' ? idx - 1 : idx + 1;
      if (idx >= 0 && swapIdx >= 0 && swapIdx < allCols.length) {
        const tmp = allCols[idx];
        allCols[idx] = allCols[swapIdx];
        allCols[swapIdx] = tmp;
        const stmt = db.prepare('UPDATE columns SET position = ? WHERE id = ?');
        allCols.forEach((c, i) => stmt.run(i, c.id));
      }
    }
  });
  updateTx();

  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'column.updated',
    summary: `Updated status column "${nextTitle}"`,
  });

  res.json({ ok: true });
});

router.delete('/boards/:boardId/columns/:columnId', requireAuth, (req, res) => {
  const { boardId, columnId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  const allCols = db
    .prepare('SELECT id, title FROM columns WHERE board_id = ? ORDER BY position ASC')
    .all(boardId) as Array<{ id: string; title: string }>;
  const target = allCols.find((c) => c.id === columnId);
  if (!target) {
    res.status(404).json({ error: 'Column not found' });
    return;
  }
  if (allCols.length <= 1) {
    res.status(400).json({ error: 'A board must have at least one status column' });
    return;
  }

  const fallbackCol = allCols.find((c) => c.id !== columnId)!;
  const delTx = db.transaction(() => {
    db.prepare('UPDATE tasks SET column_id = ? WHERE column_id = ?').run(fallbackCol.id, columnId);
    db.prepare('DELETE FROM columns WHERE id = ?').run(columnId);
    const remaining = db
      .prepare('SELECT id FROM columns WHERE board_id = ? ORDER BY position ASC')
      .all(boardId) as Array<{ id: string }>;
    const stmt = db.prepare('UPDATE columns SET position = ? WHERE id = ?');
    remaining.forEach((c, i) => stmt.run(i, c.id));
  });
  delTx();

  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'column.deleted',
    summary: `Removed column "${target.title}" (moved remaining tasks to "${fallbackCol.title}")`,
  });

  res.json({ ok: true });
});

// ---------- Horizontal Swimlanes (Project Phases) ----------
router.post('/boards/:boardId/swimlanes', requireAuth, (req, res) => {
  const { boardId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 60) : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 240) : '';
  if (title.length < 1) {
    res.status(400).json({ error: 'Swimlane phase title is required' });
    return;
  }

  const maxPos = (
    db.prepare('SELECT COALESCE(MAX(position), -1) as m FROM swimlanes WHERE board_id = ?').get(boardId) as {
      m: number;
    }
  ).m;

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  db.prepare(
    'INSERT INTO swimlanes (id, board_id, title, description, position, is_collapsed, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
  ).run(id, boardId, title, description, maxPos + 1, nowIso);

  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'swimlane.created',
    summary: `Added phase swimlane "${title}"`,
  });

  res.status(201).json({
    swimlane: { id, boardId, title, description, position: maxPos + 1, isCollapsed: false },
  });
});

router.patch('/boards/:boardId/swimlanes/:swimlaneId', requireAuth, (req, res) => {
  const { boardId, swimlaneId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  const lane = db
    .prepare('SELECT * FROM swimlanes WHERE id = ? AND board_id = ?')
    .get(swimlaneId, boardId) as Record<string, unknown> | undefined;
  if (!lane) {
    res.status(404).json({ error: 'Swimlane not found' });
    return;
  }

  const nextTitle =
    typeof req.body?.title === 'string' && req.body.title.trim().length > 0
      ? req.body.title.trim().slice(0, 60)
      : String(lane.title);
  const nextDesc =
    typeof req.body?.description === 'string'
      ? req.body.description.trim().slice(0, 240)
      : String(lane.description);
  const direction = req.body?.moveDirection as 'up' | 'down' | undefined;

  const updateTx = db.transaction(() => {
    db.prepare('UPDATE swimlanes SET title = ?, description = ? WHERE id = ?').run(
      nextTitle,
      nextDesc,
      swimlaneId
    );
    if (direction === 'up' || direction === 'down') {
      const allLanes = db
        .prepare('SELECT id, position FROM swimlanes WHERE board_id = ? ORDER BY position ASC')
        .all(boardId) as Array<{ id: string; position: number }>;
      const idx = allLanes.findIndex((s) => s.id === swimlaneId);
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (idx >= 0 && swapIdx >= 0 && swapIdx < allLanes.length) {
        const tmp = allLanes[idx];
        allLanes[idx] = allLanes[swapIdx];
        allLanes[swapIdx] = tmp;
        const stmt = db.prepare('UPDATE swimlanes SET position = ? WHERE id = ?');
        allLanes.forEach((s, i) => stmt.run(i, s.id));
      }
    }
  });
  updateTx();

  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'swimlane.updated',
    summary: `Updated phase swimlane "${nextTitle}"`,
  });

  res.json({ ok: true });
});

router.delete('/boards/:boardId/swimlanes/:swimlaneId', requireAuth, (req, res) => {
  const { boardId, swimlaneId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'admin', res)) return;

  const allLanes = db
    .prepare('SELECT id, title FROM swimlanes WHERE board_id = ? ORDER BY position ASC')
    .all(boardId) as Array<{ id: string; title: string }>;
  const target = allLanes.find((s) => s.id === swimlaneId);
  if (!target) {
    res.status(404).json({ error: 'Swimlane not found' });
    return;
  }
  if (allLanes.length <= 1) {
    res.status(400).json({ error: 'A board must have at least one phase swimlane' });
    return;
  }

  const fallbackLane = allLanes.find((s) => s.id !== swimlaneId)!;
  const delTx = db.transaction(() => {
    db.prepare('UPDATE tasks SET swimlane_id = ? WHERE swimlane_id = ?').run(fallbackLane.id, swimlaneId);
    db.prepare('DELETE FROM swimlanes WHERE id = ?').run(swimlaneId);
    const remaining = db
      .prepare('SELECT id FROM swimlanes WHERE board_id = ? ORDER BY position ASC')
      .all(boardId) as Array<{ id: string }>;
    const stmt = db.prepare('UPDATE swimlanes SET position = ? WHERE id = ?');
    remaining.forEach((s, i) => stmt.run(i, s.id));
  });
  delTx();

  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'swimlane.deleted',
    summary: `Removed phase swimlane "${target.title}" (moved remaining tasks to "${fallbackLane.title}")`,
  });

  res.json({ ok: true });
});

// ---------- Tasks ----------
router.post('/boards/:boardId/tasks', requireAuth, (req, res) => {
  const { boardId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'editor', res)) return;

  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 160) : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 5000) : '';
  const columnId = typeof req.body?.columnId === 'string' ? req.body.columnId : '';
  const swimlaneId = typeof req.body?.swimlaneId === 'string' ? req.body.swimlaneId : '';
  const priority: TaskPriority = ALLOWED_PRIORITIES.has(req.body?.priority) ? req.body.priority : 'medium';
  const dueDate =
    typeof req.body?.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.dueDate)
      ? req.body.dueDate
      : null;
  const assigneeId = typeof req.body?.assigneeId === 'string' && req.body.assigneeId ? req.body.assigneeId : null;

  if (title.length < 1) {
    res.status(400).json({ error: 'Task title is required' });
    return;
  }

  const col = db.prepare('SELECT id, title FROM columns WHERE id = ? AND board_id = ?').get(columnId, boardId) as
    | { id: string; title: string }
    | undefined;
  const lane = db
    .prepare('SELECT id, title FROM swimlanes WHERE id = ? AND board_id = ?')
    .get(swimlaneId, boardId) as { id: string; title: string } | undefined;
  if (!col || !lane) {
    res.status(400).json({ error: 'Valid status column and phase swimlane are required' });
    return;
  }

  if (assigneeId) {
    const u = db.prepare('SELECT id FROM users WHERE id = ? AND is_active = 1').get(assigneeId);
    if (!u) {
      res.status(400).json({ error: 'Selected assignee does not exist' });
      return;
    }
  }

  const taskId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  let taskKey = '';

  const createTx = db.transaction(() => {
    db.prepare('UPDATE boards SET task_seq = task_seq + 1, updated_at = ? WHERE id = ?').run(nowIso, boardId);
    const b = db.prepare('SELECT key_prefix, task_seq FROM boards WHERE id = ?').get(boardId) as {
      key_prefix: string;
      task_seq: number;
    };
    taskKey = `${b.key_prefix}-${b.task_seq}`;

    const maxPos = (
      db
        .prepare(
          'SELECT COALESCE(MAX(position), -1) as m FROM tasks WHERE board_id = ? AND column_id = ? AND swimlane_id = ?'
        )
        .get(boardId, columnId, swimlaneId) as { m: number }
    ).m;

    db.prepare(
      `INSERT INTO tasks (id, board_id, task_key, column_id, swimlane_id, title, description, priority, due_date, assignee_id, created_by, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      taskId,
      boardId,
      taskKey,
      columnId,
      swimlaneId,
      title,
      description,
      priority,
      dueDate,
      assigneeId,
      req.user!.id,
      maxPos + 1,
      nowIso,
      nowIso
    );

    logActivity({
      boardId,
      taskId,
      actorId: req.user!.id,
      action: 'task.created',
      summary: `Created ${taskKey} "${title}" in ${col.title} (${lane.title})`,
      metadata: { taskKey, column: col.title, swimlane: lane.title },
    });
  });

  createTx();
  res.status(201).json({ id: taskId, taskKey });
});

router.get('/tasks/:taskId', requireAuth, (req, res) => {
  const { taskId } = req.params;
  const task = db
    .prepare(
      `SELECT t.*,
              u.name AS assignee_name,
              u.email AS assignee_email,
              u.avatar_url AS assignee_avatar
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.id = ?`
    )
    .get(taskId) as Record<string, unknown> | undefined;

  if (!task) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }

  const role = assertBoardAccess(String(task.board_id), req.user!, 'viewer', res);
  if (!role) return;

  const attachments = db
    .prepare(
      `SELECT a.*, u.name AS uploader_name
       FROM attachments a
       LEFT JOIN users u ON u.id = a.uploaded_by
       WHERE a.task_id = ?
       ORDER BY a.created_at DESC`
    )
    .all(taskId) as Array<Record<string, unknown>>;

  const activity = db
    .prepare(
      `SELECT al.*, u.name AS actor_name, u.avatar_url AS actor_avatar
       FROM activity_logs al
       LEFT JOIN users u ON u.id = al.actor_id
       WHERE al.task_id = ?
       ORDER BY al.created_at DESC
       LIMIT 50`
    )
    .all(taskId) as Array<Record<string, unknown>>;

  const comments = getTaskCommentsPayload(taskId, String(task.board_id), req.user!.id);

  res.json({
    task: {
      id: task.id,
      boardId: task.board_id,
      taskKey: task.task_key,
      columnId: task.column_id,
      swimlaneId: task.swimlane_id,
      title: task.title,
      description: task.description,
      priority: task.priority,
      dueDate: task.due_date,
      assigneeId: task.assignee_id,
      createdBy: task.created_by ?? null,
      assignee: task.assignee_id
        ? {
            id: task.assignee_id,
            name: task.assignee_name,
            email: task.assignee_email,
            avatarUrl: task.assignee_avatar,
          }
        : null,
      position: task.position,
      createdAt: task.created_at,
      updatedAt: task.updated_at,
    },
    attachments: attachments.map((a) => ({
      id: a.id,
      taskId: a.task_id,
      originalName: a.original_name,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes,
      isImage: INLINE_IMAGE_MIMES.has(String(a.mime_type)),
      uploaderName: a.uploader_name ?? 'Team member',
      createdAt: a.created_at,
    })),
    comments,
    activity: activity.map((al) => ({
      id: al.id,
      boardId: al.board_id,
      taskId: al.task_id,
      action: al.action,
      summary: al.summary,
      actorName: al.actor_name ?? 'System',
      actorAvatar: al.actor_avatar ?? null,
      createdAt: al.created_at,
    })),
  });
});

router.patch('/tasks/:taskId', requireAuth, (req, res) => {
  const { taskId } = req.params;
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }
  const boardId = String(existing.board_id);
  if (!assertBoardAccess(boardId, req.user!, 'editor', res)) return;

  const nextTitle =
    typeof req.body?.title === 'string' && req.body.title.trim().length > 0
      ? req.body.title.trim().slice(0, 160)
      : String(existing.title);
  const nextDescription =
    typeof req.body?.description === 'string'
      ? req.body.description.trim().slice(0, 5000)
      : String(existing.description);
  const nextPriority: TaskPriority = ALLOWED_PRIORITIES.has(req.body?.priority)
    ? req.body.priority
    : (existing.priority as TaskPriority);
  const nextDueDate =
    req.body?.dueDate === null || req.body?.dueDate === ''
      ? null
      : typeof req.body?.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.dueDate)
      ? req.body.dueDate
      : (existing.due_date as string | null);

  let nextAssigneeId = existing.assignee_id as string | null;
  if (req.body?.assigneeId === null || req.body?.assigneeId === '') {
    nextAssigneeId = null;
  } else if (typeof req.body?.assigneeId === 'string') {
    const u = db.prepare('SELECT id FROM users WHERE id = ? AND is_active = 1').get(req.body.assigneeId);
    if (!u) {
      res.status(400).json({ error: 'Assignee not found' });
      return;
    }
    nextAssigneeId = req.body.assigneeId;
  }

  let nextColumnId = String(existing.column_id);
  let nextSwimlaneId = String(existing.swimlane_id);
  let movedSummary = '';

  if (typeof req.body?.columnId === 'string' && req.body.columnId !== nextColumnId) {
    const col = db.prepare('SELECT id, title FROM columns WHERE id = ? AND board_id = ?').get(req.body.columnId, boardId) as
      | { id: string; title: string }
      | undefined;
    if (!col) {
      res.status(400).json({ error: 'Invalid column' });
      return;
    }
    nextColumnId = col.id;
    movedSummary += `status to ${col.title}`;
  }

  if (typeof req.body?.swimlaneId === 'string' && req.body.swimlaneId !== nextSwimlaneId) {
    const lane = db
      .prepare('SELECT id, title FROM swimlanes WHERE id = ? AND board_id = ?')
      .get(req.body.swimlaneId, boardId) as { id: string; title: string } | undefined;
    if (!lane) {
      res.status(400).json({ error: 'Invalid swimlane' });
      return;
    }
    nextSwimlaneId = lane.id;
    movedSummary += movedSummary ? ` and phase to ${lane.title}` : `phase to ${lane.title}`;
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE tasks
     SET title = ?, description = ?, priority = ?, due_date = ?, assignee_id = ?, column_id = ?, swimlane_id = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextTitle,
    nextDescription,
    nextPriority,
    nextDueDate,
    nextAssigneeId,
    nextColumnId,
    nextSwimlaneId,
    nowIso,
    taskId
  );

  const changes: string[] = [];
  if (movedSummary) changes.push(movedSummary);
  if (nextPriority !== existing.priority) changes.push(`priority to ${nextPriority}`);
  if (nextTitle !== existing.title) changes.push('title');
  if (nextDescription !== existing.description) changes.push('description');
  if (nextDueDate !== existing.due_date) changes.push(nextDueDate ? `due date to ${nextDueDate}` : 'cleared due date');
  if (nextAssigneeId !== existing.assignee_id) changes.push('assignee');

  if (changes.length > 0) {
    logActivity({
      boardId,
      taskId,
      actorId: req.user!.id,
      action: movedSummary ? 'task.moved' : 'task.updated',
      summary: `Updated ${existing.task_key}: ${changes.join(', ')}`,
    });
  }

  res.json({ ok: true, updatedAt: nowIso });
});

router.patch('/tasks/:taskId/move', requireAuth, (req, res) => {
  const { taskId } = req.params;
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }

  const boardId = String(existing.board_id);
  if (!assertBoardAccess(boardId, req.user!, 'editor', res)) return;

  const targetColumnId = typeof req.body?.columnId === 'string' ? req.body.columnId : String(existing.column_id);
  const targetSwimlaneId = typeof req.body?.swimlaneId === 'string' ? req.body.swimlaneId : String(existing.swimlane_id);
  const rawIndex = typeof req.body?.position === 'number' && Number.isInteger(req.body.position) ? req.body.position : 0;

  const targetCol = db
    .prepare('SELECT id, title FROM columns WHERE id = ? AND board_id = ?')
    .get(targetColumnId, boardId) as { id: string; title: string } | undefined;
  const targetLane = db
    .prepare('SELECT id, title FROM swimlanes WHERE id = ? AND board_id = ?')
    .get(targetSwimlaneId, boardId) as { id: string; title: string } | undefined;

  if (!targetCol || !targetLane) {
    res.status(400).json({ error: 'Invalid destination column or swimlane' });
    return;
  }

  const fromCol = db.prepare('SELECT title FROM columns WHERE id = ?').get(existing.column_id) as { title: string };
  const fromLane = db.prepare('SELECT title FROM swimlanes WHERE id = ?').get(existing.swimlane_id) as {
    title: string;
  };

  const nowIso = new Date().toISOString();
  const moveTx = db.transaction(() => {
    const oldColId = String(existing.column_id);
    const oldLaneId = String(existing.swimlane_id);

    // Build ordered list in target cell excluding moved task
    const destTasks = db
      .prepare(
        `SELECT id FROM tasks
         WHERE board_id = ? AND column_id = ? AND swimlane_id = ? AND id != ?
         ORDER BY position ASC, created_at ASC`
      )
      .all(boardId, targetColumnId, targetSwimlaneId, taskId) as Array<{ id: string }>;

    const clampedIndex = Math.max(0, Math.min(rawIndex, destTasks.length));
    destTasks.splice(clampedIndex, 0, { id: taskId });

    db.prepare('UPDATE tasks SET column_id = ?, swimlane_id = ?, updated_at = ? WHERE id = ?').run(
      targetColumnId,
      targetSwimlaneId,
      nowIso,
      taskId
    );

    const updatePos = db.prepare('UPDATE tasks SET position = ? WHERE id = ?');
    destTasks.forEach((item, idx) => updatePos.run(idx, item.id));

    // Re-index source cell if different
    if (oldColId !== targetColumnId || oldLaneId !== targetSwimlaneId) {
      const sourceTasks = db
        .prepare(
          `SELECT id FROM tasks
           WHERE board_id = ? AND column_id = ? AND swimlane_id = ?
           ORDER BY position ASC, created_at ASC`
        )
        .all(boardId, oldColId, oldLaneId) as Array<{ id: string }>;
      sourceTasks.forEach((item, idx) => updatePos.run(idx, item.id));

      const summary =
        oldLaneId === targetSwimlaneId
          ? `Moved ${existing.task_key} from ${fromCol.title} to ${targetCol.title} in ${targetLane.title}`
          : `Moved ${existing.task_key} from ${fromLane.title} (${fromCol.title}) to ${targetLane.title} (${targetCol.title})`;

      logActivity({
        boardId,
        taskId,
        actorId: req.user!.id,
        action: 'task.moved',
        summary,
        metadata: {
          taskKey: existing.task_key,
          fromColumn: fromCol.title,
          toColumn: targetCol.title,
          fromSwimlane: fromLane.title,
          toSwimlane: targetLane.title,
        },
      });
    }
  });

  moveTx();
  res.json({ ok: true, updatedAt: nowIso });
});

router.delete('/tasks/:taskId', requireAuth, (req, res) => {
  const { taskId } = req.params;
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }
  const boardId = String(existing.board_id);
  if (!assertBoardAccess(boardId, req.user!, 'editor', res)) return;

  const files = db
    .prepare('SELECT stored_name FROM attachments WHERE task_id = ?')
    .all(taskId) as Array<{ stored_name: string }>;

  db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId);
  files.forEach((f) => safeUnlinkUpload(f.stored_name));

  logActivity({
    boardId,
    actorId: req.user!.id,
    action: 'task.deleted',
    summary: `Deleted work item ${existing.task_key} "${existing.title}"`,
  });

  res.json({ ok: true });
});

// ---------- Attachments ----------
router.post('/tasks/:taskId/attachments', requireAuth, (req, res, next) => {
  const { taskId } = req.params;
  const task = db.prepare('SELECT id, board_id, task_key FROM tasks WHERE id = ?').get(taskId) as
    | { id: string; board_id: string; task_key: string }
    | undefined;
  if (!task) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }
  if (!assertBoardAccess(task.board_id, req.user!, 'editor', res)) return;

  upload.single('file')(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'File upload failed' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'No file provided' });
      return;
    }

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const originalName = path.basename(req.file.originalname).slice(0, 180) || 'file';

    try {
      db.prepare(
        `INSERT INTO attachments (id, task_id, uploaded_by, original_name, stored_name, mime_type, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        taskId,
        req.user!.id,
        originalName,
        req.file.filename,
        req.file.mimetype,
        req.file.size,
        nowIso
      );

      logActivity({
        boardId: task.board_id,
        taskId,
        actorId: req.user!.id,
        action: 'attachment.uploaded',
        summary: `Uploaded ${originalName} to ${task.task_key}`,
      });

      res.status(201).json({
        attachment: {
          id,
          taskId,
          originalName,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          isImage: INLINE_IMAGE_MIMES.has(req.file.mimetype),
          uploaderName: req.user!.name,
          createdAt: nowIso,
        },
      });
    } catch (dbErr) {
      safeUnlinkUpload(req.file.filename);
      next(dbErr);
    }
  });
});

router.get('/attachments/:attachmentId/content', requireAuth, (req, res) => {
  const { attachmentId } = req.params;
  const att = db
    .prepare(
      `SELECT a.*, t.board_id FROM attachments a
       INNER JOIN tasks t ON t.id = a.task_id
       WHERE a.id = ?`
    )
    .get(attachmentId) as Record<string, unknown> | undefined;

  if (!att) {
    res.status(404).json({ error: 'Attachment not found' });
    return;
  }

  if (!assertBoardAccess(String(att.board_id), req.user!, 'viewer', res)) return;

  const storedName = String(att.stored_name);
  const resolved = path.resolve(UPLOAD_DIR, storedName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Attachment file is missing from storage' });
    return;
  }

  const mimeType = String(att.mime_type);
  const safeName = sanitizeDownloadFilename(String(att.original_name));
  const forceDownload = req.query.download === '1' || !INLINE_IMAGE_MIMES.has(mimeType);

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', INLINE_IMAGE_MIMES.has(mimeType) ? mimeType : 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `${forceDownload ? 'attachment' : 'inline'}; filename="${safeName}"`
  );
  res.sendFile(resolved);
});

router.delete('/attachments/:attachmentId', requireAuth, (req, res) => {
  const { attachmentId } = req.params;
  const att = db
    .prepare(
      `SELECT a.*, t.board_id, t.task_key FROM attachments a
       INNER JOIN tasks t ON t.id = a.task_id
       WHERE a.id = ?`
    )
    .get(attachmentId) as Record<string, unknown> | undefined;

  if (!att) {
    res.status(404).json({ error: 'Attachment not found' });
    return;
  }

  if (!assertBoardAccess(String(att.board_id), req.user!, 'editor', res)) return;

  db.prepare('DELETE FROM attachments WHERE id = ?').run(attachmentId);
  safeUnlinkUpload(String(att.stored_name));

  logActivity({
    boardId: String(att.board_id),
    taskId: String(att.task_id),
    actorId: req.user!.id,
    action: 'attachment.deleted',
    summary: `Removed attachment ${att.original_name} from ${att.task_key}`,
  });

  res.json({ ok: true });
});

// ---------- Task Comments, Threading & Emoji Reactions ----------
router.post('/tasks/:taskId/comments', requireAuth, (req, res) => {
  const { taskId } = req.params;
  const task = db
    .prepare('SELECT id, board_id, task_key FROM tasks WHERE id = ?')
    .get(taskId) as { id: string; board_id: string; task_key: string } | undefined;
  if (!task) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }

  // Any board collaborator (viewer, editor, admin) can participate in discussions
  if (!assertBoardAccess(task.board_id, req.user!, 'viewer', res)) return;

  const rawBody = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (rawBody.length < 1) {
    res.status(400).json({ error: 'Comment cannot be empty' });
    return;
  }
  if (rawBody.length > 5000) {
    res.status(400).json({ error: 'Comment must be 5,000 characters or fewer' });
    return;
  }

  let resolvedParentId: string | null = null;
  if (typeof req.body?.parentId === 'string' && req.body.parentId.trim().length > 0) {
    const parentRow = db
      .prepare('SELECT id, parent_id FROM task_comments WHERE id = ? AND task_id = ?')
      .get(req.body.parentId.trim(), taskId) as { id: string; parent_id: string | null } | undefined;
    if (!parentRow) {
      res.status(400).json({ error: 'Parent comment thread not found on this work item' });
      return;
    }
    // Keep clean two-level GitHub-style threads (root comment -> threaded replies)
    resolvedParentId = parentRow.parent_id ?? parentRow.id;
  }

  const commentId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO task_comments (id, task_id, parent_id, author_id, body, created_at, updated_at, edited_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
  ).run(commentId, taskId, resolvedParentId, req.user!.id, rawBody, nowIso, nowIso);

  const preview = rawBody.replace(/\s+/g, ' ').slice(0, 80);
  logActivity({
    boardId: task.board_id,
    taskId,
    actorId: req.user!.id,
    action: resolvedParentId ? 'comment.replied' : 'comment.created',
    summary: resolvedParentId
      ? `Replied in a thread on ${task.task_key}: "${preview}${rawBody.length > 80 ? '…' : ''}"`
      : `Commented on ${task.task_key}: "${preview}${rawBody.length > 80 ? '…' : ''}"`,
  });

  const comments = getTaskCommentsPayload(taskId, task.board_id, req.user!.id);
  res.status(201).json({ commentId, comments });
});

router.patch('/comments/:commentId', requireAuth, (req, res) => {
  const { commentId } = req.params;
  const comment = db
    .prepare(
      `SELECT c.*, t.board_id, t.task_key
       FROM task_comments c
       INNER JOIN tasks t ON t.id = c.task_id
       WHERE c.id = ?`
    )
    .get(commentId) as Record<string, unknown> | undefined;

  if (!comment) {
    res.status(404).json({ error: 'Comment not found' });
    return;
  }

  const boardId = String(comment.board_id);
  if (!assertBoardAccess(boardId, req.user!, 'viewer', res)) return;

  if (comment.author_id !== req.user!.id) {
    res.status(403).json({ error: 'You can only edit your own comments' });
    return;
  }

  const rawBody = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (rawBody.length < 1) {
    res.status(400).json({ error: 'Comment cannot be empty' });
    return;
  }
  if (rawBody.length > 5000) {
    res.status(400).json({ error: 'Comment must be 5,000 characters or fewer' });
    return;
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    'UPDATE task_comments SET body = ?, updated_at = ?, edited_at = ? WHERE id = ?'
  ).run(rawBody, nowIso, nowIso, commentId);

  const comments = getTaskCommentsPayload(String(comment.task_id), boardId, req.user!.id);
  res.json({ ok: true, comments });
});

router.delete('/comments/:commentId', requireAuth, (req, res) => {
  const { commentId } = req.params;
  const comment = db
    .prepare(
      `SELECT c.*, t.board_id, t.task_key
       FROM task_comments c
       INNER JOIN tasks t ON t.id = c.task_id
       WHERE c.id = ?`
    )
    .get(commentId) as Record<string, unknown> | undefined;

  if (!comment) {
    res.status(404).json({ error: 'Comment not found' });
    return;
  }

  const boardId = String(comment.board_id);
  const role = assertBoardAccess(boardId, req.user!, 'viewer', res);
  if (!role) return;

  const isAuthor = comment.author_id === req.user!.id;
  const isBoardAdmin = hasBoardRole(role, 'admin');
  if (!isAuthor && !isBoardAdmin) {
    res.status(403).json({ error: 'Only the comment author or a Board Admin can delete this comment' });
    return;
  }

  db.prepare('DELETE FROM task_comments WHERE id = ?').run(commentId);

  logActivity({
    boardId,
    taskId: String(comment.task_id),
    actorId: req.user!.id,
    action: 'comment.deleted',
    summary: `Deleted a comment on ${comment.task_key}`,
  });

  const comments = getTaskCommentsPayload(String(comment.task_id), boardId, req.user!.id);
  res.json({ ok: true, comments });
});

router.post('/comments/:commentId/reactions', requireAuth, (req, res) => {
  const { commentId } = req.params;
  const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim() : '';
  if (!ALLOWED_REACTION_SET.has(emoji)) {
    res.status(400).json({ error: 'Unsupported emoji reaction' });
    return;
  }

  const comment = db
    .prepare(
      `SELECT c.id, c.task_id, t.board_id
       FROM task_comments c
       INNER JOIN tasks t ON t.id = c.task_id
       WHERE c.id = ?`
    )
    .get(commentId) as { id: string; task_id: string; board_id: string } | undefined;

  if (!comment) {
    res.status(404).json({ error: 'Comment not found' });
    return;
  }

  if (!assertBoardAccess(comment.board_id, req.user!, 'viewer', res)) return;

  const existing = db
    .prepare('SELECT id FROM comment_reactions WHERE comment_id = ? AND user_id = ? AND emoji = ?')
    .get(commentId, req.user!.id, emoji) as { id: string } | undefined;

  let active = false;
  if (existing) {
    db.prepare('DELETE FROM comment_reactions WHERE id = ?').run(existing.id);
    active = false;
  } else {
    db.prepare(
      'INSERT INTO comment_reactions (id, comment_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), commentId, req.user!.id, emoji, new Date().toISOString());
    active = true;
  }

  const comments = getTaskCommentsPayload(comment.task_id, comment.board_id, req.user!.id);
  res.json({ active, comments });
});

// ---------- Activity Logs ----------
router.get('/boards/:boardId/activity', requireAuth, (req, res) => {
  const { boardId } = req.params;
  if (!assertBoardAccess(boardId, req.user!, 'viewer', res)) return;

  const rows = db
    .prepare(
      `SELECT al.*, u.name AS actor_name, u.avatar_url AS actor_avatar, b.title AS board_title
       FROM activity_logs al
       LEFT JOIN users u ON u.id = al.actor_id
       INNER JOIN boards b ON b.id = al.board_id
       WHERE al.board_id = ?
       ORDER BY al.created_at DESC
       LIMIT 150`
    )
    .all(boardId) as Array<Record<string, unknown>>;

  res.json({
    activity: rows.map((r) => ({
      id: r.id,
      boardId: r.board_id,
      boardTitle: r.board_title,
      taskId: r.task_id,
      action: r.action,
      summary: r.summary,
      actorId: r.actor_id,
      actorName: r.actor_name ?? 'System',
      actorAvatar: r.actor_avatar ?? null,
      createdAt: r.created_at,
    })),
  });
});

router.get('/activity', requireAuth, (req, res) => {
  const user = req.user!;
  const rows =
    user.workspaceRole === 'admin'
      ? (db
          .prepare(
            `SELECT al.*, u.name AS actor_name, u.avatar_url AS actor_avatar, b.title AS board_title
             FROM activity_logs al
             LEFT JOIN users u ON u.id = al.actor_id
             INNER JOIN boards b ON b.id = al.board_id
             ORDER BY al.created_at DESC
             LIMIT 200`
          )
          .all() as Array<Record<string, unknown>>)
      : (db
          .prepare(
            `SELECT al.*, u.name AS actor_name, u.avatar_url AS actor_avatar, b.title AS board_title
             FROM activity_logs al
             LEFT JOIN users u ON u.id = al.actor_id
             INNER JOIN boards b ON b.id = al.board_id
             INNER JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = ?
             ORDER BY al.created_at DESC
             LIMIT 200`
          )
          .all(user.id) as Array<Record<string, unknown>>);

  res.json({
    activity: rows.map((r) => ({
      id: r.id,
      boardId: r.board_id,
      boardTitle: r.board_title,
      taskId: r.task_id,
      action: r.action,
      summary: r.summary,
      actorId: r.actor_id,
      actorName: r.actor_name ?? 'System',
      actorAvatar: r.actor_avatar ?? null,
      createdAt: r.created_at,
    })),
  });
});

export default router;
