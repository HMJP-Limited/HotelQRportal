# Future SaaS fleet control plane

> Status: design only · Not registered in the active single-hotel runtime.

The current `single/` product has one hotel owner and one Hotel Super Admin command centre. If
HotelQR later operates unrelated customer deployments as a multi-tenant SaaS, the vendor will need
a separate fleet control plane. That future operator identity must never inherit hotel
`group_admin` access or silently impersonate hotel staff.

A future implementation may manage tenant registration, public domains, release state, health,
plans, billing state, incidents, feature flags, and explicitly approved time-bounded support
grants. It requires independent MFA identities, an independent audit trail, property/group-scoped
integration secrets, verified isolation tests, support-access consent, and an explicit production
security review.

No fleet-control schema, migration, identity store, or endpoint ships in the active repository.
Implementation begins only after the future SaaS trust model and provider-secret boundaries are
approved.

The Hotel Super Admin remains the customer owner in every deployment model. A vendor fleet operator
administers deployment infrastructure; a Hotel Super Admin administers hotel data and operations.
Those authorities must stay separate.
