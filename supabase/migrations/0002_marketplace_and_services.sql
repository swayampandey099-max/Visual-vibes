-- ============================================================================
-- VISUAL VIBES — Migration 0002: Marketplace, Creative Services & 4 Buckets
-- Non-destructive incremental migration extending 0001_visual_vibes_schema.sql
-- Target Migration Artifact — NOT active until Supabase credentials are set
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
do $$ begin
  create type public.product_access_type as enum ('free', 'premium');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.purchase_status as enum ('pending', 'paid', 'test_sandbox', 'failed', 'refunded', 'revoked');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.project_status as enum (
    'NEW',
    'REVIEWING',
    'QUOTATION_SENT',
    'APPROVED',
    'IN_PROGRESS',
    'REVIEW',
    'COMPLETED',
    'REJECTED',
    'CANCELLED'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.processing_status as enum ('queued', 'running', 'completed', 'failed');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- 1. Platform Completion Tables
-- ----------------------------------------------------------------------------
create table if not exists public.user_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme text not null default 'light' check (theme in ('light', 'dark', 'system')),
  email_marketing boolean not null default false,
  email_order_updates boolean not null default true,
  email_messages boolean not null default true,
  language text not null default 'en' check (char_length(language) between 2 and 12),
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create trigger trg_user_settings_updated_at before update on public.user_settings
  for each row execute function public.set_updated_at();

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  reason text check (reason is null or char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists idx_user_blocks_blocked on public.user_blocks(blocked_id);

create table if not exists public.media_tag_relations (
  media_id uuid not null references public.media(id) on delete cascade,
  tag_id uuid not null references public.media_tags(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (media_id, tag_id)
);
create index if not exists idx_media_tag_rel_tag on public.media_tag_relations(tag_id);

create table if not exists public.media_processing_jobs (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  job_type text not null check (job_type in ('thumbnail', 'transcode', 'metadata_extract', 'integrity_scan')),
  status public.processing_status not null default 'queued',
  attempts integer not null default 0 check (attempts >= 0),
  error_message text check (error_message is null or char_length(error_message) <= 1000),
  metadata jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_media_jobs_status on public.media_processing_jobs(status, created_at desc);
create index if not exists idx_media_jobs_media on public.media_processing_jobs(media_id);
create trigger trg_media_jobs_updated_at before update on public.media_processing_jobs
  for each row execute function public.set_updated_at();

create table if not exists public.media_views (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  viewer_id uuid references public.profiles(id) on delete set null,
  ip_hash text,
  viewed_at timestamptz not null default now()
);
create index if not exists idx_media_views_media_time on public.media_views(media_id, viewed_at desc);

create table if not exists public.media_shares (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  shared_by uuid references public.profiles(id) on delete set null,
  channel text not null default 'link' check (channel in ('link', 'copy', 'social', 'direct_message')),
  created_at timestamptz not null default now()
);
create index if not exists idx_media_shares_media on public.media_shares(media_id, created_at desc);

create table if not exists public.message_reads (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists idx_message_reads_user on public.message_reads(user_id, read_at desc);

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid references public.reports(id) on delete set null,
  moderator_id uuid references public.profiles(id) on delete set null,
  target_type text not null check (target_type in ('media', 'comment', 'user', 'product', 'service', 'project')),
  target_id text not null,
  action text not null check (action in ('warn', 'hide', 'restore', 'suspend', 'unsuspend', 'delete', 'dismiss')),
  notes text check (notes is null or char_length(notes) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists idx_moderation_actions_target on public.moderation_actions(target_type, target_id);
create index if not exists idx_moderation_actions_created on public.moderation_actions(created_at desc);

-- ----------------------------------------------------------------------------
-- 2. Digital Media Marketplace (FREE vs PREMIUM Covers & Videos)
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]+$' and char_length(slug) between 3 and 120),
  title text not null check (char_length(title) between 2 and 140),
  description text not null default '' check (char_length(description) <= 4000),
  category text not null default 'cover' check (char_length(category) between 2 and 60),
  media_kind public.media_kind not null default 'image',
  access_type public.product_access_type not null default 'premium',
  price_minor integer not null default 0 check (price_minor >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  media_id uuid references public.media(id) on delete set null,
  preview_bucket text not null default 'media-thumbnails',
  preview_object_path text,
  delivery_bucket text not null default 'premium-media',
  delivery_object_path text,
  tags text[] not null default '{}'::text[],
  metadata jsonb not null default '{}'::jsonb,
  is_published boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists idx_products_published on public.products(is_published, access_type, created_at desc) where deleted_at is null;
create index if not exists idx_products_category on public.products(category) where deleted_at is null;
create index if not exists idx_products_tags on public.products using gin(tags);
create trigger trg_products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

create table if not exists public.product_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  status public.purchase_status not null default 'pending',
  provider text not null default 'unconfigured',
  provider_session_id text,
  is_test_entitlement boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_purchases_user on public.product_purchases(user_id, created_at desc);
create index if not exists idx_purchases_product on public.product_purchases(product_id, status);
create trigger trg_purchases_updated_at before update on public.product_purchases
  for each row execute function public.set_updated_at();

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid references public.product_purchases(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  provider text not null,
  external_transaction_id text unique,
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('initiated', 'authorized', 'captured', 'failed', 'refunded', 'sandbox_test')),
  is_test boolean not null default false,
  payload_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_payment_tx_purchase on public.payment_transactions(purchase_id);
create index if not exists idx_payment_tx_user on public.payment_transactions(user_id, created_at desc);

create table if not exists public.media_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  purchase_id uuid references public.product_purchases(id) on delete set null,
  granted_via text not null check (granted_via in ('purchase', 'free_claim', 'admin_grant', 'sandbox_test')),
  is_test_entitlement boolean not null default false,
  revoked_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, product_id)
);
create index if not exists idx_entitlements_user on public.media_entitlements(user_id) where revoked_at is null;
create index if not exists idx_entitlements_product on public.media_entitlements(product_id) where revoked_at is null;

-- ----------------------------------------------------------------------------
-- 3. Work With Us — Creative Services Marketplace
-- ----------------------------------------------------------------------------
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]+$' and char_length(slug) between 3 and 120),
  title text not null check (char_length(title) between 2 and 140),
  category text not null check (char_length(category) between 2 and 60),
  short_summary text not null default '' check (char_length(short_summary) <= 400),
  description text not null default '' check (char_length(description) <= 4000),
  deliverables text[] not null default '{}'::text[],
  starting_price_minor integer check (starting_price_minor is null or starting_price_minor >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  turnaround_label text check (turnaround_label is null or char_length(turnaround_label) <= 80),
  config jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists idx_services_active on public.services(is_active, sort_order asc) where deleted_at is null;
create trigger trg_services_updated_at before update on public.services
  for each row execute function public.set_updated_at();

create table if not exists public.service_inquiries (
  id uuid primary key default gen_random_uuid(),
  client_user_id uuid references public.profiles(id) on delete set null,
  service_id uuid references public.services(id) on delete set null,
  client_name text not null check (char_length(client_name) between 2 and 120),
  client_email text not null check (char_length(client_email) between 5 and 180),
  client_phone text check (client_phone is null or char_length(client_phone) <= 40),
  company_name text check (company_name is null or char_length(company_name) <= 140),
  project_title text not null check (char_length(project_title) between 3 and 160),
  description text not null check (char_length(description) between 10 and 4000),
  budget_range text check (budget_range is null or char_length(budget_range) <= 80),
  expected_deadline date,
  status public.project_status not null default 'NEW',
  -- Strictly admin-only internal notes (never exposed to clients)
  internal_notes text not null default '' check (char_length(internal_notes) <= 4000),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_inquiries_status on public.service_inquiries(status, created_at desc);
create index if not exists idx_inquiries_client on public.service_inquiries(client_user_id, created_at desc);
create trigger trg_inquiries_updated_at before update on public.service_inquiries
  for each row execute function public.set_updated_at();

create table if not exists public.client_projects (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid unique references public.service_inquiries(id) on delete set null,
  client_user_id uuid not null references public.profiles(id) on delete restrict,
  service_id uuid references public.services(id) on delete set null,
  title text not null check (char_length(title) between 3 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  status public.project_status not null default 'REVIEWING',
  budget_range text,
  expected_deadline date,
  -- Strictly admin/authorized internal team notes (never returned in client queries/views)
  internal_notes text not null default '' check (char_length(internal_notes) <= 4000),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_projects_client on public.client_projects(client_user_id, created_at desc);
create index if not exists idx_projects_status on public.client_projects(status, updated_at desc);
create trigger trg_projects_updated_at before update on public.client_projects
  for each row execute function public.set_updated_at();

create table if not exists public.project_assignments (
  project_id uuid not null references public.client_projects(id) on delete cascade,
  assignee_user_id uuid not null references public.profiles(id) on delete cascade,
  role_label text not null default 'contributor' check (char_length(role_label) <= 60),
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (project_id, assignee_user_id)
);
create index if not exists idx_project_assignments_user on public.project_assignments(assignee_user_id);

create or replace function public.can_access_project(target_project_id uuid, target_uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_admin(target_uid)
    or exists (
      select 1 from public.client_projects cp
      where cp.id = target_project_id and cp.client_user_id = target_uid
    )
    or exists (
      select 1 from public.project_assignments pa
      where pa.project_id = target_project_id and pa.assignee_user_id = target_uid
    );
$$;

create table if not exists public.project_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.client_projects(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  is_internal boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_project_messages_proj on public.project_messages(project_id, created_at asc);

create table if not exists public.project_attachments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.client_projects(id) on delete cascade,
  uploaded_by uuid references public.profiles(id) on delete set null,
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  bucket_name text not null default 'private-client-files',
  object_path text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_project_attachments_proj on public.project_attachments(project_id);

create table if not exists public.project_quotes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.client_projects(id) on delete cascade,
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  scope_summary text not null check (char_length(scope_summary) between 5 and 2000),
  valid_until date,
  status text not null default 'sent' check (status in ('draft', 'sent', 'accepted', 'declined', 'expired')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_project_quotes_proj on public.project_quotes(project_id, created_at desc);
create trigger trg_project_quotes_updated_at before update on public.project_quotes
  for each row execute function public.set_updated_at();

create table if not exists public.project_status_history (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.client_projects(id) on delete cascade,
  from_status public.project_status,
  to_status public.project_status not null,
  note text check (note is null or char_length(note) <= 500),
  changed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_project_history_proj on public.project_status_history(project_id, created_at asc);

-- Client-safe project view (strictly excludes internal_notes)
create or replace view public.client_project_overview as
  select
    id,
    inquiry_id,
    client_user_id,
    service_id,
    title,
    description,
    status,
    budget_range,
    expected_deadline,
    metadata,
    created_at,
    updated_at
  from public.client_projects;

-- ----------------------------------------------------------------------------
-- 4. Row Level Security (strict isolation across every new table)
-- ----------------------------------------------------------------------------
alter table public.user_settings enable row level security;
alter table public.user_blocks enable row level security;
alter table public.media_tag_relations enable row level security;
alter table public.media_processing_jobs enable row level security;
alter table public.media_views enable row level security;
alter table public.media_shares enable row level security;
alter table public.message_reads enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.products enable row level security;
alter table public.product_purchases enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.media_entitlements enable row level security;
alter table public.services enable row level security;
alter table public.service_inquiries enable row level security;
alter table public.client_projects enable row level security;
alter table public.project_assignments enable row level security;
alter table public.project_messages enable row level security;
alter table public.project_attachments enable row level security;
alter table public.project_quotes enable row level security;
alter table public.project_status_history enable row level security;

-- Platform completion policies
create policy user_settings_own on public.user_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy user_blocks_own on public.user_blocks
  for all using (auth.uid() = blocker_id) with check (auth.uid() = blocker_id);

create policy media_tag_rel_read on public.media_tag_relations
  for select using (
    exists (select 1 from public.media m where m.id = media_id and ((m.status = 'published' and m.deleted_at is null) or public.is_admin()))
  );
create policy media_tag_rel_admin on public.media_tag_relations
  for all using (public.is_admin()) with check (public.is_admin());

create policy media_jobs_admin_only on public.media_processing_jobs
  for all using (public.is_admin()) with check (public.is_admin());

create policy media_views_insert_any on public.media_views
  for insert with check (viewer_id is null or viewer_id = auth.uid());
create policy media_views_select_admin on public.media_views
  for select using (public.is_admin());

create policy media_shares_insert_authed on public.media_shares
  for insert with check (shared_by is null or shared_by = auth.uid());
create policy media_shares_select_admin on public.media_shares
  for select using (public.is_admin());

create policy message_reads_own on public.message_reads
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy moderation_actions_admin_only on public.moderation_actions
  for all using (public.is_admin()) with check (public.is_admin());

-- Marketplace policies
create policy products_select_published_or_admin on public.products
  for select using ((is_published = true and deleted_at is null) or public.is_admin());
create policy products_write_admin on public.products
  for all using (public.is_admin()) with check (public.is_admin());

create policy purchases_select_own_or_admin on public.product_purchases
  for select using (auth.uid() = user_id or public.is_admin());
create policy purchases_admin_manage on public.product_purchases
  for all using (public.is_admin()) with check (public.is_admin());

create policy payment_tx_select_own_or_admin on public.payment_transactions
  for select using (auth.uid() = user_id or public.is_admin());
create policy payment_tx_admin_manage on public.payment_transactions
  for all using (public.is_admin()) with check (public.is_admin());

create policy entitlements_select_own_or_admin on public.media_entitlements
  for select using (auth.uid() = user_id or public.is_admin());
create policy entitlements_admin_manage on public.media_entitlements
  for all using (public.is_admin()) with check (public.is_admin());

-- Work With Us policies
create policy services_select_active_or_admin on public.services
  for select using ((is_active = true and deleted_at is null) or public.is_admin());
create policy services_write_admin on public.services
  for all using (public.is_admin()) with check (public.is_admin());

-- NOTE: Clients read service_inquiries/client_projects through the server API or
-- client_project_overview view so internal_notes is never exposed to clients.
create policy inquiries_admin_only on public.service_inquiries
  for all using (public.is_admin()) with check (public.is_admin());
create policy inquiries_insert_client on public.service_inquiries
  for insert with check (client_user_id is null or client_user_id = auth.uid());

create policy projects_admin_only on public.client_projects
  for all using (public.is_admin()) with check (public.is_admin());

create policy project_assignments_select_related on public.project_assignments
  for select using (assignee_user_id = auth.uid() or public.is_admin());
create policy project_assignments_admin on public.project_assignments
  for all using (public.is_admin()) with check (public.is_admin());

create policy project_messages_select_related on public.project_messages
  for select using (
    public.can_access_project(project_id)
    and (is_internal = false or public.is_admin())
  );
create policy project_messages_insert_related on public.project_messages
  for insert with check (
    sender_id = auth.uid()
    and public.can_access_project(project_id)
    and (is_internal = false or public.is_admin())
  );

create policy project_attachments_select_related on public.project_attachments
  for select using (public.can_access_project(project_id));
create policy project_attachments_insert_related on public.project_attachments
  for insert with check (public.can_access_project(project_id) and uploaded_by = auth.uid());

create policy project_quotes_select_related on public.project_quotes
  for select using (public.can_access_project(project_id) and (status <> 'draft' or public.is_admin()));
create policy project_quotes_admin on public.project_quotes
  for all using (public.is_admin()) with check (public.is_admin());

create policy project_history_select_related on public.project_status_history
  for select using (public.can_access_project(project_id));
create policy project_history_admin on public.project_status_history
  for insert with check (public.is_admin());

-- ============================================================================
-- 5. SUPABASE STORAGE — 4 DEDICATED BUCKETS (NO R2 / NO S3 / NO FIREBASE)
-- Free-tier plan limits apply (50 MB per-file default on Free; adjust on Pro).
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit) values
  ('public-media', 'public-media', true, 52428800),
  ('media-thumbnails', 'media-thumbnails', true, 10485760),
  ('premium-media', 'premium-media', false, 524288000),
  ('private-client-files', 'private-client-files', false, 104857600)
on conflict (id) do nothing;

-- Public media & thumbnails: public read, admin-only write
create policy vv_public_media_read on storage.objects
  for select using (bucket_id in ('public-media', 'media-thumbnails'));

create policy vv_public_media_write_admin on storage.objects
  for insert with check (bucket_id in ('public-media', 'media-thumbnails') and public.is_admin());

create policy vv_public_media_update_admin on storage.objects
  for update using (bucket_id in ('public-media', 'media-thumbnails') and public.is_admin())
  with check (bucket_id in ('public-media', 'media-thumbnails') and public.is_admin());

create policy vv_public_media_delete_admin on storage.objects
  for delete using (bucket_id in ('public-media', 'media-thumbnails') and public.is_admin());

-- Premium media: private bucket, readable ONLY by verified entitled user or admin
create policy vv_premium_media_read_entitled on storage.objects
  for select using (
    bucket_id = 'premium-media'
    and (
      public.is_admin()
      or exists (
        select 1
        from public.products p
        join public.media_entitlements e on e.product_id = p.id
        where p.delivery_object_path = storage.objects.name
          and e.user_id = auth.uid()
          and e.revoked_at is null
          and e.is_test_entitlement = false
          and (e.expires_at is null or e.expires_at > now())
      )
    )
  );

create policy vv_premium_media_write_admin on storage.objects
  for all using (bucket_id = 'premium-media' and public.is_admin())
  with check (bucket_id = 'premium-media' and public.is_admin());

-- Private client files: private bucket, owner/assigned team/admin only
create policy vv_client_files_select_related on storage.objects
  for select using (
    bucket_id = 'private-client-files'
    and (
      public.is_admin()
      or exists (
        select 1 from public.project_attachments pa
        where pa.object_path = storage.objects.name
          and public.can_access_project(pa.project_id)
      )
    )
  );

create policy vv_client_files_insert_authed on storage.objects
  for insert with check (
    bucket_id = 'private-client-files'
    and auth.role() = 'authenticated'
    and split_part(name, '/', 1) = auth.uid()::text
  );

create policy vv_client_files_delete_admin on storage.objects
  for delete using (bucket_id = 'private-client-files' and public.is_admin());
