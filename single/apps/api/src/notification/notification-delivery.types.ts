export interface NotificationTransportResult {
  status: 'accepted' | 'failed' | 'unknown' | 'skipped' | 'queued';
  provider: string;
  providerMessageId?: string;
  error?: string;
}
