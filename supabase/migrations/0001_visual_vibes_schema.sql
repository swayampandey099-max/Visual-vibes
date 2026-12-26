-- ============================================================================
-- VISUAL VIBES — Production PostgreSQL Schema & Row Level Security (Supabase)
-- Target Migration Artifact — NOT active until Supabase credentials are provided
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
do $$ begin
  create type public.app_role as enum ('user', 'admin', 'super_admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.media_kind as enum ('image', 'video', 'audio', 'animation', 'document');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.media_status as enum ('draft', 'uploading', 'processing', 'published', 'quarantined', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.report_status as enum ('open', 'reviewing', 'resolved', 'dismissed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.upload_status as enum ('initiated', 'uploading', 'verifying', 'completed', 'aborted', 'failed', 'expired');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- Helper: updated_at trigger
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles (public-safe fields + private fields strictly RLS-gated)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  display_name text not null check (char_length(display_name) between 1 and 100),
  handle text unique check (handle is null or char_length(handle) between 2 and 60),
  bio text default '' check (char_length(bio) <= 400),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 500),
  status text not null default 'active' check (status in ('active', 'suspended')),
  storage_quota_bytes bigint not null default 2147483648 check (storage_quota_bytes >= 0),
  storage_used_bytes bigint not null default 0 check (storage_used_bytes >= 0),
  mfa_enforced boolean not null default false,
  notification_prefs jsonb not null default '{"uploads":true,"shares":true,"storageAlerts":true,"securityAlerts":true}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_profiles_handle on public.profiles(handle) where deleted_at is null;
create index if not exists idx_profiles_status on public.profiles(status);
create trigger trg_profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. user_roles (NEVER writable by regular users; source of truth for RBAC)
-- ----------------------------------------------------------------------------
create table if not exists public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null default 'user',
  granted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create index if not exists idx_user_roles_role on public.user_roles(role);

-- Trusted security-definer helpers for RLS (never trusts frontend/JWT metadata)
create or replace function public.is_admin(target_uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = target_uid
      and ur.role in ('admin', 'super_admin')
      and p.status = 'active'
      and p.deleted_at is null
  );
$$;

create or replace function public.is_super_admin(target_uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = target_uid
      and ur.role = 'super_admin'
      and p.status = 'active'
      and p.deleted_at is null
  );
$$;

-- Automatically provision default 'user' role on signup (never admin)
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'user')
  on conflict (user_id, role) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 3. media_categories
