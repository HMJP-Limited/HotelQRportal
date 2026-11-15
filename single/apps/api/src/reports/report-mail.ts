import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaClient, type ReportEmailChannel } from '@prisma/client';
import nodemailer from 'nodemailer';
import { lookup } from 'node:dns/promises';
import { createHash, randomInt, randomBytes, timingSafeEqual } from 'node:crypto';
import { isPrivateAddress } from '../webhook/webhook-security.js';
import { ReportCrypto } from './report-storage.js';
export const verificationCode = () => String(randomInt(10_000_000, 100_000_000));
export const tokenHash = (value: string) => createHash('sha256').update(value).digest('hex');
export function equalHash(value: string, hash: string | null) {
  if (!hash) return false;
  const left = Buffer.from(tokenHash(value)),
    right = Buffer.from(hash);
  return left.length === right.length && timingSafeEqual(left, right);
}
@Injectable()
export class ReportMail {
  constructor(
    private readonly db: PrismaClient,
    private readonly crypto: ReportCrypto,
  ) {}
  async transporter(channel: ReportEmailChannel) {
    if (!channel.host || !channel.passwordEnc)
      throw new BadRequestException('Save an SMTP connection before testing email');
    const addresses = await lookup(channel.host, { all: true, verbatim: true });
    if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address)))
      throw new BadRequestException('SMTP must resolve to a public mail server');
    return nodemailer.createTransport({
      host: addresses[0].address,
      port: channel.port,
      secure: channel.secure,
      requireTLS: true,
      tls: { servername: channel.host, minVersion: 'TLSv1.2', rejectUnauthorized: true },
      auth: {
        user: channel.username,
        pass: this.crypto.decrypt(channel.passwordEnc, `smtp:${channel.propertyId}`),
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      disableFileAccess: true,
      disableUrlAccess: true,
      logger: false,
      debug: false,
    });
  }
  async send(
    channel: ReportEmailChannel,
    to: string,
    subject: string,
    text: string,
    messageId?: string,
  ) {
    const transport = await this.transporter(channel);
    try {
      const info = await transport.sendMail({
        from: { name: channel.fromName, address: channel.fromEmail },
        to: { address: to, name: '' },
        subject,
        text,
        messageId,
        ...(messageId ? { headers: { 'X-HotelQR-Delivery': messageId } } : {}),
      });
      if (!info.accepted?.length) throw Error('SMTP did not accept the recipient');
      return String(info.messageId);
    } finally {
      transport.close();
    }
  }
  secret() {
    return randomBytes(32).toString('base64url');
  }
}
