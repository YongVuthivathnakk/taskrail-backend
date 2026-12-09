import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
// @prisma/client is CommonJS: take PrismaClient from the default export in this ESM app.
import prismaPkg from '@prisma/client';

const { PrismaClient } = prismaPkg;

/** Prisma 7 talks to Postgres through the `pg` driver adapter. The URL comes from DATABASE_URL. */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
