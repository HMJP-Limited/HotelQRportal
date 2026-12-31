import { BusinessInterceptor } from './auth/business-policy.js';
import { HotelViewModule } from './hotel-view/view.module.js';
import { StaffMcpModule } from './mcp/mcp.module.js';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { privateLogPaths, privateRequestSerializer } from './common/private-logging.js';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { HealthModule } from './health/health.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuthModule } from './auth/auth.module.js';
import { SessionModule } from './session/session.module.js';
import { MenuModule } from './menu/menu.module.js';
import { CartModule } from './cart/cart.module.js';
import { AdminModule } from './admin/admin.module.js';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import configuration from './config/configuration.js';

import { StaffSupportModule } from './support/support.module.js';
import { OrderModule } from './order/order.module.js';
import { PaymentModule } from './payment/payment.module.js';
import { FirsModule } from './firs/firs.module.js';
import { PmsModule } from './pms/pms.module.js';
import { AuditModule } from './audit/audit.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { StaffModule } from './staff/staff.module.js';

import { ManagerModule } from './manager/manager.module.js';
import { WorkersModule } from './workers/workers.module.js';
import { ConsentModule } from './consent/consent.module.js';
import { NotificationModule } from './notification/notification.module.js';
import { ServiceModule } from './service/service.module.js';
import { OpenApiModule } from './openapi/openapi.module.js';
import { TelemetryModule } from './telemetry/telemetry.module.js';
import { PrivacyModule } from './privacy/privacy.module.js';
import { WebhookModule } from './webhook/webhook.module.js';
import { LoyaltyModule } from './loyalty/loyalty.module.js';
import { AllergyChatModule } from './allergy-chat/allergy-chat.module.js';
import { WarehouseModule } from './warehouse/warehouse.module.js';
import { IntegrationConfigModule } from './integrations/integration-config.module.js';
import { PrinterModule } from './printer/printer.module.js';
import { RestaurantModule } from './restaurant/restaurant.module.js';
import { FinanceModule } from './finance/finance.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { SuperAdminModule } from './superadmin/superadmin.module.js';

import { ThrottlerModule } from '@nestjs/throttler';
import { ScopedThrottlerStorage } from './security/scoped-throttler-storage.js';
import { AbuseThrottlerGuard } from './security/abuse-throttler.guard.js';
import { CORRELATION_HEADER, resolveCorrelationId } from './telemetry/correlation.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    LoggerModule.forRoot({
      pinoHttp: {
        genReqId(request, response) {
          const id = resolveCorrelationId(request.headers[CORRELATION_HEADER], request.id);
          response.setHeader(CORRELATION_HEADER, id);
          return id;
        },
        customProps(request) {
          return { correlationId: request.id };
        },
        serializers: { req: privateRequestSerializer },
        redact: {
          paths: privateLogPaths,
          censor: '[Redacted]',
        },
        ...(process.env.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' } } : {}),
      },
    }),
    ThrottlerModule.forRoot({
      storage: new ScopedThrottlerStorage(),
      throttlers: [{ ttl: 60000, limit: 1200 }],
    }),
    HealthModule,
    OpenApiModule,
    TelemetryModule,
    PrivacyModule,
    WebhookModule,
    LoyaltyModule,
    AllergyChatModule,
    WarehouseModule,
    IntegrationConfigModule,
    PrinterModule,
    SuperAdminModule,
    HotelViewModule,
    RestaurantModule,
    FinanceModule,
    PrismaModule,
    // Sprint M-1
    AuthModule,
    StaffMcpModule,
    SessionModule,
    MenuModule,
    CartModule,
    AdminModule,
    // Sprint M-2
    OrderModule,
    StaffSupportModule,
    PaymentModule,
    FirsModule,
    PmsModule,
    AuditModule,
    // Sprint M-3
    RealtimeModule,
    StaffModule,
    ConsentModule,
    NotificationModule,
    ServiceModule,
    // Sprint M-4
    ManagerModule,
    WorkersModule,
    ReportsModule,
  ],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: BusinessInterceptor },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_GUARD, useClass: AbuseThrottlerGuard },
  ],
})
export class AppModule {}
