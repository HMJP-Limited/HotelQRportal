import { PayrollDispatcher } from '../foundation/pay-dispatch.js';
import { MobileAlerts } from './mobile-alerts.processor.js';
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { FirsModule } from '../firs/firs.module.js';
import { PmsModule } from '../pms/pms.module.js';
import { PrivacyModule } from '../privacy/privacy.module.js';
import { PaymentModule } from '../payment/payment.module.js';
import { WebhookModule } from '../webhook/webhook.module.js';
import { StaffModule } from '../staff/staff.module.js';

// Queue processors
import { PmsProcessor } from './pms.processor.js';
import { FirsProcessor } from './firs.processor.js';
import { PrivacyProcessor } from './privacy.processor.js';
import { PrivacyScheduler } from './privacy.scheduler.js';
import { PaymentProcessor } from './payment.processor.js';
import { PaymentScheduler } from './payment.scheduler.js';
import { PmsScheduler } from './pms.scheduler.js';
import { FirsScheduler } from './firs.scheduler.js';
import { WebhookProcessor } from './webhook.processor.js';
import { WebhookScheduler } from './webhook.scheduler.js';
import { PrinterProcessor } from './printer.processor.js';
import { PrinterScheduler } from './printer.scheduler.js';

@Module({
  imports: [
    FirsModule,
    PmsModule,
    PrivacyModule,
    PaymentModule,
    WebhookModule,
    StaffModule,
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => {
        const valkeyUrl = new URL(
          config.get<string>('valkey.url') ?? 'redis://hotelqrportal-valkey:6379',
        );

        return {
          connection: {
            host: valkeyUrl.hostname,
            port: Number(valkeyUrl.port || '6379'),
            username: valkeyUrl.username || undefined,
            password: valkeyUrl.password || undefined,
          },
        };
      },
      inject: [ConfigService],
    }),
    BullModule.registerQueue({
      name: 'pms',
    }),
    BullModule.registerQueue({
      name: 'firs',
    }),
    BullModule.registerQueue({
      name: 'sms',
    }),
    BullModule.registerQueue({
      name: 'webpush',
    }),
    BullModule.registerQueue({
      name: 'privacy',
    }),
    BullModule.registerQueue({
      name: 'payment',
    }),
    BullModule.registerQueue({ name: 'webhook' }),
    BullModule.registerQueue({ name: 'printer' }),
    BullModule.registerQueue({ name: 'mobile-alerts' }),
  ],
  providers: [
    MobileAlerts,
    PmsProcessor,
    FirsProcessor,
    PrivacyProcessor,
    PrivacyScheduler,
    PaymentProcessor,
    PaymentScheduler,
    PmsScheduler,
    FirsScheduler,
    WebhookProcessor,
    WebhookScheduler,
    PayrollDispatcher,
    PrinterProcessor,
    PrinterScheduler,
  ],
  exports: [BullModule],
})
export class WorkersModule {}
