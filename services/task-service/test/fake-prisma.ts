// In-memory stand-in for the parts of PrismaClient that TasksService uses, so the task rules can be
// tested without a database. Supports only the queries the service makes.
import type { Project, Task } from '@prisma/client';

type TaskWhere = { projectId?: string; status?: Task['status'] };
type TaskOrder = { position?: 'asc' | 'desc'; createdAt?: 'asc' | 'desc' };

let seq = 0;

export class FakePrisma {
  projects: Project[] = [];
  tasks: Task[] = [];

  // ---- seed helpers ----
  addProject(id: string, teamId: string, name = id): Project {
    const project = { id, name, teamId, createdAt: new Date() };
    this.projects.push(project);
    return project;
  }
  getTask(id: string): Task | undefined {
    return this.tasks.find((t) => t.id === id);
  }

  // ---- PrismaClient surface ----
  project = {
    findUnique: ({ where }: { where: { id: string } }) =>
      Promise.resolve(this.projects.find((p) => p.id === where.id) ?? null),
  };

  task = {
    findMany: ({ where, orderBy }: { where: TaskWhere; orderBy?: TaskOrder | TaskOrder[] }) =>
      Promise.resolve(this.sorted(this.matching(where), orderBy)),
    findFirst: ({ where, orderBy }: { where: TaskWhere; orderBy?: TaskOrder }) =>
      Promise.resolve(this.sorted(this.matching(where), orderBy)[0] ?? null),
    findUnique: ({ where, include }: { where: { id: string }; include?: { project?: boolean } }) => {
      const task = this.getTask(where.id);
      if (!task) return Promise.resolve(null);
      return Promise.resolve(
        include?.project ? { ...task, project: this.projects.find((p) => p.id === task.projectId) } : { ...task },
      );
    },
    create: ({ data }: { data: Omit<Task, 'id' | 'createdAt' | 'updatedAt'> }) => {
      const now = new Date(Date.now() + seq);
      const task: Task = { ...data, id: `task-${++seq}`, createdAt: now, updatedAt: now };
      this.tasks.push(task);
      return Promise.resolve({ ...task });
    },
    update: ({ where, data }: { where: { id: string }; data: Partial<Task> }) => {
      const task = this.getTask(where.id);
      if (!task) return Promise.reject(new Error('Record to update not found'));
      // Like Prisma: undefined means "leave as is", null clears the field.
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined) Object.assign(task, { [key]: value });
      }
      task.updatedAt = new Date();
      return Promise.resolve({ ...task });
    },
    delete: ({ where }: { where: { id: string } }) => {
      const task = this.getTask(where.id);
      this.tasks = this.tasks.filter((t) => t !== task);
      return Promise.resolve(task);
    },
  };

  private matching(where: TaskWhere): Task[] {
    return this.tasks.filter(
      (t) => (!where.projectId || t.projectId === where.projectId) && (!where.status || t.status === where.status),
    );
  }

  private sorted(tasks: Task[], orderBy?: TaskOrder | TaskOrder[]): Task[] {
    const orders = orderBy ? [orderBy].flat() : [];
    return [...tasks].sort((a, b) => {
      for (const order of orders) {
        const [key, dir] = Object.entries(order)[0] as ['position' | 'createdAt', 'asc' | 'desc'];
        const diff = Number(a[key]) - Number(b[key]);
        if (diff !== 0) return dir === 'asc' ? diff : -diff;
      }
      return 0;
    });
  }
}
