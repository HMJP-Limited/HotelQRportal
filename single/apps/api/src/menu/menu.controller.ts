import { BadRequestException, Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { AllergenTagSchema, DietaryTagSchema, LanguageTagSchema } from '@hotelqr/contracts';
import type { LanguageTag } from '@hotelqr/contracts';
import { MenuService } from './menu.service.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { GuestSession } from '../common/decorators/request.decorators.js';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';

@Controller('api/v1/menu')
@UseGuards(GuestSessionGuard)
export class MenuController {
  constructor(private readonly menuService: MenuService) {}

  @Get()
  async getMenu(
    @GuestSession() session: GuestSessionData,
    @Query('lang') lang?: string,
    @Query('filter') filter?: string,
    @Query('dietary') dietary?: string,
  ) {
    return this.menuService.getOutletMenu(
      session,
      this.language(lang, session.deviceLanguage),
      this.list(filter, AllergenTagSchema, 'allergen'),
      this.list(dietary, DietaryTagSchema, 'dietary'),
    );
  }

  @Get('item/:id')
  async getMenuItem(
    @GuestSession() session: GuestSessionData,
    @Param('id') id: string,
    @Query('lang') lang?: string,
  ) {
    return this.menuService.getMenuItemDetail(
      session,
      id,
      this.language(lang, session.deviceLanguage),
    );
  }

  private language(value: string | undefined, fallback: string): LanguageTag {
    const parsed = LanguageTagSchema.safeParse(value ?? fallback);
    if (!parsed.success) {
      throw new BadRequestException({
        error: { code: 'INVALID_LANGUAGE', message: 'Unsupported language tag' },
      });
    }
    return parsed.data;
  }

  private list(
    value: string | undefined,
    schema: typeof AllergenTagSchema | typeof DietaryTagSchema,
    label: string,
  ) {
    if (!value) return [];
    const parsed = value
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => schema.safeParse(entry));
    if (parsed.some((entry) => !entry.success)) {
      throw new BadRequestException({
        error: {
          code: `INVALID_${label.toUpperCase()}_FILTER`,
          message: `Invalid ${label} filter`,
        },
      });
    }
    return parsed.flatMap((entry) => (entry.success ? [entry.data] : []));
  }
}
