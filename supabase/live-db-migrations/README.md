# Live-DB migrations

**These do not belong to this repo's migration runner.**

`supabase/migrations/` is the schema for the *v1 rebuild* (`clients`, `employees`,
`inventory_packages`, ...). The files in *this* folder target the **live SCRM OS
Supabase project** (`branch`, `inventory_deliverable`, `vehicle_deliverable`,
`handbook_category`, ...), which is a separate database with a different schema.

Do not let a migration runner pick these up. They are applied by hand via
`apply_migration` against the live project, using the filename as the migration
name.

## Status

| File | Applied |
|---|---|
| `standardise_inventory_deliverable_names.sql` | No — pending |
| `backfill_inventory_deliverable_cars_per_hour.sql` | No — pending |
| `restructure_handbook_sections.sql` | No — pending |

None have been applied. The SCRM_OS MCP connection is currently in **read-only
mode**, so `apply_migration` is rejected; these were authored and verified against
live reads but must be applied from a session with write access.

`restructure_handbook_sections.sql` is the live-database counterpart to
`supabase/migrations/002_handbook.sql`. The rebuild app gets a clean handbook
built from scratch; the live database has 10 real articles that need migrating
into the same two-section shape instead.
