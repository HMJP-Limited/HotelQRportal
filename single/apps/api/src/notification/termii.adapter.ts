import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { correlationHeaders } from '../telemetry/correlation.js';

@Injectable()
export class TermiiAdapter {
  private readonly logger = new Logger(TermiiAdapter.name);
  private readonly apiKey: string;
  private readonly senderId: string;
  private readonly baseUrl: string;
  private readonly channel: string;

  constructor(private readonly config: ConfigService) {
    const provider = this.config.get<string>('sms.provider') ?? 'termii';
    if (!['termii', 'none'].includes(provider))
      throw new Error('SMS_PROVIDER must be termii or none');
    this.apiKey = this.config.get<string>('sms.apiKey') ?? '';
    this.senderId = this.config.get<string>('sms.senderId') ?? '';
    this.baseUrl = (this.config.get<string>('sms.baseUrl') ?? '').replace(/\/$/, '');
    this.channel = this.config.get<string>('sms.channel') ?? 'dnd';
    if (
      provider === 'termii' &&
      this.config.get<string>('nodeEnv') === 'production' &&
      !this.apiKey
    ) {
      throw new Error('SMS_API_KEY is required for Termii in production');
    }
    if (this.apiKey && (!this.baseUrl.startsWith('https://') || !this.senderId)) {
      throw new Error('SMS_BASE_URL must be HTTPS and SMS_SENDER_ID is required with SMS_API_KEY');
    }
    if (!['dnd', 'generic'].includes(this.channel)) {
      throw new Error('SMS_CHANNEL must be dnd or generic');
    }
  }

  async sendSms(phone: string, message: string): Promise<boolean> {
    if (!this.apiKey) return false;

    try {
      const response = await fetch(`${this.baseUrl}/api/sms/send`, {
        method: 'POST',
        headers: correlationHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          to: phone,
          from: this.senderId,
          sms: message,
          type: 'plain',
          channel: this.channel,
          api_key: this.apiKey,
        }),
      });

      if (!response.ok) {
        throw new Error(`Termii API error: ${response.statusText}`);
      }
      return true;
    } catch (error) {
      this.logger.error(`Termii SMS delivery failed: ${(error as Error).message}`);
      return false;
    }
  }
}
