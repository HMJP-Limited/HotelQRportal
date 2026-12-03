import { ServiceModule } from '../service/service.module.js';
import { OrderModule } from '../order/order.module.js';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { McpAccessService } from './access.js';
import { McpRuntime } from './runtime.js';
import { McpAdminController, McpPublicController, McpStaffController } from './controllers.js';
@Module({
  imports: [AuthModule, OrderModule, ServiceModule],
  providers: [McpAccessService, McpRuntime],
  controllers: [McpAdminController, McpPublicController, McpStaffController],
})
export class StaffMcpModule {}
