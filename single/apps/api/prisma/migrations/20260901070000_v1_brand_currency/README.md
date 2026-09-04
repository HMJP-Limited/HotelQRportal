# Brand and display-currency migration safety

This additive migration stores optional property presentation configuration and a guest's optional
display-currency preference. Transactional order, payment, tax, and folio amounts remain in the
property base currency. Existing images ignore both nullable fields, so image rollback is safe and
requires no destructive down migration.
