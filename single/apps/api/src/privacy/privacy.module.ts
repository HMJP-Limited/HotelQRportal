import { Global, Module } from '@nestjs/common';
import { PhoneEncryptionService } from './phone-encryption.service.js';
import { PhoneRetentionService } from './phone-retention.service.js';
import { RetentionPolicyService } from './retention-policy.service.js';
import { FinancialArchiveService } from './financial-archive.service.js';

@Global()
@Module({
  providers: [
    PhoneEncryptionService,
    PhoneRetentionService,
    RetentionPolicyService,
    FinancialArchiveService,
  ],
  exports: [
    PhoneEncryptionService,
    PhoneRetentionService,
    RetentionPolicyService,
    FinancialArchiveService,
  ],
})
export class PrivacyModule {}
