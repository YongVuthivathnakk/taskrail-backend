# Notification Service

Part of **TaskRail** (CADT DevOps Project 2026). Owns notifications: creates them from task events, lists them per user and marks them read.

- Routes (through the gateway): `/api/notifications/*`
- Database: `notifications_db` (Postgres role `notif_svc`), owned by this service only
- Calls: none (receives task events from task-service).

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
| `DATABASE_URL` | `postgresql://notif_svc:<password>@postgres:5432/notifications_db` |
| `JWT_SECRET` | Shared secret for JWTs |

## Docker

Built by `docker compose up --build` from `taskrail-backend/` (multi-stage image, runs as non-root user `app`).
