import { Module } from '@nestjs/common';
import { FirsService } from './firs.service.js';

@Module({
  providers: [FirsService],
  exports: [FirsService],
})
export class FirsModule {}
