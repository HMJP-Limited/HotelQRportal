import { HotelInformationPage } from './hotel-information.js';
import { GeneralSettingsPage } from './general-settings.js';
import type { OwnerSection } from './navigation-data.js';
import { KitchenPrintingSettings } from './kitchen-printing.js';
import { CurrencySettings } from './currency-settings.js';
import { AllergenSettings } from './allergen-settings.js';
import { RetentionSettings } from './retention-settings.js';
import { ConnectionSettings } from './payment-settings.js';
import { FirsSettings } from './firs-settings.js';
import type { ManagementPage } from './workspace.js';

export function SettingsPage({
  page,
  navigate,
}: {
  page: ManagementPage;
  navigate?: (section: OwnerSection) => void;
}) {
  if (page === 'information') return <HotelInformationPage navigate={navigate} />;
  if (page === 'general') return <GeneralSettingsPage navigate={navigate} />;
  if (page === 'currencies') return <CurrencySettings />;
  if (page === 'allergens') return <AllergenSettings />;
  if (page === 'retention') return <RetentionSettings />;
  if (page === 'printers') return <KitchenPrintingSettings />;
  if (page === 'firs') return <FirsSettings navigate={navigate} />;
  return (
    <ConnectionSettings kind={page === 'providers' ? 'providers' : 'pms'} navigate={navigate} />
  );
}