-- ----------------------------------------------------------------------------
create table if not exists public.media_categories (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]+$'),
  name text not null check (char_length(name) between 1 and 80),
  description text default '',
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_media_categories_updated_at before update on public.media_categories for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. media (admin-only writes; soft deletion; pagination indexes)
-- ----------------------------------------------------------------------------
create table if not exists public.media (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  category_id uuid references public.media_categories(id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  description text default '' check (char_length(description) <= 2000),
  media_kind public.media_kind not null,
  mime_type text not null check (char_length(mime_type) between 3 and 120),
  extension text not null check (char_length(extension) between 2 and 16),
  object_key text unique not null check (char_length(object_key) between 8 and 300),
  thumbnail_key text check (thumbnail_key is null or char_length(thumbnail_key) <= 300),
  size_bytes bigint not null check (size_bytes > 0),
  sha256 text not null check (char_length(sha256) between 32 and 128),
  width int,
  height int,
  duration_seconds numeric(10, 2),
  status public.media_status not null default 'draft',
  scan_status text not null default 'pending' check (scan_status in ('pending', 'clean', 'quarantined')),
  allow_download boolean not null default false,
  like_count int not null default 0 check (like_count >= 0),
  comment_count int not null default 0 check (comment_count >= 0),
  view_count bigint not null default 0 check (view_count >= 0),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_media_feed on public.media(status, published_at desc, id desc) where deleted_at is null;
create index if not exists idx_media_category on public.media(category_id, published_at desc) where deleted_at is null and status = 'published';
create index if not exists idx_media_kind on public.media(media_kind, published_at desc) where deleted_at is null and status = 'published';
create index if not exists idx_media_owner_sha256 on public.media(owner_id, sha256) where deleted_at is null;
create trigger trg_media_updated_at before update on public.media for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. media_tags
-- ----------------------------------------------------------------------------
create table if not exists public.media_tags (
  media_id uuid not null references public.media(id) on delete cascade,
  tag text not null check (char_length(tag) between 1 and 32 and tag = lower(tag)),
  created_at timestamptz not null default now(),
  primary key (media_id, tag)
);

create index if not exists idx_media_tags_tag on public.media_tags(tag);

-- ----------------------------------------------------------------------------
-- 6. likes (composite PK prevents duplicates)
-- ----------------------------------------------------------------------------
create table if not exists public.likes (
  media_id uuid not null references public.media(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (media_id, user_id)
);

create index if not exists idx_likes_user on public.likes(user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 7. comments (soft deletion)
-- ----------------------------------------------------------------------------
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_comments_media on public.comments(media_id, created_at desc) where deleted_at is null;
create trigger trg_comments_updated_at before update on public.comments for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. bookmarks (composite PK prevents duplicates)
-- ----------------------------------------------------------------------------
create table if not exists public.bookmarks (
  media_id uuid not null references public.media(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (media_id, user_id)
);

create index if not exists idx_bookmarks_user on public.bookmarks(user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 9. follows
-- ----------------------------------------------------------------------------
create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

create index if not exists idx_follows_following on public.follows(following_id);

-- ----------------------------------------------------------------------------
-- 10–12. conversations, conversation_members, messages
-- ----------------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  is_direct boolean not null default true,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_conversations_updated_at before update on public.conversations for each row execute function public.set_updated_at();

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index if not exists idx_conv_members_user on public.conversation_members(user_id);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_messages_conv on public.messages(conversation_id, created_at asc) where deleted_at is null;

-- Helper to verify conversation membership without policy recursion
create or replace function public.is_conversation_member(conv_id uuid, target_uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = conv_id and cm.user_id = target_uid
  );
$$;

-- ----------------------------------------------------------------------------
-- 13. notifications
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('like', 'comment', 'message', 'share', 'security', 'account', 'system')),
  title text not null check (char_length(title) between 1 and 140),
  body text not null check (char_length(body) between 1 and 500),
  related_media_id uuid references public.media(id) on delete set null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user on public.notifications(user_id, is_read, created_at desc);

-- ----------------------------------------------------------------------------
-- 14. reports
-- ----------------------------------------------------------------------------
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('media', 'comment', 'user', 'share_link')),
  target_id uuid not null,
  reason text not null check (char_length(reason) between 1 and 120),
  details text default '' check (char_length(details) <= 1000),
  status public.report_status not null default 'open',
  resolved_by uuid references public.profiles(id) on delete set null,
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_reports_status on public.reports(status, created_at desc);
create trigger trg_reports_updated_at before update on public.reports for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 15. admin_audit_logs (append-only)
-- ----------------------------------------------------------------------------
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_email text not null,
  action text not null check (char_length(action) between 1 and 80),
  resource_type text not null check (char_length(resource_type) between 1 and 60),
  resource_id text,
  summary text not null check (char_length(summary) between 1 and 500),
  severity text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created on public.admin_audit_logs(created_at desc);

-- ----------------------------------------------------------------------------
-- 16. upload_sessions (Supabase Storage resumable TUS upload tracking & cleanup)
-- ----------------------------------------------------------------------------
create table if not exists public.upload_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles(id) on delete cascade,
  object_key text unique not null,
  storage_upload_id text,
  file_name text not null,
  mime_type text not null,
  expected_size_bytes bigint not null check (expected_size_bytes > 0 and expected_size_bytes <= 10737418240),
  uploaded_bytes bigint not null default 0 check (uploaded_bytes >= 0),
  part_size_bytes int not null default 6291456,
  total_parts int not null check (total_parts > 0),
  status public.upload_status not null default 'initiated',
  error_message text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_upload_sessions_cleanup on public.upload_sessions(status, expires_at);
create trigger trg_upload_sessions_updated_at before update on public.upload_sessions for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 17. platform_settings
-- ----------------------------------------------------------------------------
create table if not exists public.platform_settings (
  id text primary key default 'global',
  max_image_bytes bigint not null default 524288000,
  max_video_bytes bigint not null default 10737418240,
  max_other_bytes bigint not null default 524288000,
  default_user_quota_bytes bigint not null default 2147483648,
  allow_public_links boolean not null default true,
  require_scan_before_publish boolean not null default true,
  maintenance_mode boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (id) values ('global') on conflict (id) do nothing;

-- ============================================================================
-- ENABLE ROW LEVEL SECURITY ON ALL EXPOSED TABLES
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.media_categories enable row level security;
alter table public.media enable row level security;
alter table public.media_tags enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;
alter table public.bookmarks enable row level security;
alter table public.follows enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;
alter table public.reports enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.upload_sessions enable row level security;
alter table public.platform_settings enable row level security;

-- profiles policies (users can update only permitted own fields; never quota/status)
create policy profiles_select_own_or_admin on public.profiles
  for select using (auth.uid() = id or public.is_admin());

create policy profiles_update_own on public.profiles
  for update using (auth.uid() = id and deleted_at is null)
  with check (
    auth.uid() = id
    and status = (select p.status from public.profiles p where p.id = auth.uid())
    and storage_quota_bytes = (select p.storage_quota_bytes from public.profiles p where p.id = auth.uid())
    and storage_used_bytes = (select p.storage_used_bytes from public.profiles p where p.id = auth.uid())
  );

create policy profiles_update_admin on public.profiles
  for update using (public.is_admin());

-- user_roles policies (NO user self-assignment; super_admin manages admins)
create policy user_roles_select_own_or_admin on public.user_roles
  for select using (auth.uid() = user_id or public.is_admin());

create policy user_roles_manage_super_admin on public.user_roles
  for all using (public.is_super_admin()) with check (public.is_super_admin());

-- media_categories policies
create policy categories_read_all on public.media_categories
  for select using (true);

create policy categories_write_admin on public.media_categories
  for all using (public.is_admin()) with check (public.is_admin());

-- media policies (REGULAR USERS CAN NEVER INSERT/UPDATE/DELETE MEDIA)
create policy media_read_published_or_admin on public.media
  for select using ((status = 'published' and deleted_at is null) or public.is_admin());

create policy media_insert_admin on public.media
  for insert with check (public.is_admin() and owner_id = auth.uid());

create policy media_update_admin on public.media
  for update using (public.is_admin()) with check (public.is_admin());

create policy media_delete_admin on public.media
  for delete using (public.is_admin());

-- media_tags policies
create policy media_tags_read on public.media_tags
  for select using (
    exists (
      select 1 from public.media m
      where m.id = media_id and ((m.status = 'published' and m.deleted_at is null) or public.is_admin())
    )
  );

create policy media_tags_write_admin on public.media_tags
  for all using (public.is_admin()) with check (public.is_admin());

-- likes policies
create policy likes_select_authed on public.likes
  for select using (auth.role() = 'authenticated');

create policy likes_insert_own on public.likes
  for insert with check (auth.uid() = user_id);

create policy likes_delete_own on public.likes
  for delete using (auth.uid() = user_id or public.is_admin());

-- comments policies
create policy comments_select_visible on public.comments
  for select using (deleted_at is null or auth.uid() = author_id or public.is_admin());

create policy comments_insert_own on public.comments
  for insert with check (auth.uid() = author_id);

create policy comments_update_own_or_admin on public.comments
  for update using (auth.uid() = author_id or public.is_admin());

create policy comments_delete_own_or_admin on public.comments
  for delete using (auth.uid() = author_id or public.is_admin());

-- bookmarks policies (strictly private per user)
create policy bookmarks_own on public.bookmarks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- follows policies
create policy follows_select_authed on public.follows
  for select using (auth.role() = 'authenticated');

create policy follows_insert_own on public.follows
  for insert with check (auth.uid() = follower_id);

create policy follows_delete_own on public.follows
  for delete using (auth.uid() = follower_id);

-- conversations & messages (STRICT MEMBER ISOLATION)
create policy conversations_select_member on public.conversations
  for select using (public.is_conversation_member(id));

create policy conversation_members_select_member on public.conversation_members
  for select using (public.is_conversation_member(conversation_id));

create policy conversation_members_update_own on public.conversation_members
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy messages_select_member on public.messages
  for select using (public.is_conversation_member(conversation_id) and deleted_at is null);

create policy messages_insert_member on public.messages
  for insert with check (auth.uid() = sender_id and public.is_conversation_member(conversation_id));

create policy messages_delete_sender on public.messages
  for delete using (auth.uid() = sender_id);

-- notifications policies
create policy notifications_select_own on public.notifications
  for select using (auth.uid() = user_id);

create policy notifications_update_own on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- reports policies
create policy reports_select_own_or_admin on public.reports
  for select using (auth.uid() = reporter_id or public.is_admin());

create policy reports_insert_own on public.reports
  for insert with check (auth.uid() = reporter_id and status = 'open');

create policy reports_update_admin on public.reports
  for update using (public.is_admin()) with check (public.is_admin());

-- admin_audit_logs policies (append-only via admin/service role; read by admins only)
create policy audit_logs_select_admin on public.admin_audit_logs
  for select using (public.is_admin());

create policy audit_logs_insert_admin on public.admin_audit_logs
  for insert with check (public.is_admin());

-- upload_sessions policies (strictly admin only)
create policy upload_sessions_admin_only on public.upload_sessions
  for all using (public.is_admin()) with check (public.is_admin());

-- platform_settings policies
create policy platform_settings_select_authed on public.platform_settings
  for select using (auth.role() = 'authenticated');

create policy platform_settings_update_admin on public.platform_settings
  for update using (public.is_admin()) with check (public.is_admin());

-- Public-safe creator directory view (never exposes email/quota/internal status)
create or replace view public.public_profiles as
  select id, display_name, handle, bio, avatar_url, created_at
  from public.profiles
  where status = 'active' and deleted_at is null;

grant select on public.public_profiles to authenticated, anon;

-- ============================================================================
-- SUPABASE STORAGE — PRIVATE BUCKET & STRICT ADMIN-ONLY WRITE POLICIES
-- (Adjust file_size_limit to match your Supabase plan ceiling.)
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('visual-vibes-media', 'visual-vibes-media', false, 10737418240)
on conflict (id) do nothing;

-- Read only published media objects or allow admins full read access
create policy vv_storage_select_published_or_admin on storage.objects
  for select using (
    bucket_id = 'visual-vibes-media'
    and (
      public.is_admin()
      or exists (
        select 1 from public.media m
        where m.object_key = storage.objects.name
          and m.status = 'published'
          and m.deleted_at is null
      )
    )
  );

-- Regular users can NEVER upload, overwrite, or delete media objects
create policy vv_storage_insert_admin on storage.objects
  for insert with check (bucket_id = 'visual-vibes-media' and public.is_admin());

create policy vv_storage_update_admin on storage.objects
  for update using (bucket_id = 'visual-vibes-media' and public.is_admin())
  with check (bucket_id = 'visual-vibes-media' and public.is_admin());

create policy vv_storage_delete_admin on storage.objects
  for delete using (bucket_id = 'visual-vibes-media' and public.is_admin());

