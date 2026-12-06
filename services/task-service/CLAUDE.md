@AGENTS.md

# Task Service (TaskRail)

Owns projects and tasks (Kanban status TODO / IN_PROGRESS / DONE, priority, assignee). See the repo-root `CLAUDE.md` for the whole project.

- Routes via gateway: `/api/projects/*`, `/api/tasks/*`
- Owns database `tasks_db` (role `task_svc`). No foreign keys to other services' data; their ids are plain strings.
- Calls: user-service (validate assignee), notification-service (task events), over REST with `@nestjs/axios`.

## Package manager: pnpm only

- Use `pnpm` for everything. Never `npm`/`npx`/`yarn`; never create `package-lock.json`.
- Install: `pnpm install`. Add deps: `pnpm add <pkg>` / `pnpm add -D <pkg>`. One-off CLIs: `pnpm dlx <pkg>`; local binaries: `pnpm exec <bin>` (e.g. `pnpm exec prisma generate`).
- Commit `pnpm-lock.yaml`; the Dockerfile runs `pnpm install --frozen-lockfile`.
- Packages with install scripts must be listed under `allowBuilds` in `pnpm-workspace.yaml`.

## Commands

- Dev: `pnpm start:dev` · Test: `pnpm test`, `pnpm test:e2e` · Lint: `pnpm lint` · Build: `pnpm build`
- Prisma: `pnpm exec prisma generate`, `pnpm exec prisma migrate dev --name <name>`
