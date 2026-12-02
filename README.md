# StrataBoard

**StrataBoard** is a self-hostable Kanban and horizontal swimlane project management workspace backed by SQLite and packaged for single-command deployment with Docker Compose and GitHub Container Registry (GHCR).

Organize multi-phase initiatives as collapsible horizontal swimlanes intersecting customizable status columns, switch seamlessly to a high-density List View, collaborate with Markdown descriptions, GitHub-style threaded comments, emoji reactions, and authenticated file attachments, and manage team permissions per board with full activity logging.

---

## Features

- **Horizontal Phase Swimlanes & Cross-Swimlane Drag-and-Drop** — Group project phases as collapsible rows intersecting customizable status columns (with optional WIP limits). Drag cards smoothly within or across phases and status columns with atomic SQLite reordering.
- **High-Density List View** — Sortable table synced with your board, complete with live search, phase/status/priority/assignee filters, inline edits, and a responsive mobile layout.
- **Markdown Work Item Descriptions** — Click inside any description to edit GitHub-Flavored Markdown (headings, lists, checklists, tables, inline/fenced code, links) and click outside to render and auto-save.
- **GitHub-Style Comments, Threading & Emoji Reactions** — Collaborate on every work item with Markdown Write/Preview composers, collapsible threaded replies, inline editing/deletion, and toggleable emoji reactions (`👍`, `👎`, `😄`, `🎉`, `😕`, `❤️`, `🚀`, `👀`).
- **Image & Document Attachments** — Upload images (PNG, JPG, WebP, GIF) with compact card thumbnails and full-screen lightbox previews, plus documents (PDF, Markdown, TXT, CSV, JSON, DOC/X, XLS/X) up to 10 MB with authenticated downloads.
- **Built-in User Management & Per-Board RBAC** — Manage Workspace Admins/Members and assign **Admin**, **Editor**, or **Viewer** roles independently per board, with password changes and admin password resets.
- **Board & Workspace Activity Logs** — Chronological audit trail covering task creation, cross-swimlane moves, attachment uploads, comments, board structure edits, and role changes.
- **Responsive Light & Dark Mode** — Full keyboard navigation, mobile navigation drawer, and automatic or manual Light/Dark theme switching.
- **Zero-Dependency SQLite Persistence** — Powered by `better-sqlite3` in WAL mode; no external database server required.

---

## Screenshots

### Swimlane Kanban Board (Light & Dark Mode)

![StrataBoard Swimlane Board — Light Mode](docs/screenshots/board-light.png)

![StrataBoard Swimlane Board — Dark Mode](docs/screenshots/board-dark.png)

### High-Density List View

![StrataBoard List View](docs/screenshots/list-view.png)

### Work Item Details, Markdown Descriptions & File Attachments

![StrataBoard Work Item Detail Drawer](docs/screenshots/task-detail.png)

### GitHub-Style Threaded Comments & Emoji Reactions

![StrataBoard Threaded Comments and Emoji Reactions](docs/screenshots/task-comments.png)

---

## Quick Start with Docker Compose

StrataBoard requires only two persistent volumes (`/app/data` for the SQLite database and `/app/uploads` for file attachments).

### Option 1: Run Using the Pre-Built GHCR Image (Recommended)

1. Create a directory for your deployment and add a `docker-compose.yml` file (replace `<owner>/<repo>` with your GitHub username/org and repository name):

```yaml
services:
  strataboard:
    image: ghcr.io/<owner>/<repo>:latest
    container_name: strataboard
    restart: unless-stopped
    ports:
      - "${PORT:-3000}:3000"
    environment:
      NODE_ENV: production
      PORT: 3000
      DATA_DIR: /app/data
      UPLOAD_DIR: /app/uploads
      SESSION_SECRET: "${SESSION_SECRET}"
      ENABLE_DEMO_AUTH: "${ENABLE_DEMO_AUTH:-false}"
      ADMIN_EMAIL: "${ADMIN_EMAIL:-}"
      ADMIN_PASSWORD: "${ADMIN_PASSWORD:-}"
      APP_URL: "${APP_URL:-http://localhost:3000}"
    volumes:
      - strataboard_data:/app/data
      - strataboard_uploads:/app/uploads
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://localhost:3000/api/health"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 15s

volumes:
  strataboard_data:
  strataboard_uploads:
```

