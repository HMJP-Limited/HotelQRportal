import { ThrottlerStorageService } from '@nestjs/throttler';

export class ScopedThrottlerStorage extends ThrottlerStorageService {
  override increment(key: string, ttl: number, limit: number, blockDuration: number, name: string) {
    // Nest 6.5 clears every timer sharing the storage name when one block ends.
    // Scope timer cleanup to the same route and tracker as its hit counter.
    return super.increment(key, ttl, limit, blockDuration, name + ':' + key);
  }
}
