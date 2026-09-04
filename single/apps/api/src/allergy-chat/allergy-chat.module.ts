import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import {
  GuestAllergyChatController,
  StaffAllergyChatController,
} from './allergy-chat.controller.js';
import { AllergyChatService } from './allergy-chat.service.js';

@Module({
  imports: [AuthModule],
  controllers: [GuestAllergyChatController, StaffAllergyChatController],
  providers: [AllergyChatService],
})
export class AllergyChatModule {}