2. Create a `.env` file next to `docker-compose.yml`:

```bash
# Generate a strong session secret (32+ random bytes)
SESSION_SECRET=$(openssl rand -hex 32)

cat <<EOF > .env
PORT=3000
SESSION_SECRET=${SESSION_SECRET}
ENABLE_DEMO_AUTH=false
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=change-me-to-a-strong-password
APP_URL=https://boards.example.com
EOF
```

3. Pull and start StrataBoard:

```bash
docker compose pull
docker compose up -d
```

4. Verify the container is healthy:

```bash
curl -fsS http://localhost:3000/api/health
# {"status":"ok","database":"sqlite","timestamp":"..."}
```

Open `http://localhost:3000` in your browser.

---

### Option 2: Build Locally from Source with Docker Compose

```bash
git clone https://github.com/<owner>/<repo>.git
cd <repo>
cp .env.example .env
# Edit .env as needed (set SESSION_SECRET and ENABLE_DEMO_AUTH=false for production)
docker compose up -d --build
```

You can also use the repository's `docker-compose.yml` directly with a published GHCR image by setting `STRATABOARD_IMAGE`:

```bash
STRATABOARD_IMAGE=ghcr.io/<owner>/<repo>:latest docker compose up -d --no-build
```

---

### Updating a Docker Compose Deployment

```bash
docker compose pull
docker compose up -d
```

Your SQLite database (`strataboard_data`) and uploaded files (`strataboard_uploads`) persist across image upgrades and container restarts.

### Host Bind Mounts & Permissions

The container runs as the non-root `node` user (`UID 1000`, `GID 1000`). Named Docker volumes work automatically. If you prefer host bind mounts instead of named volumes:

```yaml
volumes:
  - ./data:/app/data
  - ./uploads:/app/uploads
```

Ensure the host directories are writable by UID `1000`:

```bash
mkdir -p ./data ./uploads
chown -R 1000:1000 ./data ./uploads
```

### Reverse Proxy Note (Nginx / Caddy)

StrataBoard accepts file uploads up to **10 MB**. If running behind Nginx or Caddy, make sure your reverse proxy allows at least `12m` request bodies:

- **Nginx**: `client_max_body_size 12m;`
- **Caddy**: Handles 10 MB uploads out of the box with `reverse_proxy strataboard:3000`.

### Backing Up SQLite Safely

Because StrataBoard uses SQLite WAL mode, use SQLite's online `.backup` command or copy the volume while the container is stopped:

```bash
docker compose stop strataboard
docker run --rm -v strataboard_data:/data -v "$(pwd)":/backup alpine \
  tar czf /backup/strataboard-data-$(date +%F).tar.gz -C /data .
docker compose start strataboard
```

---

## Environment Variables

All configuration is controlled via environment variables (see `.env.example`).

| Variable | Required | Default (Local) | Default (Docker) | Description |
| :--- | :---: | :--- | :--- | :--- |
| `PORT` | No | `3000` | `3000` | TCP port the Express server listens on inside the container (and host port mapping in `docker-compose.yml`). |
| `NODE_ENV` | No | `development` | `production` | Runtime mode. `development` mounts Vite dev middleware; `production` serves pre-built static assets from `dist/`. |
| `DATA_DIR` | No | `./data` | `/app/data` | Filesystem directory storing `strataboard.db` and its SQLite WAL/SHM files. Mount as a persistent volume in Docker. |
| `UPLOAD_DIR` | No | `./uploads` | `/app/uploads` | Filesystem directory storing uploaded image and document attachments. Mount as a persistent volume in Docker. |
| `SESSION_SECRET` | Recommended in prod | Auto-generated random 32-byte hex (in memory) | Auto-generated random 32-byte hex (in memory) | HMAC-SHA256 secret used to hash bearer session tokens in SQLite. **Set a fixed 32+ character secret in production** so active user sessions remain valid across container restarts. |
| `ENABLE_DEMO_AUTH` | No | `true` | `true` | Controls the one-click Quick Demo Sign-In buttons and automatic sample board access for newly registered users. Any value other than `"false"` keeps demo login enabled. **Set to `false` in production.** |
| `ADMIN_EMAIL` | No | *(empty)* | *(empty)* | Optional email address for an unattended initial Workspace Admin account bootstrapped on startup. Requires `ADMIN_PASSWORD` (min 8 chars). |
| `ADMIN_PASSWORD` | No | *(empty)* | *(empty)* | Password for the bootstrapped `ADMIN_EMAIL` account (minimum 8 characters, stored hashed with `scrypt`). Ignored if the user already exists. |
| `APP_URL` | No | `http://localhost:3000` | `http://localhost:3000` | Public base URL where StrataBoard is hosted (useful for deployment documentation and self-referential links). |
| `STRATABOARD_IMAGE` | No | `strataboard:local` | `strataboard:local` | Used by `docker-compose.yml` to choose between building locally or pulling a GHCR image (e.g. `ghcr.io/<owner>/<repo>:latest`). |
| `DISABLE_HMR` | No | `false` | *(unused in prod)* | Development-only Vite flag. Set to `true` to disable Vite HMR and file watching during automated/remote dev sessions. |

