-- backfill_inventory_deliverable_cars_per_hour
--
-- NOT YET APPLIED. Run only after standardise_inventory_deliverable_names.sql,
-- which is what creates the 'Inventory Photography' rows this matches on.
--
-- Sets cars_per_hour on Inventory Photography rows only. Video rows stay NULL.
--   3 -- luxury / prestige / high-presentation stock
--   7 -- standard passenger stock
--
-- Luxury set confirmed by Giuliano: Lorbek Melbourne, Lorbek Sydney,
-- Audi Mornington, Zagame Essendon. Standard: Zagame Tullamarine,
-- Plaza Auto Sales.
--
-- Billing impact: none. cars_per_hour is not read by billing_lines() at all.
-- Its only consumer is eod_day_economics(), where it is returned as the
-- cars_per_hour column and used as a grouping key. Revenue and unit_rate there
-- are computed from vehicle_deliverable.unit_amount and are unaffected. The
-- practical effect is that EOD efficiency reporting stops returning NULL --
-- that is the point of the change, not a regression.
--
-- Idempotent: re-running writes the same values.

with rate_map (branch_name, cars_per_hour) as (
  values
    ('Lorbek Melbourne',   3),
    ('Lorbek Sydney',      3),
    ('Audi Mornington',    3),
    ('Zagame Essendon',    3),
    ('Zagame Tullamarine', 7),
    ('Plaza Auto Sales',   7)
)
update inventory_deliverable d
   set cars_per_hour = m.cars_per_hour
  from branch b, rate_map m
 where b.id = d.branch_id
   and m.branch_name = b.name
   and d.name = 'Inventory Photography'
   and d.cars_per_hour is distinct from m.cars_per_hour;


-- Verification -- expect 3/3/3/3/7/7 on Photography, NULL on every video row:
--
-- select b.name as branch, d.name, d.price_per_car, d.cars_per_hour
-- from inventory_deliverable d join branch b on b.id = d.branch_id
-- where not d.is_archived
-- order by b.name, d.sort_order;
