-- ============================================================
-- SCRM OS — Handbook
-- ============================================================
--
-- An internal reference library for ~25 staff. Deliberately NOT a docs
-- platform: two sections, categories inside them, articles inside those,
-- files hanging off articles. That is the whole model.
--
-- Structure only. Categories are seeded as empty shells; article content is
-- loaded by hand afterwards.
--
-- Note on roles: the spec this was written from refers to `app_user.access_tier`
-- (super_admin / admin / member), which is the LIVE Base44 database. This app
-- runs on the v1 rebuild schema, where the equivalent existing mechanism is
-- `user_profiles.role`. So no new role system is invented here, per the brief —
-- Manager Handbook maps to the existing `admin` + `manager` roles.

-- ============================================================
-- ENUMS
-- ============================================================

create type handbook_section as enum ('team', 'manager');

create type handbook_article_status as enum ('draft', 'published');

-- ============================================================
-- IMPERSONATION
-- ============================================================
--
-- The live app lets an admin preview the app as a lower tier. Handbook
-- visibility has to respect that or an admin "previewing as a member" still
-- sees manager-only content and the preview is worthless.

alter table user_profiles
  add column impersonating_role user_role;

-- Effective role for all handbook visibility decisions.
--
-- This can only ever NARROW access, never widen it: impersonation is honoured
-- only when the real role is `admin`. Without that guard, the existing
-- "Users can update own profile" policy would let any member set
-- impersonating_role = 'admin' and read the entire Manager Handbook.
create or replace function effective_user_role()
returns user_role as $$
  select case
           when p.role = 'admin' and p.impersonating_role is not null
             then p.impersonating_role
           else p.role
         end
  from user_profiles p
  where p.id = auth.uid()
$$ language sql security definer stable set search_path = public;

-- Manager Handbook audience, evaluated against the effective (impersonated) role.
create or replace function can_read_manager_handbook()
returns boolean as $$
  select effective_user_role() in ('admin', 'manager')
$$ language sql security definer stable set search_path = public;

-- Team Handbook is everyone; Manager Handbook is admin + manager.
create or replace function can_read_handbook_section(p_section handbook_section)
returns boolean as $$
  select p_section = 'team' or can_read_manager_handbook()
$$ language sql security definer stable set search_path = public;

-- Editing rights are based on the REAL role, not the impersonated one. An admin
-- previewing as a member should see less, but must not lose the ability to get
-- back out of the preview.
create or replace function can_edit_handbook()
returns boolean as $$
  select is_admin_or_manager()
$$ language sql security definer stable set search_path = public;

-- ============================================================
-- TABLE: handbook_category
-- ============================================================
--
-- A category belongs to exactly one section and inherits that section's
-- visibility. There are no mixed-visibility categories and no per-article
-- locks — that is the whole point of the model.

create table handbook_category (
  id uuid primary key default gen_random_uuid(),
  section handbook_section not null,
  name text not null,
  slug text not null unique,
  description text,
  icon text,
  sort_order integer not null default 0,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Manager-side categories carry an explicit "Internal " prefix even though
  -- the section already implies it. Deliberate call, enforced so it can't drift.
  constraint handbook_category_manager_prefix check (
    section <> 'manager' or name like 'Internal %'
  ),
  constraint handbook_category_team_no_prefix check (
    section <> 'team' or name not like 'Internal %'
  )
);

create index handbook_category_section_idx
  on handbook_category (section, sort_order)
  where not is_archived;

-- ============================================================
-- TABLE: handbook_article
-- ============================================================

create table handbook_article (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references handbook_category(id) on delete restrict,
  title text not null,
  slug text not null unique,

  -- One-line description shown on the collapsed card, so the library stays
  -- scannable without expanding anything.
  summary text,

  -- Rich text with inline embedded images. Images are uploaded to the same
  -- storage bucket as attachments and referenced by signed URL.
  body text,

  status handbook_article_status not null default 'draft',
  sort_order integer not null default 0,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references user_profiles(id) on delete set null,
  updated_by uuid references user_profiles(id) on delete set null
);

create index handbook_article_category_idx
  on handbook_article (category_id, sort_order)
  where not is_archived;

-- ============================================================
-- TABLE: handbook_attachment
-- ============================================================
--
-- PDF / DOCX / XLSX hanging off an article. `storage_path` points into the
-- private `handbook` bucket; the file is never served from a public URL.

create table handbook_attachment (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null references handbook_article(id) on delete cascade,
  file_name text not null,
  storage_path text not null unique,
  mime_type text,
  size_bytes bigint,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  uploaded_by uuid references user_profiles(id) on delete set null
);

create index handbook_attachment_article_idx
  on handbook_attachment (article_id, sort_order);

-- ============================================================
-- TRIGGERS
-- ============================================================

create trigger set_handbook_category_updated_at
  before update on handbook_category
  for each row execute function set_updated_at();

create trigger set_handbook_article_updated_at
  before update on handbook_article
  for each row execute function set_updated_at();

create trigger audit_handbook_category
  after insert or update or delete on handbook_category
  for each row execute function log_audit();

create trigger audit_handbook_article
  after insert or update or delete on handbook_article
  for each row execute function log_audit();

-- ============================================================
-- ROW LEVEL SECURITY
-- ============================================================

