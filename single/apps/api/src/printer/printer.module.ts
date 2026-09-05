import { Global, Module } from '@nestjs/common';
import { PrinterController } from './printer.controller.js';
import { HttpPrinterGatewayAdapter, PRINTER_ADAPTER, PrinterService } from './printer.service.js';

@Global()
@Module({
  controllers: [PrinterController],
  providers: [
    PrinterService,
    { provide: PRINTER_ADAPTER, useFactory: () => new HttpPrinterGatewayAdapter() },
  ],
  exports: [PrinterService],
})
export class PrinterModule {}