---

## First-Run Authentication & Access Control

- **Demo Mode (`ENABLE_DEMO_AUTH=true`)**: Seeds two sample boards (*Platform v2 Launch* and *Self-Hosted Infrastructure*), sample attachments, threaded comments, and three demo personas (**Maya Chen** — Workspace & Board Admin, **Jordan Patel** — Editor/Admin, **Samira Al-Mansoor** — Viewer/Editor) accessible via one-click sign-in.
- **Production Mode (`ENABLE_DEMO_AUTH=false`)**: Hides demo sign-in. Either configure `ADMIN_EMAIL` + `ADMIN_PASSWORD` on first boot, or register your first account via the UI (the first registered non-demo account automatically receives **Workspace Admin** privileges).
- **Per-Board Roles**:
  - **Admin** — Full control over board settings, columns, horizontal swimlanes, member roles, tasks, attachments, and comment moderation.
  - **Editor** — Create, edit, drag-and-drop, and delete tasks, manage attachments, and participate in comments & reactions.
  - **Viewer** — Read-only access to board tasks and attachments; can still post comments, reply in threads, and add emoji reactions.

---

## GitHub Container Registry (GHCR) CI/CD

This repository includes `.github/workflows/docker-publish.yml`, which automatically builds multi-architecture (`linux/amd64` and `linux/arm64`) container images and publishes them to GHCR (`ghcr.io/<owner>/<repo>`).

### Triggers

- **Push to `main`** — Builds and publishes `:latest`, `:main`, and `:sha-<short>` tags with build provenance attestations.
- **SemVer tags (`v*.*.*`)** — Builds and publishes `:X.Y.Z`, `:X.Y`, and `:sha-<short>` tags.
- **Pull requests targeting `main`** — Runs a full build verification without pushing to the registry.
- **Manual trigger (`workflow_dispatch`)** — Trigger on demand from the GitHub Actions tab.

### First-Time Repository Setup on GitHub

1. Push your code to the `main` branch on GitHub. The workflow authenticates automatically with `GITHUB_TOKEN` (no extra secrets required).
2. In your repository settings (**Settings → Actions → General → Workflow permissions**), ensure workflows have permission to run (the workflow explicitly scopes permissions to `contents: read`, `packages: write`, `attestations: write`, and `id-token: write`).
3. After the first successful run, optionally make the package public under **GitHub Packages → Package settings → Change visibility** so servers can pull the image without `docker login ghcr.io`.

---

## Local Development

**Prerequisites:** Node.js 22+ and native build tools (`python3`, `make`, `g++`) for `better-sqlite3`.

```bash
# 1. Install dependencies
npm install

# 2. Configure local environment (optional)
cp .env.example .env

# 3. Start full-stack dev server (Express API + Vite HMR on http://localhost:3000)
npm run dev
```

### Useful Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts `tsx server.ts` with Express `/api/*` and Vite middleware on port `3000`. |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`). |
| `npm run build` | Builds the production frontend bundle into `dist/` and copies `src/assets/`. |
| `npm run start` | Runs the production server (`NODE_ENV=production tsx server.ts`). |

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, `lucide-react`, `react-markdown`, `remark-gfm`
- **Backend:** Node.js 22, Express 4 (`server.ts`, `server/routes.ts`), `multer`
- **Database:** SQLite via `better-sqlite3` (WAL mode, foreign keys enforced)
- **Containerization:** Multi-stage `node:22-bookworm-slim` Dockerfile, non-root `node` runtime, Docker Compose, GitHub Actions → GHCR
