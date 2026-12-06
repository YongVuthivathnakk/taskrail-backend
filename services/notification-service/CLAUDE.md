@AGENTS.md

# Notification Service (TaskRail)

Owns notifications: creates them from task events, lists them per user and marks them read. See the repo-root `CLAUDE.md` for the whole project.

- Routes via gateway: `/api/notifications/*`
- Owns database `notifications_db` (role `notif_svc`). No foreign keys to other services' data; their ids are plain strings.
- Calls: none (receives task events from task-service).

## Package manager: pnpm only

- Use `pnpm` for everything. Never `npm`/`npx`/`yarn`; never create `package-lock.json`.
- Install: `pnpm install`. Add deps: `pnpm add <pkg>` / `pnpm add -D <pkg>`. One-off CLIs: `pnpm dlx <pkg>`; local binaries: `pnpm exec <bin>` (e.g. `pnpm exec prisma generate`).
- Commit `pnpm-lock.yaml`; the Dockerfile runs `pnpm install --frozen-lockfile`.
- Packages with install scripts must be listed under `allowBuilds` in `pnpm-workspace.yaml`.

## Commands

- Dev: `pnpm start:dev` · Test: `pnpm test`, `pnpm test:e2e` · Lint: `pnpm lint` · Build: `pnpm build`
- Prisma: `pnpm exec prisma generate`, `pnpm exec prisma migrate dev --name <name>`
