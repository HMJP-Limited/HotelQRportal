import { IoAdapter } from '@nestjs/platform-socket.io';
import type { INestApplicationContext } from '@nestjs/common';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';

/** Socket.IO fan-out through Valkey so every API instance shares the same rooms. */
export class ValkeyIoAdapter extends IoAdapter {
  private publisher?: Redis;
  private subscriber?: Redis;

  constructor(
    app: INestApplicationContext,
    private readonly valkeyUrl: string,
  ) {
    super(app);
  }

  async connect(): Promise<void> {
    this.publisher = new Redis(this.valkeyUrl, {
      enableReadyCheck: true,
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    this.subscriber = this.publisher.duplicate();
    await Promise.all([this.publisher.connect(), this.subscriber.connect()]);
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    if (!this.publisher || !this.subscriber) {
      throw new Error('Valkey Socket.IO adapter must connect before the server starts');
    }
    const server = super.createIOServer(port, options) as Server;
    server.adapter(createAdapter(this.publisher, this.subscriber));
    return server;
  }

  override async close(server: Parameters<IoAdapter['close']>[0]): Promise<void> {
    await super.close(server);
  }

  override async dispose(): Promise<void> {
    await Promise.allSettled([this.publisher?.quit(), this.subscriber?.quit()]);
    this.publisher = undefined;
    this.subscriber = undefined;
  }
}
