# Task Service

Part of **TaskRail** (CADT DevOps Project 2026). Owns projects and tasks (Kanban status TODO / IN_PROGRESS / DONE, priority, assignee).

- Routes (through the gateway): `/api/projects/*`, `/api/tasks/*`
- Database: `tasks_db` (Postgres role `task_svc`), owned by this service only
- Calls: user-service (validate assignee), notification-service (task events), over REST with `@nestjs/axios`.

## Requirements

- Node.js 22
- pnpm (version pinned in `package.json` → `packageManager`; run `corepack enable` once and the right version is used automatically)

This service uses **pnpm only**. Do not run `npm install` or commit a `package-lock.json`.

## Setup

```bash
corepack enable          # once per machine
pnpm install             # creates/updates pnpm-lock.yaml (commit it: the Dockerfile needs it)
pnpm exec prisma generate
pnpm exec prisma migrate dev --name init   # first time, needs DATABASE_URL
```

If pnpm reports ignored build scripts, run `pnpm approve-builds` (the allowlist is in `pnpm-workspace.yaml` under `allowBuilds`).

## Run

```bash
pnpm start:dev     # watch mode on PORT (default 3000)
pnpm build && pnpm start:prod
```

## Test and lint

```bash
pnpm test          # unit tests (Vitest)
pnpm test:e2e      # e2e tests (Vitest + Supertest)
pnpm test:cov      # coverage
pnpm lint          # oxlint
```

## Environment

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port (default 3000) |
| `DATABASE_URL` | `postgresql://task_svc:<password>@postgres:5432/tasks_db` |
| `JWT_SECRET` | Shared secret for JWTs |
| `USER_SERVICE_URL` | e.g. `http://user-service:3000` |
| `NOTIFICATION_SERVICE_URL` | e.g. `http://notification-service:3000` |

## Docker

Built by `docker compose up --build` from `taskrail-backend/` (multi-stage image, runs as non-root user `app`).
