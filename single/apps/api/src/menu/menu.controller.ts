import { Controller, Get, Param, Query } from '@nestjs/common';
import { MenuService } from './menu.service.js';
import { Public } from '../auth/public.decorator.js';

@Controller('api/v1/menu')
export class MenuController {
  constructor(private readonly menuService: MenuService) {}

  /** GET /api/v1/menu — outlet menu with daypart, allergen, dietary filters. */
  @Public()
  @Get()
  async getMenu(
    @Query('outletId') outletId: string,
    @Query('lang') lang?: string,
    @Query('filter') filterAllergen?: string,
    @Query('dietary') dietary?: string,
  ) {
    const allergens = filterAllergen ? filterAllergen.split(',') : undefined;
    const dietaryTags = dietary ? dietary.split(',') : undefined;
    return this.menuService.getOutletMenu(outletId, lang ?? 'en', allergens, dietaryTags);
  }

  /** GET /api/v1/menu/item/:id — dish detail with modifiers + allergens. */
  @Public()
  @Get('item/:id')
  async getMenuItem(@Param('id') id: string, @Query('lang') lang?: string) {
    return this.menuService.getMenuItemDetail(id, lang ?? 'en');
  }
}
