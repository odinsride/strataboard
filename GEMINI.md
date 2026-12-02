# GEMINI.md — Agentic Coding Guide for StrataBoard (Antigravity)

This file provides authoritative architecture, conventions, security invariants, and verification workflows for AI coding agents working on **StrataBoard** in Antigravity or similar agentic IDEs.

---

## 1. Project Summary & Runtime Architecture

**StrataBoard** is a self-hostable Kanban and horizontal phase swimlane project management web application with built-in user management, per-board RBAC, Markdown descriptions, GitHub-style threaded comments & emoji reactions, authenticated file attachments, activity logs, and Light/Dark mode.

- **Single-process full-stack server (`server.ts`)**:
  - Express 4 serves all REST routes under `/api/*` (`server/routes.ts`).
  - In **development** (`NODE_ENV !== 'production'`), `server.ts` mounts Vite 8 in `middlewareMode: true` on the shared `http.Server` (`httpServer`).
  - In **production** (`NODE_ENV === 'production'`), `server.ts` serves static files from `dist/` and `/src/assets` with SPA fallback to `dist/index.html`.
- **Database (`server/db.ts`)**:
  - Synchronous SQLite via `better-sqlite3` stored at `${DATA_DIR}/strataboard.db` (default `./data/strataboard.db`, `/app/data/strataboard.db` in Docker).
  - Pragmas enforced on boot: `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`.
- **File storage**:
  - Uploaded attachments are stored on disk in `${UPLOAD_DIR}` (default `./uploads`, `/app/uploads` in Docker) under UUID filenames (`crypto.randomUUID() + ext`) and served strictly through authenticated `GET /api/attachments/:attachmentId/content`.
- **Frontend (`src/`)**:
  - React 19 + TypeScript SPA built with Vite 8 and Tailwind CSS v4 (`@tailwindcss/vite`).
  - Zero external state-management libraries or client-side routers; navigation state lives in `src/App.tsx`.

---

## 2. Repository Map

```text
.
├── .github/workflows/docker-publish.yml  # Multi-arch GHCR build & push on push to main / v* tags
├── Dockerfile                            # Multi-stage node:22-bookworm-slim build, non-root `node` user
├── docker-compose.yml                    # Self-hosted deployment with named data & uploads volumes
├── .dockerignore                         # Excludes data/, uploads/, node_modules/, secrets, docs
├── .env.example                          # Complete list of supported runtime environment variables
├── server.ts                             # Express + HTTP server + Vite dev middleware / prod static host
├── server/
│   ├── db.ts                             # SQLite connection, schema init, password/session crypto, RBAC helpers, seeding
│   └── routes.ts                         # All REST API endpoints (/api/health, auth, users, boards, columns, swimlanes, tasks, attachments, comments, reactions, activity)
├── src/
│   ├── main.tsx                          # React 19 root entry point
│   ├── index.css                         # Tailwind v4 `@import "tailwindcss";`, dark variant, font tokens, scrollbars
│   ├── types.ts                          # Shared frontend TypeScript models, priority/role metadata, formatters, reaction allowlist
│   ├── api.ts                            # Fetch wrapper with in-memory Bearer token management & typed API client
│   ├── App.tsx                           # Top-level shell: sidebar, header, view switcher, filters, modals, toast stack
│   ├── assets/images/                    # Pre-generated avatar portraits and sample wireframe mockup
│   └── components/
│       ├── AuthScreen.tsx                # Sign in, Register, and optional Quick Demo Sign-In
│       ├── BoardMatrixView.tsx           # Collapsible horizontal phase swimlanes x status columns with HTML5 drag-and-drop
│       ├── ListView.tsx                  # Sortable high-density desktop table + responsive mobile stacked list
│       ├── TaskDetailDrawer.tsx          # Slide-over work item editor, click-to-edit Markdown description, attachments + lightbox, tabs
│       ├── TaskCommentsSection.tsx       # GitHub-style comments, Write/Preview Markdown composer, two-level threads, emoji reactions
│       ├── MarkdownRenderer.tsx          # Safe react-markdown + remark-gfm renderer with strict URL sanitization
│       ├── CreateTaskModal.tsx           # Full task creation dialog (including click-to-edit Markdown description)
│       ├── CreateBoardModal.tsx          # Board creation dialog with initial columns & phase swimlanes
│       ├── BoardSettingsModal.tsx        # Board Admin settings: Members & Roles, Columns & Phases, Board details/delete
│       ├── UserManagementView.tsx        # Workspace team directory, user creation, role/active toggles, admin password reset
│       ├── ActivityLogView.tsx           # Board-level and cross-board chronological audit log viewer
│       ├── AuthImage.tsx                 # Fetches authenticated image blobs via Bearer header and revokes object URLs on unmount
│       └── Avatar.tsx                    # User portrait / deterministic initials fallback
└── docs/screenshots/                     # Captured UI screenshots referenced by README.md
```

---

## 3. Commands & Verification Workflow

Always run these checks after making code changes:

