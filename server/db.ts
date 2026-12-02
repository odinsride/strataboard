import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type WorkspaceRole = 'admin' | 'member';
export type BoardRole = 'admin' | 'editor' | 'viewer';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface DbUser {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  password_salt: string;
  workspace_role: WorkspaceRole;
  avatar_url: string | null;
  is_active: number;
  created_at: string;
}

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  workspaceRole: WorkspaceRole;
  avatarUrl: string | null;
  isActive: boolean;
  createdAt: string;
}

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads'));

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'strataboard.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

const IN_MEMORY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length > 0
    ? process.env.SESSION_SECRET.trim()
    : IN_MEMORY_SESSION_SECRET;
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(rawToken).digest('hex');
}

export function toSafeUser(row: DbUser): SafeUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    workspaceRole: row.workspace_role,
    avatarUrl: row.avatar_url,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
  };
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      workspace_role TEXT NOT NULL DEFAULT 'member' CHECK (workspace_role IN ('admin', 'member')),
      avatar_url TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS boards (
      id TEXT PRIMARY KEY,
      key_prefix TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      is_archived INTEGER NOT NULL DEFAULT 0,
      task_seq INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS board_members (
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
      added_at TEXT NOT NULL,
      PRIMARY KEY (board_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS columns (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      position INTEGER NOT NULL,
      wip_limit INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS swimlanes (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL,
      is_collapsed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      task_key TEXT NOT NULL,
      column_id TEXT NOT NULL REFERENCES columns(id) ON DELETE CASCADE,
      swimlane_id TEXT NOT NULL REFERENCES swimlanes(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
      due_date TEXT,
      assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
      actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_comments (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      parent_id TEXT REFERENCES task_comments(id) ON DELETE CASCADE,
      author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      edited_at TEXT
    );

    CREATE TABLE IF NOT EXISTS comment_reactions (
      id TEXT PRIMARY KEY,
      comment_id TEXT NOT NULL REFERENCES task_comments(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(comment_id, user_id, emoji)
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_board ON tasks(board_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_cell ON tasks(board_id, swimlane_id, column_id, position);
    CREATE INDEX IF NOT EXISTS idx_attachments_task ON attachments(task_id);
    CREATE INDEX IF NOT EXISTS idx_activity_board_time ON activity_logs(board_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_comments_task ON task_comments(task_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_comments_parent ON task_comments(parent_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_reactions_comment ON comment_reactions(comment_id);
  `);
}

export function createSession(userId: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expires.toISOString(), now.toISOString());
  return rawToken;
}

export function revokeSession(rawToken: string): void {
  const tokenHash = hashSessionToken(rawToken);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function getUserByToken(rawToken: string): SafeUser | null {
  const tokenHash = hashSessionToken(rawToken);
  const nowIso = new Date().toISOString();
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1`
    )
    .get(tokenHash, nowIso) as DbUser | undefined;
  return row ? toSafeUser(row) : null;
}

export function logActivity(params: {
  boardId: string;
  taskId?: string | null;
  actorId?: string | null;
  action: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
}): void {
  db.prepare(
    `INSERT INTO activity_logs (id, board_id, task_id, actor_id, action, summary, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    params.boardId,
    params.taskId ?? null,
    params.actorId ?? null,
    params.action,
    params.summary,
    JSON.stringify(params.metadata ?? {}),
    params.createdAt ?? new Date().toISOString()
  );
}

export function getEffectiveBoardRole(boardId: string, user: SafeUser): BoardRole | null {
  const member = db
    .prepare('SELECT role FROM board_members WHERE board_id = ? AND user_id = ?')
    .get(boardId, user.id) as { role: BoardRole } | undefined;

  if (member) return member.role;
  if (user.workspaceRole === 'admin') return 'admin';
  return null;
}

const ROLE_RANK: Record<BoardRole, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
};

export function hasBoardRole(actual: BoardRole | null, required: BoardRole): boolean {
  if (!actual) return false;
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

export const DEMO_ACCOUNTS = [
  {
    email: 'maya@strataboard.local',
    name: 'Maya Chen',
    workspaceRole: 'admin' as WorkspaceRole,
    avatarUrl: '/src/assets/images/avatar_maya_admin_1796066070263.jpg',
    roleLabel: 'Workspace & Board Admin',
    summary: 'Full access to users, board structure, swimlanes, and member roles',
  },
  {
    email: 'jordan@strataboard.local',
    name: 'Jordan Patel',
    workspaceRole: 'member' as WorkspaceRole,
    avatarUrl: '/src/assets/images/avatar_jordan_editor_1796066070564.jpg',
    roleLabel: 'Editor (Platform) / Admin (Infra)',
    summary: 'Creates, drags, and updates tasks and uploads attachments',
  },
  {
    email: 'samira@strataboard.local',
    name: 'Samira Al-Mansoor',
    workspaceRole: 'member' as WorkspaceRole,
    avatarUrl: '/src/assets/images/avatar_samira_viewer_1796066070680.jpg',
    roleLabel: 'Viewer (Platform) / Editor (Infra)',
    summary: 'Read-only stakeholder on Platform v2, Editor on Infrastructure',
  },
];

export function seedDatabase(): void {
  const existingCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;

  // Support optional env-configured admin account for unattended self-hosting
  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envAdminPassword = process.env.ADMIN_PASSWORD?.trim();
  if (envAdminEmail && envAdminPassword && envAdminPassword.length >= 8) {
    const existingAdmin = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(envAdminEmail) as { id: string } | undefined;
    if (!existingAdmin) {
      const { salt, hash } = hashPassword(envAdminPassword);
      db.prepare(
        `INSERT INTO users (id, email, name, password_hash, password_salt, workspace_role, avatar_url, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 'admin', NULL, 1, ?)`
      ).run(crypto.randomUUID(), envAdminEmail, 'Workspace Admin', hash, salt, new Date().toISOString());
    }
  }

  if (existingCount > 0) return;

  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000).toISOString();
  const daysFromNow = (d: number) => {
    const dt = new Date(now + d * 24 * 3600 * 1000);
    return dt.toISOString().slice(0, 10);
  };

  const mayaId = 'usr-maya-admin';
  const jordanId = 'usr-jordan-editor';
  const samiraId = 'usr-samira-viewer';

  const insertUser = db.prepare(
    `INSERT INTO users (id, email, name, password_hash, password_salt, workspace_role, avatar_url, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );

  for (const [idx, acct] of DEMO_ACCOUNTS.entries()) {
    // Non-guessable random credential for seeded demo accounts; demo sign-in uses /api/auth/demo-login
    const { salt, hash } = hashPassword(crypto.randomBytes(24).toString('hex'));
    const id = idx === 0 ? mayaId : idx === 1 ? jordanId : samiraId;
    insertUser.run(id, acct.email, acct.name, hash, salt, acct.workspaceRole, acct.avatarUrl, hoursAgo(120 - idx * 4));
  }

  // Board 1: Platform v2 Launch
  const board1Id = 'brd-platform-v2';
  db.prepare(
    `INSERT INTO boards (id, key_prefix, title, description, created_by, is_archived, task_seq, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, 10, ?, ?)`
  ).run(
    board1Id,
    'PLT',
    'Platform v2 Launch',
    'Cross-functional delivery tracker organized by project phase swimlanes from specification through rollout.',
    mayaId,
    hoursAgo(96),
    hoursAgo(2)
  );

  // Per-board roles on Board 1
  const insertMember = db.prepare(
    'INSERT INTO board_members (board_id, user_id, role, added_at) VALUES (?, ?, ?, ?)'
  );
  insertMember.run(board1Id, mayaId, 'admin', hoursAgo(96));
  insertMember.run(board1Id, jordanId, 'editor', hoursAgo(95));
  insertMember.run(board1Id, samiraId, 'viewer', hoursAgo(94));

  // Columns for Board 1
  const colBacklog = 'col-plt-backlog';
  const colProgress = 'col-plt-progress';
  const colReview = 'col-plt-review';
  const colDone = 'col-plt-done';
  const insertCol = db.prepare(
    'INSERT INTO columns (id, board_id, title, position, wip_limit, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertCol.run(colBacklog, board1Id, 'Backlog', 0, null, hoursAgo(96));
  insertCol.run(colProgress, board1Id, 'In Progress', 1, 4, hoursAgo(96));
  insertCol.run(colReview, board1Id, 'In Review', 2, 3, hoursAgo(96));
  insertCol.run(colDone, board1Id, 'Done', 3, null, hoursAgo(96));

  // Horizontal Swimlanes (Project Phases) for Board 1
  const laneDiscovery = 'lane-plt-discovery';
  const laneBuild = 'lane-plt-build';
  const laneRollout = 'lane-plt-rollout';
  const insertLane = db.prepare(
    'INSERT INTO swimlanes (id, board_id, title, description, position, is_collapsed, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
  );
  insertLane.run(
    laneDiscovery,
    board1Id,
    'Phase 1: Discovery & Architecture',
    'Wireframes, data contracts, and security review before engineering sprint kick-off.',
    0,
    hoursAgo(96)
  );
  insertLane.run(
    laneBuild,
    board1Id,
    'Phase 2: Core Engineering',
    'API endpoints, SQLite persistence layer, swimlane matrix drag-and-drop, and attachment storage.',
    1,
    hoursAgo(96)
  );
  insertLane.run(
    laneRollout,
    board1Id,
    'Phase 3: QA & Rollout',
    'Docker packaging, migration runbook, accessibility checks, and production launch.',
    2,
    hoursAgo(96)
  );

  // Tasks for Board 1
  const insertTask = db.prepare(
    `INSERT INTO tasks (id, board_id, task_key, column_id, swimlane_id, title, description, priority, due_date, assignee_id, created_by, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const featuredTaskId = 'tsk-plt-1';
  const seedTasks: Array<{
    id: string;
    key: string;
    col: string;
    lane: string;
    title: string;
    desc: string;
    priority: TaskPriority;
    due: string | null;
    assignee: string | null;
    pos: number;
    createdH: number;
    updatedH: number;
  }> = [
    {
      id: featuredTaskId,
      key: 'PLT-1',
      col: colDone,
      lane: laneDiscovery,
      title: 'Finalize swimlane grid wireframes & component architecture',
      desc: 'Review responsive matrix behavior for mobile horizontal scroll, collapsible phase rows, and keyboard-accessible task movement. Architecture mockup and rollout checklist attached below.',
      priority: 'high',
      due: daysFromNow(-2),
      assignee: mayaId,
      pos: 0,
      createdH: 90,
      updatedH: 18,
    },
    {
      id: 'tsk-plt-2',
      key: 'PLT-2',
      col: colReview,
      lane: laneDiscovery,
      title: 'Audit per-board RBAC permission boundaries',
      desc: 'Verify Viewer accounts cannot mutate tasks, columns, swimlanes, or attachments across both UI controls and REST routes.',
      priority: 'urgent',
      due: daysFromNow(1),
      assignee: mayaId,
      pos: 0,
      createdH: 84,
      updatedH: 6,
    },
    {
      id: 'tsk-plt-3',
      key: 'PLT-3',
      col: colDone,
      lane: laneDiscovery,
      title: 'Define SQLite WAL schema and index strategy',
      desc: 'Establish relational tables for boards, columns, horizontal swimlanes, tasks, attachments, and chronological activity logs.',
      priority: 'medium',
      due: daysFromNow(-4),
      assignee: jordanId,
      pos: 1,
      createdH: 88,
      updatedH: 30,
    },
    {
      id: 'tsk-plt-4',
      key: 'PLT-4',
      col: colProgress,
      lane: laneBuild,
      title: 'Implement cross-swimlane drag-and-drop reordering',
      desc: 'Allow cards to move smoothly between any (phase, status) intersection with optimistic updates and atomic server re-indexing.',
      priority: 'urgent',
      due: daysFromNow(2),
      assignee: jordanId,
      pos: 0,
      createdH: 72,
      updatedH: 3,
    },
    {
      id: 'tsk-plt-5',
      key: 'PLT-5',
      col: colProgress,
      lane: laneBuild,
      title: 'Build authenticated image & document attachment previews',
      desc: 'Support PNG/JPG/WebP inline thumbnails with full-screen lightbox plus secure downloads for PDF, Markdown, CSV, and Office documents.',
      priority: 'high',
      due: daysFromNow(3),
      assignee: mayaId,
      pos: 1,
      createdH: 68,
      updatedH: 5,
    },
    {
      id: 'tsk-plt-6',
      key: 'PLT-6',
      col: colReview,
      lane: laneBuild,
      title: 'Add high-density List View with multi-criteria filters',
      desc: 'Provide sortable table rows synced with the Kanban matrix, supporting live search, phase/status filtering, and inline updates.',
      priority: 'medium',
      due: daysFromNow(4),
      assignee: jordanId,
      pos: 0,
      createdH: 60,
      updatedH: 4,
    },
    {
      id: 'tsk-plt-7',
      key: 'PLT-7',
      col: colBacklog,
      lane: laneBuild,
      title: 'Keyboard shortcuts for task creation and view switching',
      desc: 'Add quick keys to toggle Board/List views and open the new task modal without lifting hands from the keyboard.',
      priority: 'low',
      due: daysFromNow(9),
      assignee: null,
      pos: 0,
      createdH: 55,
      updatedH: 55,
    },
    {
      id: 'tsk-plt-8',
      key: 'PLT-8',
      col: colBacklog,
      lane: laneRollout,
      title: 'Validate responsive touch targets on tablet and mobile',
      desc: 'Ensure sidebar drawer, sticky swimlane headers, and stacked list view meet 44px touch target requirements.',
      priority: 'medium',
      due: daysFromNow(6),
      assignee: jordanId,
      pos: 0,
      createdH: 42,
      updatedH: 14,
    },
    {
      id: 'tsk-plt-9',
      key: 'PLT-9',
      col: colProgress,
      lane: laneRollout,
      title: 'Verify Docker Compose volume persistence across restarts',
      desc: 'Confirm SQLite WAL database and uploaded attachment files survive container rebuilds and upgrades cleanly.',
      priority: 'high',
      due: daysFromNow(5),
      assignee: mayaId,
      pos: 0,
      createdH: 36,
      updatedH: 2,
    },
    {
      id: 'tsk-plt-10',
      key: 'PLT-10',
      col: colBacklog,
      lane: laneRollout,
      title: 'Run WCAG AA contrast audit in Light and Dark themes',
      desc: 'Inspect all slate surfaces, hairline borders, focus rings, and tabular figures across both color schemes.',
      priority: 'medium',
      due: daysFromNow(7),
      assignee: mayaId,
      pos: 1,
      createdH: 24,
      updatedH: 24,
    },
  ];

  for (const t of seedTasks) {
    insertTask.run(
      t.id,
      board1Id,
      t.key,
      t.col,
      t.lane,
      t.title,
      t.desc,
      t.priority,
      t.due,
      t.assignee,
      mayaId,
      t.pos,
      hoursAgo(t.createdH),
      hoursAgo(t.updatedH)
    );
  }

  // Seed real attachment files on featuredTaskId (1 generated wireframe image + 1 markdown document)
  const insertAttachment = db.prepare(
    `INSERT INTO attachments (id, task_id, uploaded_by, original_name, stored_name, mime_type, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const sourceMockup = path.resolve(
    process.cwd(),
    'src/assets/images/attachment_architecture_mockup_1796066072407.jpg'
  );
  if (fs.existsSync(sourceMockup)) {
    const storedImageName = 'seed-architecture-wireframes.jpg';
    const destPath = path.join(UPLOAD_DIR, storedImageName);
    fs.copyFileSync(sourceMockup, destPath);
    const stat = fs.statSync(destPath);
    insertAttachment.run(
      'att-seed-wireframe',
      featuredTaskId,
      mayaId,
      'architecture-wireframes.jpg',
      storedImageName,
      'image/jpeg',
      stat.size,
      hoursAgo(20)
    );
  }

  const runbookContent = `# Platform v2 Self-Hosting Runbook

## Persistent Volumes
- /app/data: SQLite database (strataboard.db + WAL files)
- /app/uploads: Uploaded image and document attachments

## Recommended Production Environment
- Set ENABLE_DEMO_AUTH=false
- Set SESSION_SECRET to a 32+ character random string
- Optionally configure ADMIN_EMAIL and ADMIN_PASSWORD for bootstrap

## Rollout Verification
1. Run docker compose up -d --build
2. Confirm /api/health returns {"status":"ok"}
3. Verify task drag-and-drop and attachment upload persistence across restart
`;
  const storedDocName = 'seed-rollout-runbook.md';
  const docPath = path.join(UPLOAD_DIR, storedDocName);
  fs.writeFileSync(docPath, runbookContent, 'utf-8');
  const docStat = fs.statSync(docPath);
  insertAttachment.run(
    'att-seed-runbook',
    featuredTaskId,
    jordanId,
    'rollout-runbook.md',
    storedDocName,
    'text/markdown',
    docStat.size,
    hoursAgo(16)
  );

  // Board 2: Self-Hosted Infrastructure (demonstrates different per-board roles!)
  const board2Id = 'brd-selfhosted-infra';
  db.prepare(
    `INSERT INTO boards (id, key_prefix, title, description, created_by, is_archived, task_seq, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, 5, ?, ?)`
  ).run(
    board2Id,
    'INF',
    'Self-Hosted Infrastructure',
    'Container hardening, automated SQLite snapshots, and reverse-proxy deployment recipes.',
    jordanId,
    hoursAgo(80),
    hoursAgo(5)
  );

  insertMember.run(board2Id, mayaId, 'admin', hoursAgo(80));
  insertMember.run(board2Id, jordanId, 'admin', hoursAgo(80));
  insertMember.run(board2Id, samiraId, 'editor', hoursAgo(78));

  const colInfQueued = 'col-inf-queued';
  const colInfActive = 'col-inf-active';
  const colInfVerified = 'col-inf-verified';
  insertCol.run(colInfQueued, board2Id, 'Queued', 0, null, hoursAgo(80));
  insertCol.run(colInfActive, board2Id, 'Active', 1, 3, hoursAgo(80));
  insertCol.run(colInfVerified, board2Id, 'Verified', 2, null, hoursAgo(80));

  const laneInfDocker = 'lane-inf-docker';
  const laneInfBackup = 'lane-inf-backup';
  insertLane.run(
    laneInfDocker,
    board2Id,
    'Containerization & Reverse Proxy',
    'Multi-stage Docker builds, non-root execution, and TLS termination templates.',
    0,
    hoursAgo(80)
  );
  insertLane.run(
    laneInfBackup,
    board2Id,
    'Backup & Observability',
    'Point-in-time SQLite WAL backups and container health endpoints.',
    1,
    hoursAgo(80)
  );

  const infTasks: Array<{
    id: string;
    key: string;
    col: string;
    lane: string;
    title: string;
    desc: string;
    priority: TaskPriority;
    due: string | null;
    assignee: string | null;
    pos: number;
    h: number;
  }> = [
    {
      id: 'tsk-inf-1',
      key: 'INF-1',
      col: colInfVerified,
      lane: laneInfDocker,
      title: 'Author multi-stage Dockerfile for Node 22 + better-sqlite3',
      desc: 'Compile native SQLite module in builder stage and copy slim runtime artifacts into final image.',
      priority: 'high',
      due: daysFromNow(-1),
      assignee: jordanId,
      pos: 0,
      h: 22,
    },
    {
      id: 'tsk-inf-2',
      key: 'INF-2',
      col: colInfActive,
      lane: laneInfDocker,
      title: 'Document Caddy & Nginx reverse proxy headers',
      desc: 'Provide sample proxy config preserving client upload body limits up to 10 MB.',
      priority: 'medium',
      due: daysFromNow(3),
      assignee: samiraId,
      pos: 0,
      h: 10,
    },
    {
      id: 'tsk-inf-3',
      key: 'INF-3',
      col: colInfQueued,
      lane: laneInfDocker,
      title: 'Publish ARM64 container build target for Raspberry Pi',
      desc: 'Enable teams to self-host StrataBoard on low-power ARM single-board servers.',
      priority: 'low',
      due: daysFromNow(14),
      assignee: jordanId,
      pos: 0,
      h: 40,
    },
    {
      id: 'tsk-inf-4',
      key: 'INF-4',
      col: colInfActive,
      lane: laneInfBackup,
      title: 'Automate nightly SQLite online backup script',
      desc: 'Snapshot strataboard.db safely using SQLite online backup API without locking active writers.',
      priority: 'high',
      due: daysFromNow(4),
      assignee: mayaId,
      pos: 0,
      h: 8,
    },
    {
      id: 'tsk-inf-5',
      key: 'INF-5',
      col: colInfVerified,
      lane: laneInfBackup,
      title: 'Expose /api/health endpoint for Docker healthchecks',
      desc: 'Return HTTP 200 after executing a lightweight SELECT 1 probe against SQLite.',
      priority: 'medium',
      due: daysFromNow(-3),
      assignee: jordanId,
      pos: 0,
      h: 32,
    },
  ];

  for (const t of infTasks) {
    insertTask.run(
      t.id,
      board2Id,
      t.key,
      t.col,
      t.lane,
      t.title,
      t.desc,
      t.priority,
      t.due,
      t.assignee,
      jordanId,
      t.pos,
      hoursAgo(t.h + 24),
      hoursAgo(t.h)
    );
  }

  // Seed chronological activity logs
  logActivity({
    boardId: board1Id,
    actorId: mayaId,
    action: 'board.created',
    summary: 'Created board Platform v2 Launch with 4 status columns and 3 phase swimlanes',
    createdAt: hoursAgo(96),
  });
  logActivity({
    boardId: board1Id,
    actorId: mayaId,
    action: 'member.added',
    summary: 'Added Jordan Patel as Editor and Samira Al-Mansoor as Viewer',
    createdAt: hoursAgo(94),
  });
  logActivity({
    boardId: board1Id,
    taskId: featuredTaskId,
    actorId: mayaId,
    action: 'attachment.uploaded',
    summary: 'Uploaded architecture-wireframes.jpg to PLT-1',
    createdAt: hoursAgo(20),
  });
  logActivity({
    boardId: board1Id,
    taskId: featuredTaskId,
    actorId: jordanId,
    action: 'attachment.uploaded',
    summary: 'Uploaded rollout-runbook.md to PLT-1',
    createdAt: hoursAgo(16),
  });
  logActivity({
    boardId: board1Id,
    taskId: featuredTaskId,
    actorId: mayaId,
    action: 'task.moved',
    summary: 'Moved PLT-1 from In Review to Done in Phase 1: Discovery & Architecture',
    createdAt: hoursAgo(14),
  });
  logActivity({
    boardId: board1Id,
    taskId: 'tsk-plt-6',
    actorId: jordanId,
    action: 'task.moved',
    summary: 'Moved PLT-6 from In Progress to In Review in Phase 2: Core Engineering',
    createdAt: hoursAgo(4),
  });
  logActivity({
    boardId: board1Id,
    taskId: 'tsk-plt-4',
    actorId: jordanId,
    action: 'task.updated',
    summary: 'Updated priority on PLT-4 to Urgent',
    createdAt: hoursAgo(3),
  });
  logActivity({
    boardId: board2Id,
    actorId: jordanId,
    action: 'board.created',
    summary: 'Created board Self-Hosted Infrastructure',
    createdAt: hoursAgo(80),
  });
  logActivity({
    boardId: board2Id,
    taskId: 'tsk-inf-2',
    actorId: samiraId,
    action: 'task.moved',
    summary: 'Moved INF-2 from Queued to Active in Containerization & Reverse Proxy',
    createdAt: hoursAgo(10),
  });
}

function seedSampleComments(): void {
  const existingComments = (
    db.prepare('SELECT COUNT(*) as c FROM task_comments').get() as { c: number }
  ).c;
  if (existingComments > 0) return;

  const plt1 = db.prepare('SELECT id FROM tasks WHERE id = ?').get('tsk-plt-1');
  const plt4 = db.prepare('SELECT id FROM tasks WHERE id = ?').get('tsk-plt-4');
  const maya = db.prepare('SELECT id FROM users WHERE id = ?').get('usr-maya-admin');
  const jordan = db.prepare('SELECT id FROM users WHERE id = ?').get('usr-jordan-editor');
  const samira = db.prepare('SELECT id FROM users WHERE id = ?').get('usr-samira-viewer');
  if (!plt1 || !maya || !jordan || !samira) return;

  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000).toISOString();

  const insertComment = db.prepare(
    `INSERT INTO task_comments (id, task_id, parent_id, author_id, body, created_at, updated_at, edited_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
  );
  const insertReaction = db.prepare(
    `INSERT OR IGNORE INTO comment_reactions (id, comment_id, user_id, emoji, created_at)
     VALUES (?, ?, ?, ?, ?)`
  );

  // Threaded discussion on PLT-1
  const c1 = 'cmt-seed-plt1-1';
  const c1r1 = 'cmt-seed-plt1-1-r1';
  const c1r2 = 'cmt-seed-plt1-1-r2';
  const c2 = 'cmt-seed-plt1-2';

  insertComment.run(
    c1,
    'tsk-plt-1',
    null,
    'usr-maya-admin',
    'Uploaded the updated swimlane matrix wireframes above. Key callouts for engineering:\n\n- Keep column widths fixed across every phase row so empty cells stay aligned\n- Collapse phase rows smoothly without losing sticky column headers\n- Use compact `48x40` thumbnails on board cards instead of full-height cover banners',
    hoursAgo(18),
    hoursAgo(18)
  );
  insertComment.run(
    c1r1,
    'tsk-plt-1',
    c1,
    'usr-jordan-editor',
    'Looks super clean! Confirmed that `repeat(N, minmax(0, 1fr))` with explicit min/max bounds keeps every phase column locked together even when a cell has zero items.',
    hoursAgo(16),
    hoursAgo(16)
  );
  insertComment.run(
    c1r2,
    'tsk-plt-1',
    c1,
    'usr-samira-viewer',
    'Reviewed from a stakeholder perspective — the collapsible phase headers make quarterly progress reviews much easier to scan.',
    hoursAgo(15),
    hoursAgo(15)
  );
  insertComment.run(
    c2,
    'tsk-plt-1',
    null,
    'usr-jordan-editor',
    'Also attached `rollout-runbook.md` so self-hosters have the Docker Compose volume layout ready for Phase 3.',
    hoursAgo(12),
    hoursAgo(12)
  );

  insertReaction.run(crypto.randomUUID(), c1, 'usr-jordan-editor', '🚀', hoursAgo(17));
  insertReaction.run(crypto.randomUUID(), c1, 'usr-samira-viewer', '👍', hoursAgo(15));
  insertReaction.run(crypto.randomUUID(), c1, 'usr-jordan-editor', '👍', hoursAgo(16));
  insertReaction.run(crypto.randomUUID(), c1r1, 'usr-maya-admin', '🎉', hoursAgo(15));
  insertReaction.run(crypto.randomUUID(), c1r2, 'usr-maya-admin', '❤️', hoursAgo(14));
  insertReaction.run(crypto.randomUUID(), c2, 'usr-maya-admin', '👍', hoursAgo(11));

  // Discussion on PLT-4 if present
  if (plt4) {
    const c3 = 'cmt-seed-plt4-1';
    const c3r1 = 'cmt-seed-plt4-1-r1';
    insertComment.run(
      c3,
      'tsk-plt-4',
      null,
      'usr-jordan-editor',
      'Cross-swimlane drag-and-drop now uses an atomic SQLite transaction to re-index both source and destination cells. Ready for QA edge-case testing.',
      hoursAgo(3),
      hoursAgo(3)
    );
    insertComment.run(
      c3r1,
      'tsk-plt-4',
      c3,
      'usr-maya-admin',
      'Tested dragging across phases and reordering within the same column — optimistic updates feel instant and survive reloads cleanly.',
      hoursAgo(2),
      hoursAgo(2)
    );
    insertReaction.run(crypto.randomUUID(), c3, 'usr-maya-admin', '🚀', hoursAgo(2));
    insertReaction.run(crypto.randomUUID(), c3, 'usr-samira-viewer', '👀', hoursAgo(1));
  }
}

initSchema();
seedDatabase();
seedSampleComments();
