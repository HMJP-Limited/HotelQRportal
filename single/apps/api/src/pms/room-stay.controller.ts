import {
  Query,
  ParseUUIDPipe,
  Body,
  Controller,
  Delete,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { SyncRoomStaySchema, type SyncRoomStay } from '@hotelqr/contracts';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RoomChargeService } from './room-charge.service.js';

@Controller('api/v1/admin/room-stays')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RoomStayController {
  constructor(private readonly roomCharges: RoomChargeService) {}

  @Post()
  @Roles('front_desk', 'manager', 'property_admin', 'group_admin')
  syncStay(
    @Body(new ZodValidationPipe(SyncRoomStaySchema)) body: SyncRoomStay,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.roomCharges.syncStay(body, user);
  }

  @Delete(':roomId')
  @Roles('front_desk', 'manager', 'property_admin', 'group_admin')
  checkout(
    @Param('roomId') roomId: string,
    @Query('stayId', ParseUUIDPipe) stayId: string,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.roomCharges.checkout(roomId, user, stayId);
  }
}
