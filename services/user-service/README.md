# User Service

Part of **TaskRail** (CADT DevOps Project 2026). Owns users, teams and team membership, and handles auth (register, login, refresh; issues JWTs).

- Routes (through the gateway): `/api/auth/*`, `/api/users/*`, `/api/teams/*`
- Database: `users_db` (Postgres role `user_svc`), owned by this service only
- Calls: none (called by task-service to validate assignees).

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

| Variable          | Purpose                                                   |
| ----------------- | --------------------------------------------------------- |
| `PORT`            | HTTP port (default 3000)                                  |
| `DATABASE_URL`    | `postgresql://user_svc:<password>@postgres:5432/users_db` |
| `JWT_SECRET`      | Shared secret for JWTs                                    |
| `JWT_ACCESS_TTL`  | Access token lifetime (default 15m)                       |
| `JWT_REFRESH_TTL` | Refresh token lifetime (default 7d)                       |

## Docker

Built by `docker compose up --build` from `taskrail-backend/` (multi-stage image, runs as non-root user `app`).
