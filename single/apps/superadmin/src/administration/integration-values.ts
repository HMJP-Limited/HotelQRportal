import type { PropertyIntegrationConfig } from '@hotelqr/contracts';
// API responses include record metadata; only settings belong in a write request.
export function integrationValues(config: PropertyIntegrationConfig): PropertyIntegrationConfig {
  const {
    pmsProvider,
    pmsCredentialsRef,
    pspProvider,
    pspCredentialsRef,
    printerProvider,
    printerEndpoint,
    printerCredentialsRef,
  } = config;
  return {
    pmsProvider,
    pmsCredentialsRef,
    pspProvider,
    pspCredentialsRef,
    printerProvider,
    printerEndpoint,
    printerCredentialsRef,
  };
}
