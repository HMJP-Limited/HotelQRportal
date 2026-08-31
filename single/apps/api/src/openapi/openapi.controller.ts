import { Controller, Get, Header } from '@nestjs/common';
import { openApiDocument } from '@hotelqr/contracts';
import { Public } from '../auth/public.decorator.js';

@Controller()
export class OpenApiController {
  @Public()
  @Get('openapi.json')
  @Header('Cache-Control', 'public, max-age=300')
  document() {
    return openApiDocument;
  }
}
