import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';
/**
 * Restricts a staff endpoint to specific roles.
 * Usage: @Roles('manager', 'group_admin')
 */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
