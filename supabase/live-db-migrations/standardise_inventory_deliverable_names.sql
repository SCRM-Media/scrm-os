-- standardise_inventory_deliverable_names
--
-- Aligns inventory_deliverable names with the Schedule B contract wording so a
-- filmer ticks on site what the dealer actually signed.
--
-- Renames IN PLACE. No deletes, no archive-and-recreate, no price changes.
-- Matched on branch name + current deliverable name, so no ids are hardcoded
-- and a second run is a no-op.
--
-- Not covered here (deliberately, both were gated on Giuliano):
--   * the Audi Mornington `Photo & Video` split
--   * the cars_per_hour backfill -- see backfill_inventory_deliverable_cars_per_hour.sql
--
-- ---------------------------------------------------------------------------
-- Billing impact
-- ---------------------------------------------------------------------------
-- vehicle_deliverable snapshots `name` and `unit_amount` at capture time --
-- `deliverable_id` is nullable with ON DELETE SET NULL, and billing_lines()
-- builds its inventory line from vd.name / vd.unit_amount, never from
-- inventory_deliverable. A rename therefore cannot alter an already-billed
-- month, and no amount anywhere changes.
--
-- The one real hazard is the CURRENT month. At time of writing (2026-07-25)
-- 109 vehicle_deliverable rows were already captured for 2026-07 under the old
-- wording. Renaming alone would leave July with two lines for one deliverable,
-- e.g. `Inventory - Photos` x123 @15 alongside `Inventory - Inventory
-- Photography` @15. So the current month's snapshots are realigned too.
--
-- June and earlier are left untouched on purpose: those months are billed and
-- their wording is history.
--
-- The '2026-07' literal below is intentional rather than a current_date
-- expression -- a migration should mean the same thing whenever it is replayed.
-- If this is applied in a later month, change it to that month.

with rename_map (branch_name, old_name, new_name) as (
  values
    ('Lorbek Melbourne',   'Photos',           'Inventory Photography'),
    ('Lorbek Sydney',      'Photos',           'Inventory Photography'),
    ('Plaza Auto Sales',   'Photos',           'Inventory Photography'),
    ('Zagame Essendon',    'Photos',           'Inventory Photography'),
    ('Zagame Tullamarine', 'Photos',           'Inventory Photography'),
    ('Audi Mornington',    'Photo only',       'Inventory Photography'),
    ('Zagame Essendon',    'Video Walkaround', 'Inventory Landscape Video'),
    ('Zagame Tullamarine', 'Website Video',    'Inventory Landscape Video')
),

-- Resolved once from the pre-update snapshot, so both statements below agree on
-- which rows they are talking about.
--
-- Lorbek's Basic Website Video / Premium Website Video / Instagram Video are
-- absent from the map by design -- Lorbek runs a bespoke edit workflow that the
-- six standard names don't model. Leave them alone.
--
-- Exact-matching 'Website Video' is also what keeps Lorbek's 'Basic Website
-- Video' and 'Premium Website Video' out of the Zagame Tullamarine rule.
targets as (
  select d.id as deliverable_id, m.new_name
  from inventory_deliverable d
  join branch b on b.id = d.branch_id
  join rename_map m
    on m.branch_name = b.name
   and m.old_name = d.name
),

-- Current, unbilled month only. A data-modifying CTE runs exactly once whether
-- or not the outer query reads it.
realign_current_month as (
  update vehicle_deliverable vd
     set name = t.new_name
    from targets t, vehicle_entry v
   where vd.deliverable_id = t.deliverable_id
     and v.id = vd.vehicle_entry_id
     and coalesce(v.billed_month, to_char(v.entry_date, 'YYYY-MM')) = '2026-07'
     and vd.name is distinct from t.new_name
  returning vd.id
)

-- updated_at is left to trg_inventory_deliverable_updated.
update inventory_deliverable d
   set name = t.new_name
  from targets t
 where d.id = t.deliverable_id;


-- ---------------------------------------------------------------------------
-- Verification (run separately, before and after)
-- ---------------------------------------------------------------------------
--
-- 1. Every non-archived deliverable:
--
-- select b.name as branch, d.name, d.price_per_car, d.cars_per_hour
-- from inventory_deliverable d join branch b on b.id = d.branch_id
-- where not d.is_archived
-- order by b.name, d.sort_order;
--
-- 2. Row counts and revenue must be unchanged. Baseline taken 2026-07-25:
--    vd_total 270, id_total 17, vd_june 161, vd_july 109,
--    June inventory revenue 5290.00, July inventory revenue 5315.00.
--
-- select (select count(*) from vehicle_deliverable)   as vd_total,
--        (select count(*) from inventory_deliverable) as id_total,
--        (select round(sum(amount), 2) from billing_lines('2026-06-01','2026-06-30')
--          where line_type = 'inventory_cars')        as june_inv_revenue,
--        (select round(sum(amount), 2) from billing_lines('2026-07-01','2026-07-31')
--          where line_type = 'inventory_cars')        as july_inv_revenue;
--
-- 3. July must show ONE line per deliverable, and June must still read in the
--    old wording:
--
-- select description, qty, unit_amount, amount
-- from billing_lines('2026-07-01','2026-07-31')
-- where line_type = 'inventory_cars' order by description;
