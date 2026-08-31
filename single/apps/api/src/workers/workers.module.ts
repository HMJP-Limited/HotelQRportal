import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { FirsModule } from '../firs/firs.module.js';
import { PmsModule } from '../pms/pms.module.js';

// Queue processors
import { PmsProcessor } from './pms.processor.js';
import { FirsProcessor } from './firs.processor.js';

@Module({
  imports: [
    FirsModule,
    PmsModule,
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => {
        const valkeyUrl = new URL(config.get<string>('valkey.url') ?? 'redis://localhost:6379');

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
  ],
  providers: [PmsProcessor, FirsProcessor],
  exports: [BullModule],
})
export class WorkersModule {}
