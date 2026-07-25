-- restructure_handbook_sections
--
-- NOT YET APPLIED. Targets the LIVE SCRM OS project, not this repo's schema.
--
-- Brings the live handbook onto the two-section model that 002_handbook.sql
-- implements for the rebuild: Team Handbook (everyone) and Manager Handbook
-- (admin + super_admin), with visibility inherited from the section rather than
-- a per-category flag.
--
-- All 10 existing articles are preserved and moved, never recreated. No deletes
-- anywhere -- is_archived is added so things can be retired without dropping
-- rows.
--
-- ---------------------------------------------------------------------------
-- What this closes
-- ---------------------------------------------------------------------------
-- `Master Logins` currently has manager_only = false. That is enforced at the
-- RLS layer, not just in the UI: handbook_category_read is
-- `(NOT manager_only) OR is_manager()`, so all 25 staff can SELECT the shared
-- credentials article today. Moving it to the manager section closes that.

-- ---------------------------------------------------------------------------
-- 1. Schema
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_type where typname = 'handbook_section') then
    create type handbook_section as enum ('team', 'manager');
  end if;
end $$;

alter table handbook_category
  add column if not exists section handbook_section,
  add column if not exists is_archived boolean not null default false;

alter table handbook_article
  add column if not exists is_archived boolean not null default false;

-- ---------------------------------------------------------------------------
-- 2. Backfill section from the existing flag
-- ---------------------------------------------------------------------------
-- Master Logins is deliberately NOT read from manager_only here -- its current
-- value is the bug being fixed.

update handbook_category
   set section = case
                   when name = 'Master Logins' then 'manager'::handbook_section
                   when manager_only            then 'manager'::handbook_section
                   else 'team'::handbook_section
                 end
 where section is null;

alter table handbook_category alter column section set not null;

-- Keep the old flag in sync so anything still reading it agrees with the new
-- model, rather than leaving two sources of truth disagreeing.
update handbook_category
   set manager_only = (section = 'manager')
 where manager_only is distinct from (section = 'manager');

-- ---------------------------------------------------------------------------
-- 3. Naming
-- ---------------------------------------------------------------------------
-- Manager-side categories carry an explicit "Internal " prefix even though the
-- section already implies it. Team-side stays unprefixed.

update handbook_category
   set name = 'Internal ' || name
 where section = 'manager'
   and name not like 'Internal %';

-- EMAIL TEMPLATES -> Email Templates
update handbook_category
   set name = 'Email Templates'
 where name = 'EMAIL TEMPLATES';

-- ---------------------------------------------------------------------------
-- 4. Visibility
-- ---------------------------------------------------------------------------
-- Section-driven, and evaluated against the IMPERSONATED tier so an admin
-- previewing as a member sees what a member sees.
--
-- Neither is_admin() nor is_manager() currently reads impersonating_tier, which
-- is why this defines its own helper rather than reusing them. Note also that
-- is_manager() grants on employee.role as well as access_tier; every user it
-- currently admits already holds admin or super_admin, so moving to the strict
-- tier test below costs nobody access -- verified against live data.

create or replace function effective_access_tier()
returns text as $$
  select case
           when u.access_tier in ('admin','super_admin') and u.impersonating_tier is not null
             then u.impersonating_tier::text
           else u.access_tier::text
         end
  from app_user u
  where u.id = auth.uid()
$$ language sql security definer stable set search_path = public;

create or replace function can_read_handbook_section(p_section handbook_section)
returns boolean as $$
  select p_section = 'team'
      or effective_access_tier() in ('admin','super_admin')
$$ language sql security definer stable set search_path = public;

drop policy if exists handbook_category_read on handbook_category;
create policy handbook_category_read
  on handbook_category for select
  using (not is_archived and can_read_handbook_section(section));

drop policy if exists handbook_article_read on handbook_article;
create policy handbook_article_read
  on handbook_article for select
  using (
    not is_archived
    and exists (
      select 1 from handbook_category c
      where c.id = handbook_article.category_id
        and not c.is_archived
        and can_read_handbook_section(c.section)
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Pending -- needs Giuliano's confirmation first
-- ---------------------------------------------------------------------------
-- `Hiring Process` (4032 chars) and `NEW HIRING PROCESS` (3247 chars) both sit
-- under Onboarding & Hiring. One should be archived, but which one is current
-- is not something to infer from length or title. Left commented deliberately.
--
-- update handbook_article set is_archived = true where title = 'Hiring Process';
--   -- or --
-- update handbook_article set is_archived = true where title = 'NEW HIRING PROCESS';

-- ---------------------------------------------------------------------------
-- Verification
-- ---------------------------------------------------------------------------
--
-- Expect 5 categories, 10 articles, and Master Logins in the manager section:
--
-- select c.name, c.section, c.manager_only, count(a.id) as articles
-- from handbook_category c left join handbook_article a on a.category_id = c.id
-- group by c.id, c.name, c.section, c.manager_only, c.sort_order
-- order by c.section, c.sort_order;
--
-- Article count must still be 10:
--
-- select count(*) from handbook_article;
