// In-memory stand-in for the parts of PrismaClient that TeamsService uses, so the team rules can be
// tested without a database. $transaction snapshots the data and restores it if the callback
// throws, like a real rollback.
import type { TeamRole } from '@prisma/client';

export interface UserRow {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}
export interface OtpRow {
  userId: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  sentAt: Date;
}
export interface TeamRow {
  id: string;
  name: string;
  isDefault: boolean;
  deletedAt: Date | null;
  cleanedUpAt: Date | null;
  createdAt: Date;
}
export interface MemberRow {
  userId: string;
  teamId: string;
  role: TeamRole;
  createdAt: Date;
}

interface Data {
  users: UserRow[];
  teams: TeamRow[];
  members: MemberRow[];
  otps: OtpRow[];
}

type MemberKey = { userId_teamId: { userId: string; teamId: string } };
type Include = { team?: boolean; user?: boolean };

/** The nested write AuthService.register uses: user + one membership + its new team. */
interface UserCreateData {
  name: string;
  email: string;
  passwordHash: string;
  memberships?: { create: { role: TeamRole; team: { create: { name: string; isDefault?: boolean } } } };
}

let seq = 0;

export class FakePrisma {
  data: Data = { users: [], teams: [], members: [], otps: [] };

  // ---- seed helpers ----
  addUser(id: string, name = id): UserRow {
    const user = { id, email: `${id}@test.dev`, name, passwordHash: 'x', emailVerifiedAt: new Date(), createdAt: new Date() };
    this.data.users.push(user);
    return user;
  }
  addTeam(id: string, name: string, isDefault = false): TeamRow {
    const team = { id, name, isDefault, deletedAt: null, cleanedUpAt: null, createdAt: new Date(Date.now() + seq++) };
    this.data.teams.push(team);
    return team;
  }
  addMember(teamId: string, userId: string, role: TeamRole): void {
    this.data.members.push({ teamId, userId, role, createdAt: new Date() });
  }
  role(teamId: string, userId: string): TeamRole | undefined {
    return this.data.members.find((m) => m.teamId === teamId && m.userId === userId)?.role;
  }
  getTeam(id: string): TeamRow | undefined {
    return this.data.teams.find((t) => t.id === id);
  }

  // ---- PrismaClient surface ----
  user = {
    findUnique: ({ where }: { where: { id?: string; email?: string } }) =>
      Promise.resolve(
        this.data.users.find((u) => (where.id ? u.id === where.id : u.email === where.email)) ?? null,
      ),
    create: ({ data }: { data: UserCreateData }) => {
      // Like the unique index on User.email: Prisma raises P2002.
      if (this.data.users.some((u) => u.email === data.email)) {
        return Promise.reject(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));
      }
      const user = {
        id: `user-${++seq}`,
        email: data.email,
        name: data.name,
        passwordHash: data.passwordHash,
        emailVerifiedAt: null,
        createdAt: new Date(),
      };
      this.data.users.push(user);
      const membership = data.memberships?.create;
      if (membership) {
        const { name, isDefault = false } = membership.team.create;
        const team = this.addTeam(`team-${++seq}`, name, isDefault);
        this.addMember(team.id, user.id, membership.role);
      }
      return Promise.resolve(user);
    },
    update: ({ where, data }: { where: { id: string }; data: Partial<UserRow> }) => {
      const user = this.data.users.find((u) => u.id === where.id);
      if (!user) return Promise.reject(new Error('Record to update not found'));
      Object.assign(user, data);
      return Promise.resolve(user);
    },
  };

  emailOtp = {
    findUnique: ({ where }: { where: { userId: string } }) =>
      Promise.resolve(this.otp(where.userId) ?? null),
    upsert: ({ where, create, update }: { where: { userId: string }; create: OtpRow; update: Omit<OtpRow, 'userId'> }) => {
      const row = this.otp(where.userId);
      if (row) Object.assign(row, update);
      else this.data.otps.push({ ...create });
      return Promise.resolve(this.otp(where.userId));
    },
    update: ({ where, data }: { where: { userId: string }; data: { attempts: { increment: number } } }) => {
      const row = this.otp(where.userId);
      if (!row) return Promise.reject(new Error('Record to update not found'));
      row.attempts += data.attempts.increment;
      return Promise.resolve(row);
    },
    delete: ({ where }: { where: { userId: string } }) => {
      const row = this.otp(where.userId);
      this.data.otps = this.data.otps.filter((o) => o !== row);
      return Promise.resolve(row);
    },
  };

  otp(userId: string): OtpRow | undefined {
    return this.data.otps.find((o) => o.userId === userId);
  }

  team = {
    create: ({ data }: { data: { name: string; isDefault?: boolean } }) =>
      Promise.resolve(this.addTeam(`team-${++seq}`, data.name, data.isDefault ?? false)),
    findUnique: ({ where }: { where: { id: string } }) => Promise.resolve(this.getTeam(where.id) ?? null),
    findMany: () =>
      Promise.resolve(
        this.data.teams.filter((t) => t.deletedAt && !t.cleanedUpAt).map((t) => ({ id: t.id })),
      ),
    update: ({ where, data }: { where: { id: string }; data: Partial<TeamRow> }) => {
      const team = this.getTeam(where.id);
      if (!team) return Promise.reject(new Error('Record to update not found'));
      Object.assign(team, data);
      return Promise.resolve(team);
    },
  };

  teamMember = {
    findUnique: ({ where, include }: { where: MemberKey; include?: Include }) => {
      const row = this.findMember(where);
      return Promise.resolve(row ? this.withRelations(row, include) : null);
    },
    findMany: ({ where, include }: { where: { userId?: string; teamId?: string }; include?: Include }) =>
      Promise.resolve(
        this.data.members
          .filter((m) => (!where.userId || m.userId === where.userId) && (!where.teamId || m.teamId === where.teamId))
          .map((m) => this.withRelations(m, include)),
      ),
    create: ({ data }: { data: { teamId: string; userId: string; role: TeamRole } }) => {
      const row = { ...data, createdAt: new Date() };
      this.data.members.push(row);
      return Promise.resolve(row);
    },
    update: ({ where, data, include }: { where: MemberKey; data: { role: TeamRole }; include?: Include }) => {
      const row = this.findMember(where);
      if (!row) return Promise.reject(new Error('Record to update not found'));
      row.role = data.role;
      return Promise.resolve(this.withRelations(row, include));
    },
    delete: ({ where }: { where: MemberKey }) => {
      const row = this.findMember(where);
      this.data.members = this.data.members.filter((m) => m !== row);
      return Promise.resolve(row);
    },
    count: ({ where }: { where: { teamId: string; role: TeamRole } }) =>
      Promise.resolve(this.data.members.filter((m) => m.teamId === where.teamId && m.role === where.role).length),
  };

  async $transaction<T>(fn: (tx: this) => Promise<T>): Promise<T> {
    const snapshot = structuredClone(this.data);
    try {
      return await fn(this);
    } catch (err) {
      this.data = snapshot;
      throw err;
    }
  }

  private findMember({ userId_teamId: k }: MemberKey): MemberRow | undefined {
    return this.data.members.find((m) => m.userId === k.userId && m.teamId === k.teamId);
  }

  /** Like Prisma's `include`: attaches the related team and/or user. */
  private withRelations(row: MemberRow, include?: Include) {
    return {
      ...row,
      ...(include?.team ? { team: this.getTeam(row.teamId) } : {}),
      ...(include?.user ? { user: this.data.users.find((u) => u.id === row.userId) } : {}),
    };
  }
}
