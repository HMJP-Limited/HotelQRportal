import { Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { NotificationLedgerService } from '../notification/notification-ledger.service.js';
import { ReportEmailError, ReportMail } from '../reports/report-mail.js';

type InvitationDelivery =
  'email_accepted' | 'email_unavailable' | 'email_failed' | 'email_unconfirmed';

@Injectable()
export class StaffInvitationMail {
  private readonly logger = new Logger(StaffInvitationMail.name);

  constructor(
    private readonly db: PrismaClient,
    private readonly mail: ReportMail,
    private readonly ledger: NotificationLedgerService,
  ) {}

  async send(
    propertyId: string,
    to: string,
    name: string,
    url: string,
    expiresAt: Date,
  ): Promise<InvitationDelivery> {
    let deliveryId: string | undefined;
    let providerId: string | undefined;
    let attempted = false;
    let result: InvitationDelivery = 'email_failed';
    let status = 'failed';
    let reason: string | undefined;
    try {
      const channel = await this.db.reportEmailChannel.findUnique({
        where: { propertyId },
        include: { property: { select: { name: true } } },
      });
      const row = await this.ledger.observeStart(
        propertyId,
        'staff.invitation',
        'email',
        channel?.provider ?? 'unconfigured',
        to,
      );
      deliveryId = row.id;
      if (!channel?.enabled || !channel.testedAt || channel.testedRevision !== channel.revision) {
        result = 'email_unavailable';
        status = 'skipped';
        reason = 'Enable and verify the property email channel before sending invitations.';
      } else {
        const hotel = channel.property.name.replace(/[\r\n]+/g, ' ');
        const text = [
          'Hello ' + name + ',',
          'You have been invited to join the staff portal for ' +
            hotel +
            '. Use this one-time link to set your password:',
          url,
          'This invitation expires on ' + expiresAt.toUTCString() + '.',
          'If you were not expecting this invitation, contact the hotel directly.',
        ].join('\n\n');
        attempted = true;
        providerId = await this.mail.send(
          channel,
          to,
          'Your staff invitation to ' + hotel,
          text,
          '<hotelqr-notification-' + row.id + '@' + channel.fromEmail.split('@')[1] + '>',
        );
        result = 'email_accepted';
        status = 'accepted';
      }
    } catch (error) {
      // Only record fixed diagnostics. Provider errors can contain message or recipient data.
      const refused =
        error instanceof ReportEmailError
          ? error.deliveryState !== 'unknown'
          : typeof (error as { responseCode?: number } | null)?.responseCode === 'number';
      if (attempted && !refused) {
        result = 'email_unconfirmed';
        status = 'unknown';
        reason = 'The provider did not confirm acceptance of the invitation email.';
      } else {
        reason = 'The invitation email could not be sent.';
      }
      if (!deliveryId) this.logger.warn('Could not start staff invitation email delivery history.');
    }
    if (deliveryId) {
      try {
        await this.ledger.observeFinish(deliveryId, propertyId, status, providerId, reason);
      } catch {
        this.logger.warn('Could not update staff invitation email delivery history.');
      }
    }
    return result;
  }
}
