import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { StaffSuperAdminSetup } from '@hotelqr/contracts';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { hashPassword } from './password.js';
import { STAFF_SUPER_ADMIN_SETUP_LOCK_ID } from './staff-setup.js';

@Injectable()
export class StaffSetupService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {}

  async status() {
    const exists = await this.prisma.roleAssignment.findFirst({
      where: { role: 'group_admin' },
      select: { id: true },
    });
    return {
      setupAvailable: !exists,
      setupConfigured: !exists && Boolean(this.setupToken()),
      hotelName: this.config.get<string>('hotel.brandName')?.trim() || 'HotelQR',
      superAdminOrigin:
        this.config.get<string>('superAdmin.publicOrigin')?.trim() ||
        'http://hotelqrportal-superadmin:3003',
    };
  }

  async create(input: StaffSuperAdminSetup, context: { ip?: string; userAgent?: string } = {}) {
    if (!this.validSetupToken(input.setupToken)) return this.setupDenied();
    const accountName = input.email.split('@')[0]!.toLowerCase();
    if (accountName.length >= 3 && input.password.toLowerCase().includes(accountName)) {
      throw new BadRequestException('Password must not contain the email account name');
    }
    const passwordHash = await hashPassword(input.password);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${STAFF_SUPER_ADMIN_SETUP_LOCK_ID})`;
        const existing = await tx.roleAssignment.findFirst({
          where: { role: 'group_admin' },
          select: { id: true },
        });
        if (existing) return this.setupDenied();

        let property = await tx.property.findFirst({ orderBy: { createdAt: 'asc' } });
        if (!property) {
          property = await tx.property.create({
            data: {
              name: this.config.get<string>('hotel.brandName')?.trim() || 'Hotel',
              groupId: randomUUID(),
              baseCurrency: this.config.get<string>('hotel.defaultCurrency') || 'NGN',
              locale: 'en-NG',
              timeZone: 'Africa/Lagos',
            },
          });
        } else if (!property.groupId) {
          property = await tx.property.update({
            where: { id: property.id },
            data: { groupId: randomUUID() },
          });
        }

        const user = await tx.user.create({
          data: {
            propertyId: property.id,
            email: input.email,
            name: input.name,
            passwordHash,
            status: 'active',
            activatedAt: new Date(),
          },
        });
        await tx.roleAssignment.create({
          data: {
            userId: user.id,
            propertyId: property.id,
            role: 'group_admin',
            scope: 'hotel',
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorType: 'staff',
            propertyId: property.id,
            action: 'staff.super_admin.initialized',
            targetType: 'user',
            targetId: user.id,
            after: {
              email: user.email,
              name: user.name,
              role: 'group_admin',
              mfaRequired: true,
              method: 'one_time_browser_setup',
            },
            ip: context.ip,
            userAgent: context.userAgent?.slice(0, 500),
          },
        });
        return {
          created: true as const,
          user: { id: user.id, email: user.email, name: user.name },
          role: 'group_admin' as const,
          mfaEnrollmentRequired: true as const,
        };
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        throw new ConflictException('An account already uses this email address');
      }
      throw error;
    }
  }

  private setupToken() {
    const value = this.config.get<string>('staff.setupToken')?.trim();
    return value && value.length >= 32 && !value.startsWith('replace-') ? value : null;
  }

  private validSetupToken(candidate: string) {
    const configured = this.setupToken();
    const expected = createHash('sha256')
      .update(configured ?? 'staff-setup-disabled')
      .digest();
    const supplied = createHash('sha256').update(candidate).digest();
    return Boolean(configured) && timingSafeEqual(expected, supplied);
  }

  private setupDenied(): never {
    throw new ForbiddenException({
      error: {
        code: 'STAFF_SETUP_DISABLED',
        message: 'Setup code is invalid or the first staff super admin already exists',
      },
    });
  }
}
