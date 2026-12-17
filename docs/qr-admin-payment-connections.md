# QR Admin payment connections

## Rollout

1. Back up the database and preserve access to its existing encryption key separately. Verify that every API instance uses the same base64-encoded 32-byte `PII_ENCRYPTION_KEY`. Replacing the key without re-encrypting existing records makes them unreadable.
2. Build the shared contracts and generate Prisma Client. Apply `20261217080000_integration_secrets` with the normal migration runner before starting the new API. Release QR Admin after the API. The new table starts empty. Existing credentials and references are not imported.
3. Keep the existing server configuration for the default payment gateway. Production startup still checks for its credentials. For an external PMS, provision a single matching entry in `HOTELQR_FOLIO_BRIDGES` with the property ID, vendor, approved HTTPS URL and effective start date. A token entered in QR Admin takes precedence over the server token.
4. For NInvoiceX set the approved HTTPS endpoint pairs `FIRS_SANDBOX_BASE_URL` and `FIRS_SANDBOX_TOKEN_URL`, or `FIRS_LIVE_BASE_URL` and `FIRS_LIVE_TOKEN_URL`. Existing `FIRS_BASE_URL` and `FIRS_TOKEN_URL` apply only to the matching server mode. Keep test and live credentials separate.
5. Sign in as a hotel owner with MFA and select the intended hotel. Confirm that existing checkout methods, room posting and invoice mode are unchanged. Test a new connection in a non-production environment before switching real transactions.

## Operator guide

Under **Payment Settings**, select the link for the task.

| Page | Task | Check before going live |
| --- | --- | --- |
| Payment Providers | Choose checkout methods, bank instructions and terminal collection. Save checkout methods separately from the online provider. | Confirm the hotel account details and run a test checkout. Clearing all methods pauses new orders. |
| Payment Providers → Online payment connection | Choose Paystack, Flutterwave or Stripe. Set up credentials and then save the provider. | Register the API origin plus `/api/v1/payments/webhook`. Confirm a signed test event and reconcile its amount in Finance. |
| Room Charges & PMS | Use the local ledger, disable posting or choose the external PMS and set its bridge token. | Verify a test stay, post a charge and verify a reversal in the same folio. |
| FIRS eInvoicing | Choose the mode, provider, TIN and timing. For NInvoiceX enter the business identity, supplier address and OAuth credentials. | Confirm a sandbox invoice acknowledgement. A local simulation does not establish a provider connection. |

Saving credentials takes effect immediately for that hotel and connection. Discarding a provider selection leaves the credentials in place. Secret inputs stay blank when reopened. Leave them blank to keep existing values during an edit. Coordinate key rotation with the provider and check outstanding authorizations, refunds and webhook retries first. Disabling a connection retains its credential profile. To revoke access, revoke the token with the issuer.

If a change fails, check the selected property, MFA, approved endpoints and credential status. Reload after a conflict. For a rollback restore the previous selection and, if rotated, valid credentials for that account. Reconcile pending payments, folio postings and invoices before rolling back software that cannot read managed credentials. Keep the additive table and encryption key intact.