```bash
# TypeScript type-check (catches missing imports and type errors across client & server)
npm run lint

# Production frontend build (Vite bundle + copies src/assets/ into dist/src/assets/)
npm run build

# Start development server (Express + Vite HMR on http://localhost:3000)
npm run dev

# Health probe against running server
curl -fsS http://localhost:3000/api/health
```

### Critical Runtime Gotchas (Do Not Break)
1. **Vite 8 HMR & HTTP Server (`server.ts`)**: Keep `const httpServer = http.createServer(app);`, pass `hmr: { server: httpServer }` to `createViteServer`, and call `httpServer.listen(PORT, '0.0.0.0')`. Do **not** revert to `app.listen(...)` or `ws: false`, which causes Vite 8 `/@vite/client` WebSocket failures behind reverse proxies.
2. **Express Mounted in `server.ts`, Never `vite.config.ts`**: All backend routes belong in `server/routes.ts` mounted from `server.ts`.
3. **ESM `.js` Import Extensions on Backend**: `package.json` uses `"type": "module"`. Backend relative imports in `server.ts` and `server/routes.ts` use `.js` extensions (e.g., `import apiRouter from './server/routes.js'`).
4. **Docker Lockfile Compatibility**: The workspace may not commit `package-lock.json` (or may use `bun.lock`). Keep `Dockerfile`'s `if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi` pattern so CI builds never fail on missing lockfiles.

---

## 4. Database Schema & Conventions (`server/db.ts`)

All schema creation happens synchronously on startup in `initSchema()` via idempotent `CREATE TABLE IF NOT EXISTS` statements, followed by `seedDatabase()` and `seedSampleComments()`.

### Tables
- `users` (`id`, `email` UNIQUE COLLATE NOCASE, `name`, `password_hash`, `password_salt`, `workspace_role` IN `('admin','member')`, `avatar_url`, `is_active`, `created_at`)
- `sessions` (`token_hash` PK, `user_id` FK → `users`, `expires_at`, `created_at`)
- `boards` (`id`, `key_prefix`, `title`, `description`, `created_by`, `is_archived`, `task_seq`, `created_at`, `updated_at`)
- `board_members` (`board_id`, `user_id`, `role` IN `('admin','editor','viewer')`, `added_at`, PK `(board_id, user_id)`)
- `columns` (`id`, `board_id`, `title`, `position`, `wip_limit`, `created_at`)
- `swimlanes` (`id`, `board_id`, `title`, `description`, `position`, `is_collapsed`, `created_at`)
- `tasks` (`id`, `board_id`, `task_key`, `column_id`, `swimlane_id`, `title`, `description`, `priority` IN `('low','medium','high','urgent')`, `due_date`, `assignee_id`, `created_by`, `position`, `created_at`, `updated_at`)
- `attachments` (`id`, `task_id`, `uploaded_by`, `original_name`, `stored_name`, `mime_type`, `size_bytes`, `created_at`)
- `activity_logs` (`id`, `board_id`, `task_id`, `actor_id`, `action`, `summary`, `metadata_json`, `created_at`)
- `task_comments` (`id`, `task_id` FK → `tasks` CASCADE, `parent_id` FK → `task_comments` CASCADE, `author_id` FK → `users` SET NULL, `body`, `created_at`, `updated_at`, `edited_at`)
- `comment_reactions` (`id`, `comment_id` FK → `task_comments` CASCADE, `user_id` FK → `users` CASCADE, `emoji`, `created_at`, UNIQUE `(comment_id, user_id, emoji)`)

### Schema Change Rules
- **Additive, backward-compatible migrations**: Self-hosted users upgrade Docker images against an existing `strataboard.db`. Always use `CREATE TABLE IF NOT EXISTS` and, when adding columns to existing tables, check `PRAGMA table_info(<table>)` before running `ALTER TABLE ... ADD COLUMN`.
- **Parameterized queries only**: Never interpolate untrusted values into SQL strings.
- **Transactions for multi-row mutations**: Use `db.transaction(() => { ... })` whenever re-indexing positions (e.g., task moves, column/swimlane reorder or deletion) or creating compound entities.

---

## 5. Security & Access Control Invariants

Preserve all of the following security guarantees when adding or modifying features:

1. **Authentication & Sessions**:
   - Passwords are hashed with `crypto.scryptSync(password, salt, 64)` and verified with `crypto.timingSafeEqual`. Never store or return `password_hash` or `password_salt` in API responses (always map through `toSafeUser`).
   - Session tokens are 32 random bytes stored as HMAC-SHA256 digests (`hashSessionToken`) in `sessions`.
   - On the frontend (`src/api.ts`), the bearer token is kept **strictly in JS module memory** (`let authToken`) — **never** write auth tokens to `localStorage` or `sessionStorage`. Only UI theme preference (`strataboard-theme`) belongs in `localStorage`.
