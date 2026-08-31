import { Module } from '@nestjs/common';
import { PmsService } from './pms.service.js';

@Module({
  providers: [PmsService],
  exports: [PmsService],
})
export class PmsModule {}
