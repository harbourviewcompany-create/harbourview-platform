# Isolated billing security rehearsal

Run against a new, disposable PostgreSQL 17 database only. The fixture creates
roles and synthetic tables; never run it against a deployed Supabase project.

```sh
cat tests/sql/billing-security-fixture.sql \
  supabase/migrations/20261214204004_protect_profile_entitlements.sql \
  supabase/migrations/20261214204012_atomic_billing_snapshot.sql \
  tests/sql/billing-security-assertions.sql |
  docker exec -i hv-audit-db psql -U postgres -v ON_ERROR_STOP=1
```

Expected final result: `billing/profile SQL assertions passed`.
A fresh database is required for every fixture run. No customer records or
production credentials are needed. These tests cover new SQL contracts, not the
entire historical migration chain or external Stripe/Auth transactions.