2. **Per-Board RBAC (`assertBoardAccess`)**:
   - Every board, column, swimlane, task, attachment, comment, reaction, and activity route MUST run `requireAuth` and verify board membership via `assertBoardAccess(boardId, req.user!, minRole, res)`.
   - Role hierarchy: `viewer` (1) < `editor` (2) < `admin` (3). `workspace_role === 'admin'` resolves to effective `'admin'` on all boards.
   - **Resource rules**:
     - Board structure & member management → `'admin'`
     - Task CRUD, drag-and-drop move, attachment upload/delete → `'editor'`
     - Read board/tasks/attachments/activity, post comments/replies, toggle reactions → `'viewer'`
     - Edit comment → comment author only (`comment.author_id === req.user.id`)
     - Delete comment → comment author OR Board Admin
     - User management (`POST /users`, `PATCH /users/:id`, `POST /users/:id/reset-password`) → `requireWorkspaceAdmin`
3. **File Upload & Download Safety**:
   - Multer enforces 10 MB cap, extension allowlist (`ALLOWED_EXTENSIONS`), and MIME allowlist (`ALLOWED_UPLOAD_MIMES`).
   - SVG is intentionally excluded from `INLINE_IMAGE_MIMES` to prevent script execution.
   - All filesystem reads/unlinks verify `path.resolve(UPLOAD_DIR, storedName).startsWith(UPLOAD_DIR + path.sep)`.
   - `GET /api/attachments/:id/content` sets `X-Content-Type-Options: nosniff` and sanitized `Content-Disposition`.
4. **Safe Markdown & XSS Prevention**:
   - Always render user-authored Markdown through `src/components/MarkdownRenderer.tsx` (`react-markdown` + `remark-gfm`). Never use `dangerouslySetInnerHTML`, `innerHTML`, or raw HTML plugins (`rehype-raw`).
   - Keep `sanitizeHref` allowing only `http://`, `https://`, `mailto:`, `/`, and `#`.
5. **No Wildcard Secrets or Browser Dialogs**:
   - Never hardcode secrets; read from `process.env` and document every new env var in `.env.example` and `README.md`.
   - Avoid `window.alert`, `window.confirm`, and `window.open` (use inline confirmation controls and in-app modals/toasts).

---

## 6. UI, Layout & Design Conventions

- **Tailwind CSS v4 (`src/index.css`)**:
  - Uses `@import "tailwindcss";` and `@custom-variant dark (&:where(.dark, .dark *));`.
  - Every surface, border, and text color must include paired light and `dark:` classes (Slate palette + subtle Indigo accents).
- **Typography**:
  - Display/headings: `font-display` (`Plus Jakarta Sans`)
  - Body/UI: `DM Sans`
  - Keys, counts, timestamps, code: `font-mono tabular-nums` (`JetBrains Mono`)
- **Visual Restraint**:
  - Avoid pill/chip enclosures on static metadata (priority, key, due date, counts use clean inline dot-separated text; interactive toggle buttons like emoji reactions are the deliberate exception).
  - Avoid thick left accent borders (`border-l-4`) on cards or blockquotes.
- **Board Matrix Alignment Invariant (`BoardMatrixView.tsx`)**:
  - Do **not** use `min-w-max` on the outer matrix wrapper. Keep explicit `matrixMinWidth`, `maxWidth: colsAreaMax`, `gridTemplateColumns: repeat(colCount, minmax(0, 1fr))`, and `min-w-0` on every cell so all phase rows stay locked to the sticky column headers even when cells are empty.
  - Card image previews stay compact (`w-12 h-10` thumbnail next to the title), never oversized banners.
- **Markdown Description Interaction (`TaskDetailDrawer.tsx`, `CreateTaskModal.tsx`)**:
  - Descriptions render as formatted Markdown by default; clicking the description area (except links) enters monospace `<textarea>` editing mode; clicking outside (`onBlur`) or pressing `Escape` exits edit mode, renders Markdown, and auto-saves changes in `TaskDetailDrawer`.

---

## 7. Checklist for Adding a New Feature End-to-End

1. **Database (`server/db.ts`)**: Add table/index in `initSchema()` (with safe additive checks if modifying existing tables) and optional idempotent demo seed data.
2. **Backend API (`server/routes.ts`)**: Add validated, parameterized Express handlers protected by `requireAuth` + `assertBoardAccess` / `requireWorkspaceAdmin`, and record audit events via `logActivity(...)`.
3. **Types & Client (`src/types.ts`, `src/api.ts`)**: Mirror response/request shapes in `src/types.ts` (add action labels to `formatActionLabel` if logging new activity actions) and add typed helpers in `src/api.ts`.
4. **UI (`src/components/*`, `src/App.tsx`)**: Build responsive, Light/Dark-paired React components adhering to RBAC props (`canEdit`, `isBoardAdmin`).
5. **Env / Packaging (`.env.example`, `docker-compose.yml`, `README.md`)**: If adding any `process.env.*` variable, update all three files.
6. **Verify**: Run `npm run lint` and `npm run build`, restart the server, and smoke-test new API endpoints and UI flows against `http://localhost:3000`.
