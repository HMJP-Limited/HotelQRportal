import { Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { NotificationLedgerService } from '../notification/notification-ledger.service.js';
import { staffBadgeNotice, staffWelcome, staffWelcomeVersion } from '../reports/email-template.js';
import { ReportEmailError, ReportMail } from '../reports/report-mail.js';

type CredentialDelivery =
  'email_accepted' | 'email_unavailable' | 'email_failed' | 'email_unconfirmed' | 'email_disabled';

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
    event:
      | 'staff.invitation'
      | 'staff.password_reset'
      | 'staff.badge_pin'
      | 'staff.welcome'
      | 'staff.badge_issued' = 'staff.invitation',
    invitationId?: string,
  ): Promise<CredentialDelivery> {
    const reset = event === 'staff.password_reset';
    const pin = event === 'staff.badge_pin';
    const welcome = event === 'staff.welcome';
    const badge = event === 'staff.badge_issued';
    const kind = welcome
      ? 'welcome'
      : badge
        ? 'staff badge'
        : pin
          ? 'badge PIN setup'
          : reset
            ? 'password reset'
            : 'invitation';
    let deliveryId: string | undefined;
    let providerId: string | undefined;
    let attempted = false;
    let result: CredentialDelivery = 'email_failed';
    let status = 'failed';
    let reason: string | undefined;
    try {
      const channel = await this.db.reportEmailChannel.findUnique({
        where: { propertyId },
        include: {
          property: { select: { name: true, emailTemplate: { select: { welcomeVersion: true } } } },
        },
      });
      if (welcome && channel?.property.emailTemplate?.welcomeVersion !== staffWelcomeVersion)
        return 'email_disabled';
      const row = await this.ledger.observeStart(
        propertyId,
        event,
        'email',
        channel?.provider ?? 'unconfigured',
        to,
        invitationId,
      );
      deliveryId = row.id;
      if (!channel?.enabled || !channel.testedAt || channel.testedRevision !== channel.revision) {
        result = 'email_unavailable';
        status = 'skipped';
        reason = 'Enable and verify the property email channel before sending staff emails.';
      } else {
        const hotel = channel.property.name.replace(/[\r\n]+/g, ' ');
        const message = welcome
          ? staffWelcome(hotel, name, url)
          : badge
            ? staffBadgeNotice(hotel, name, url)
            : null;
        const text =
          message?.text ??
          (pin
            ? [
                'Hello ' + name + ',',
                'Your administrator at ' +
                  hotel +
                  ' has requested a new six-digit PIN for your staff ID. Badge sign-in is paused until you set it.',
                'Choose your PIN using this one-time link. Only your latest link works.',
                url,
                'This link expires on ' +
                  expiresAt.toUTCString() +
                  '. Your password and POS profile PIN stay the same.',
                'Never share your PIN or this email. If you did not expect this request, contact your hotel administrator.',
              ].join('\n\n')
            : reset
              ? [
                  'Hello ' + name + ',',
                  'A password reset was requested for your staff account at ' + hotel + '.',
                  'Use this one-time link to choose a new password.',
                  url,
                  'The link expires on ' +
                    expiresAt.toUTCString() +
                    '. Earlier reset links no longer work.',
                  'Do not forward this link. If you did not expect this reset, contact your hotel administrator.',
                ].join('\n\n')
              : [
                  'Hello ' + name + ',',
                  'You have been invited to join the staff portal for ' +
                    hotel +
                    '. Use this one-time link to finish setting up your staff account:',
                  url,
                  'This invitation expires on ' + expiresAt.toUTCString() + '.',
                  'If you were not expecting this invitation, contact the hotel directly.',
                ].join('\n\n'));
        attempted = true;
        providerId = await this.mail.send(
          channel,
          to,
          message?.subject ??
            (pin
              ? 'Set your staff badge PIN for ' + hotel
              : reset
                ? 'Reset your staff password for ' + hotel
                : 'Your staff invitation to ' + hotel),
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
        reason = 'The provider did not confirm acceptance of the ' + kind + ' email.';
      } else {
        reason = 'The ' + kind + ' email could not be sent.';
      }
      if (!deliveryId) this.logger.warn('Could not start staff credential email delivery history.');
    }
    if (deliveryId) {
      try {
        await this.ledger.observeFinish(deliveryId, propertyId, status, providerId, reason);
      } catch {
        this.logger.warn('Could not update staff credential email delivery history.');
      }
    }
    return result;
  }
}
