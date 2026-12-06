@AGENTS.md

# Task Service (TaskRail)

Owns projects and tasks (Kanban status TODO / IN_PROGRESS / DONE, priority, assignee). See the repo-root `CLAUDE.md` for the whole project.

- Routes via gateway: `/api/projects/*`, `/api/tasks/*`
- Owns database `tasks_db` (role `task_svc`). No foreign keys to other services' data; their ids are plain strings.
- Calls: user-service (`GET /api/teams/:id/members/:userId`, membership and role, cached 45s in `MembershipService`), notification-service (best-effort cleanup). Uses `fetch` with the `INTERNAL_API_KEY` header.
- Every project (and later task) read or write calls `MembershipService.require(teamId, userId, roles?)`: 404 for non-members, 403 for the wrong role. Only ADMIN/OWNER create or delete projects.
- Internal endpoints (`src/internal/`, `INTERNAL_API_KEY`, not routed by the gateway): `DELETE /api/internal/teams/:teamId/projects`, `POST /api/internal/teams/:teamId/members/:userId/unassign`.
- Tasks CRUD is not built yet (plan step 4).

## Package manager: pnpm only

- Use `pnpm` for everything. Never `npm`/`npx`/`yarn`; never create `package-lock.json`.
- Install: `pnpm install`. Add deps: `pnpm add <pkg>` / `pnpm add -D <pkg>`. One-off CLIs: `pnpm dlx <pkg>`; local binaries: `pnpm exec <bin>` (e.g. `pnpm exec prisma generate`).
- Commit `pnpm-lock.yaml`; the Dockerfile runs `pnpm install --frozen-lockfile`.
- Packages with install scripts must be listed under `allowBuilds` in `pnpm-workspace.yaml`.

## Commands

- Dev: `pnpm start:dev` · Test: `pnpm test`, `pnpm test:e2e` · Lint: `pnpm lint` · Build: `pnpm build`
- Prisma: `pnpm exec prisma generate`, `pnpm exec prisma migrate dev --name <name>`
