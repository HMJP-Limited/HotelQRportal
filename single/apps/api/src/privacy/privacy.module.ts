import { Global, Module } from '@nestjs/common';
import { PhoneEncryptionService } from './phone-encryption.service.js';
import { PhoneRetentionService } from './phone-retention.service.js';

@Global()
@Module({
  providers: [PhoneEncryptionService, PhoneRetentionService],
  exports: [PhoneEncryptionService, PhoneRetentionService],
})
export class PrivacyModule {}
