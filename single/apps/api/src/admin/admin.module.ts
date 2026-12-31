import { BusinessApprovalsController } from '../auth/business-approvals.controller.js';
import { PaymentModule } from '../payment/payment.module.js';
import { ReceptionWorkspaceController } from './reception-workspace.js';
import { BookingPricingController } from './booking-pricing.js';
import { BookingInventoryController } from './booking-inventory.js';
import { StaffPromotionsController } from '../promotion/staff.controller.js';
import { PromotionAdminController } from '../promotion/admin.controller.js';
import { SupplierReplyController } from '../catalog/supplier25.js';
import { BarcodeController } from '../catalog/barcodes.js';
import { MobilePrintController } from '../printer/mobile-print.js';
import { PrintManagementController } from './print-management.js';
import { HotelInformationController } from './hotel-information.js';
import { GuestInformationController } from '../guest-cards/controller.js';
import { StaffDirectoryOptionsController } from './staff-directory-options.controller.js';
import { StocktakingController } from '../catalog/stocktaking.js';
import { StoreController } from '../catalog/store.controller.js';
import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller.js';
import {
  AdminPropertyService,
  AdminOutletService,
  AdminMenuItemService,
  AdminOutletMenuService,
  AdminUserService,
  AdminQrService,
  AdminPrivacyService,
  AdminLocationService,
} from './admin.services.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { QrDesignService } from './qr-design.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { CatalogController, ProductImageController } from '../catalog/catalog.controller.js';
import { BrandController, BrandAssetController } from './brand.controller.js';
import { BrandService } from './brand.service.js';
import { ReceiptPrintingController } from './receipt-printing.controller.js';
import { ReceiptPrintingService } from './receipt-printing.service.js';
import { ProductWorkspaceController } from '../catalog/product-workspace.controller.js';
import { ProductWorkspaceService } from '../catalog/product-workspace.service.js';

@Module({
  imports: [AuthModule, AuditModule, PaymentModule],
  controllers: [
    BookingInventoryController,
    ReceptionWorkspaceController,
    BookingPricingController,
    PromotionAdminController,
    StaffPromotionsController,
    BarcodeController,
    SupplierReplyController,
    GuestInformationController,
    StaffDirectoryOptionsController,
    AdminController,
    CatalogController,
    StocktakingController,
    BusinessApprovalsController,
    StoreController,
    ProductImageController,
    BrandController,
    HotelInformationController,
    BrandAssetController,
    MobilePrintController,
    PrintManagementController,
    ReceiptPrintingController,
    ProductWorkspaceController,
  ],
  providers: [
    QrDesignService,
    BrandService,
    ReceiptPrintingService,
    ProductWorkspaceService,
    CatalogService,
    AdminPropertyService,
    AdminOutletService,
    AdminMenuItemService,
    AdminOutletMenuService,
    AdminUserService,
    AdminQrService,
    AdminPrivacyService,
    AdminLocationService,
  ],
  exports: [
    AdminPropertyService,
    AdminOutletService,
    AdminMenuItemService,
    AdminOutletMenuService,
    AdminUserService,
    AdminQrService,
    AdminPrivacyService,
    AdminLocationService,
  ],
})
export class AdminModule {}
