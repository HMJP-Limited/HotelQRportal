import { Module, Global, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { TenantPrismaClient } from './tenant-prisma-client.js';

@Global()
@Module({
  providers: [
    {
      provide: PrismaClient,
      useFactory: () => new TenantPrismaClient(),
    },
  ],
  exports: [PrismaClient],
})
export class PrismaModule implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaModule.name);

  constructor(private readonly prisma: PrismaClient) {}

  async onModuleInit() {
    await this.prisma.$connect();
    this.logger.log('Prisma connected');
  }

  async onModuleDestroy() {
    await this.prisma.$disconnect();
  }
}
