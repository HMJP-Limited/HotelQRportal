import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import pg from 'pg';

/** PostgreSQL notifications are delivered after COMMIT, across every API instance. */
@Injectable()
export class StaffRevocationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StaffRevocationService.name);
  private client?: pg.Client;
  private ready = false;
  private stopped = false;
  private retry?: ReturnType<typeof setTimeout>;
  private readonly listeners = new Set<(userId?: string) => void>();
  constructor(private readonly config: ConfigService) {}
  isReady() {
    return this.ready;
  }
  watch(listener: (userId?: string) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  async onModuleInit() {
    await this.connect();
  }
  private async connect() {
    const client = new pg.Client({
      connectionString: this.config.get<string>('database.url') ?? process.env.DATABASE_URL,
      connectionTimeoutMillis: 10_000,
      application_name: 'hotelqr-staff-revocation',
    });
    this.client = client;
    const lost = () => {
      if (!this.stopped && this.client === client && this.ready) this.connectionLost(client);
    };
    client.on('error', lost);
    client.on('end', lost);
    client.on('notification', (notification) => {
      if (notification.channel !== 'hotelqr_staff_auth' || !notification.payload) return;
      try {
        const value = JSON.parse(notification.payload) as { userId?: unknown };
        if (typeof value.userId === 'string' && /^[A-Za-z0-9-]{1,128}$/.test(value.userId))
          this.publish(value.userId);
      } catch {
        /* Ignore malformed notifications; they contain no trusted credential data. */
      }
    });
    try {
      await client.connect();
      const migration = await client.query(
        'SELECT 1 FROM pg_trigger WHERE tgname=$1 AND NOT tgisinternal',
        ['hotelqr_staff_auth_changed'],
      );
      if (!migration.rowCount) throw new Error('Staff session notification migration is required');
      await client.query('LISTEN hotelqr_staff_auth');
      this.ready = true;
    } catch {
      this.client = undefined;
      await client.end().catch(() => undefined);
      throw new Error('Staff live-session revocation listener could not start');
    }
  }
  private publish(userId?: string) {
    for (const listener of this.listeners) {
      try {
        listener(userId);
      } catch {
        this.logger.error('Staff realtime revocation delivery failed');
      }
    }
  }
  private connectionLost(client: pg.Client) {
    this.ready = false;
    this.client = undefined;
    this.publish();
    void client.end().catch(() => undefined);
    this.logger.warn(
      'Staff live-session listener disconnected; live staff connections closed until recovery',
    );
    this.schedule();
  }
  private schedule() {
    if (this.stopped || this.retry) return;
    this.retry = setTimeout(() => {
      this.retry = undefined;
      void this.connect().catch(() => this.schedule());
    }, 2000);
    this.retry.unref();
  }
  async onModuleDestroy() {
    this.stopped = true;
    this.ready = false;
    if (this.retry) clearTimeout(this.retry);
    const client = this.client;
    this.client = undefined;
    if (client) await client.end().catch(() => undefined);
    this.listeners.clear();
  }
}
