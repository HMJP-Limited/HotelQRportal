import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class TermiiAdapter {
  private readonly logger = new Logger(TermiiAdapter.name);
  private readonly apiKey: string;
  private readonly senderId: string;
  private readonly baseUrl = 'https://api.ng.termii.com';

  constructor(private readonly config: ConfigService) {
    this.apiKey = this.config.get<string>('termii.apiKey') || '';
    this.senderId = this.config.get<string>('termii.senderId') || 'HotelQR';
  }

  async sendSms(phone: string, message: string): Promise<boolean> {
    if (!this.apiKey) {
      this.logger.warn(`Termii API key missing, simulating SMS to ${phone}: ${message}`);
      return true;
    }

    try {
      const response = await fetch(`${this.baseUrl}/api/sms/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: phone,
          from: this.senderId,
          sms: message,
          type: 'plain',
          channel: 'generic',
          api_key: this.apiKey,
        }),
      });

      if (!response.ok) {
        throw new Error(`Termii API error: ${response.statusText}`);
      }
      return true;
    } catch (e) {
      this.logger.error(`Failed to send SMS to ${phone}`, e);
      return false;
    }
  }
}
