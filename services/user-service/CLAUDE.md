@AGENTS.md

# User Service (TaskRail)

Owns users, teams and team membership, and handles auth (register, login, refresh; issues JWTs). See the repo-root `CLAUDE.md` for the whole project.

- Routes via gateway: `/api/auth/*`, `/api/users/*`, `/api/teams/*`
- Owns database `users_db` (role `user_svc`). No foreign keys to other services' data; their ids are plain strings.
- Calls: task-service internal endpoints (delete a deleted team's projects; unassign a removed member). Called by task-service: `GET /api/teams/:id/members/:userId` (internal, `INTERNAL_API_KEY`).

## Teams and roles

- `TeamRole`: OWNER (exactly one per team; enforced in `TeamsService.transferOwnership` inside a transaction), ADMIN, MEMBER. The JWT holds only the user id; roles are looked up per request.
- `src/teams/`: `TeamsController` (JWT + `TeamRolesGuard`), `@TeamRoles('OWNER','ADMIN')` decorator. Non-members get 404 (never reveal a team), wrong role 403.
- Teams are soft-deleted (`deletedAt`). `TeamCleanupService` asks task-service to delete the projects and retries every 5 min until `cleanedUpAt` is set. The default team (`isDefault`, "My team") cannot be deleted; `createDefaultTeam` is for signup (auth module still to build).
- Tests: `src/teams/teams.spec.ts` runs the real controllers/guards/service on an in-memory Prisma fake (`test/fake-prisma.ts`).
- All routes are under the `/api` prefix (`main.ts`), matching the gateway.

## Package manager: pnpm only

- Use `pnpm` for everything. Never `npm`/`npx`/`yarn`; never create `package-lock.json`.
- Install: `pnpm install`. Add deps: `pnpm add <pkg>` / `pnpm add -D <pkg>`. One-off CLIs: `pnpm dlx <pkg>`; local binaries: `pnpm exec <bin>` (e.g. `pnpm exec prisma generate`).
- Commit `pnpm-lock.yaml`; the Dockerfile runs `pnpm install --frozen-lockfile`.
- Packages with install scripts must be listed under `allowBuilds` in `pnpm-workspace.yaml`.

## Commands

- Dev: `pnpm start:dev` · Test: `pnpm test`, `pnpm test:e2e` · Lint: `pnpm lint` · Build: `pnpm build`
- Prisma: `pnpm exec prisma generate`, `pnpm exec prisma migrate dev --name <name>`