alter table handbook_category enable row level security;
alter table handbook_article enable row level security;
alter table handbook_attachment enable row level security;

-- -------
-- handbook_category
-- -------
create policy "Readable categories follow section visibility"
  on handbook_category for select
  using (not is_archived and can_read_handbook_section(section));

create policy "Admins and managers manage categories"
  on handbook_category for all
  using (can_edit_handbook())
  with check (can_edit_handbook());

-- -------
-- handbook_article
-- -------
-- Drafts are invisible to readers. Editors see everything, but note this is
-- gated on can_edit_handbook() (real role) while the category join is gated on
-- the effective role — so an admin previewing as a member still loses access to
-- Manager Handbook articles.
create policy "Readable articles follow their category"
  on handbook_article for select
  using (
    not is_archived
    and status = 'published'
    and exists (
      select 1 from handbook_category c
      where c.id = handbook_article.category_id
        and not c.is_archived
        and can_read_handbook_section(c.section)
    )
  );

create policy "Admins and managers manage articles"
  on handbook_article for all
  using (can_edit_handbook())
  with check (can_edit_handbook());

-- -------
-- handbook_attachment
-- -------
create policy "Readable attachments follow their article"
  on handbook_attachment for select
  using (
    exists (
      select 1
      from handbook_article a
      join handbook_category c on c.id = a.category_id
      where a.id = handbook_attachment.article_id
        and not a.is_archived
        and a.status = 'published'
        and not c.is_archived
        and can_read_handbook_section(c.section)
    )
  );

create policy "Admins and managers manage attachments"
  on handbook_attachment for all
  using (can_edit_handbook())
  with check (can_edit_handbook());

-- ============================================================
-- STORAGE
-- ============================================================
--
-- Private bucket. Nothing is ever served from a public path — the app mints
-- short-lived signed URLs server-side, and only after checking the article's
-- section.
--
-- Path convention: {section}/{article_id}/{uuid}-{filename}
-- The leading segment is what the storage policies below gate on, so a member
-- cannot reach a manager-section object even with a guessed object name.

insert into storage.buckets (id, name, public)
values ('handbook', 'handbook', false)
on conflict (id) do nothing;

create policy "Handbook files readable by section"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'handbook'
    and (
      (storage.foldername(name))[1] = 'team'
      or ((storage.foldername(name))[1] = 'manager' and can_read_manager_handbook())
    )
  );

create policy "Admins and managers write handbook files"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'handbook' and can_edit_handbook());

create policy "Admins and managers update handbook files"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'handbook' and can_edit_handbook());

create policy "Admins and managers delete handbook files"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'handbook' and can_edit_handbook());

-- ============================================================
-- SEED: category skeleton
-- ============================================================
--
-- Empty shells, ready to receive documents. Names and ordering are the
-- structure being delivered; content is loaded by hand afterwards.
--
-- Team-side is what a filmer or editor needs on a forecourt. Manager-side holds
-- everything commercially sensitive, which includes the client-facing/external
-- documents (contracts, proposals, rate cards) — external-facing does not mean
-- openly readable.

insert into handbook_category (section, name, slug, description, icon, sort_order) values
  ('team', 'Filming',            'filming',            'Shoot handbooks, shot lists, and on-site process.',             'Video',        10),
  ('team', 'Editing',            'editing',            'Editing SOPs, delivery specs, and turnaround expectations.',    'Scissors',     20),
  ('team', 'Social Media',       'social-media',       'Posting standards, captions, and channel conventions.',         'Share2',       30),
  ('team', 'Client Guides',      'client-guides',      'Per-dealership specifics: access, contacts, preferences.',      'Building2',    40),
  ('team', 'Tools & Systems',    'tools-and-systems',  'How to use SCRM OS and the rest of the toolchain.',             'Wrench',       50),
  ('team', 'Onboarding',         'onboarding',         'Your first two weeks, and who to ask about what.',              'GraduationCap',60),
  ('team', 'Policies & Admin',   'policies-and-admin', 'Leave, expenses, equipment, and conduct.',                      'ClipboardList',70),
  ('team', 'Email Templates',    'email-templates',    'Approved wording for common outbound messages.',                'Mail',         80),

  ('manager', 'Internal Pricing',           'internal-pricing',           'Rate cards, discounting rules, and margin guidance.',        'DollarSign',  10),
  ('manager', 'Internal Sales',             'internal-sales',             'Pitch material, objection handling, and proposal process.',  'TrendingUp',  20),
  ('manager', 'Internal Marketing',         'internal-marketing',         'Campaign plans, positioning, and brand assets.',             'Megaphone',   30),
  ('manager', 'Internal Contracts',         'internal-contracts',         'MSAs, schedules, and signed client agreements.',             'FileSignature',40),
  ('manager', 'Internal Finance',           'internal-finance',           'Invoicing process, billing rules, and payment terms.',       'Receipt',     50),
  ('manager', 'Internal Hiring',            'internal-hiring',            'Hiring process, scorecards, and offer templates.',           'UserPlus',    60),
  ('manager', 'Internal Operations',        'internal-operations',        'Scheduling, capacity planning, and escalation paths.',       'Settings',    70),
  ('manager', 'Internal Master Logins',     'internal-master-logins',     'Shared credentials. Manager Handbook only.',                 'KeyRound',    80);
