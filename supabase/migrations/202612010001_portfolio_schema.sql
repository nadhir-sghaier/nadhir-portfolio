-- Portfolio schema v1. Apply with Supabase CLI (`supabase db push`) or SQL Editor.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists admin_users_single_admin_idx on public.admin_users ((true));
alter table public.admin_users enable row level security;
drop policy if exists admin_users_read_self on public.admin_users;
create policy admin_users_read_self on public.admin_users for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.is_portfolio_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users where user_id = (select auth.uid()));
$$;
revoke all on function public.is_portfolio_admin() from public;
grant execute on function public.is_portfolio_admin() to anon, authenticated;

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 180),
  notes text not null default '',
  asset_type text not null check (asset_type in ('profile_image','project_image','experience_logo','education_logo','certification_image','cv','other')),
  bucket_id text not null default 'portfolio-assets' check (bucket_id = 'portfolio-assets'),
  storage_path text not null unique,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 15728640),
  alt_en text not null default '', alt_fr text not null default '',
  status text not null default 'draft' check (status in ('draft','published','archived')),
  is_public boolean not null default false,
  display_order integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint public_media_consistency check (not is_public or status = 'published')
);

create table if not exists public.profile (
  id uuid primary key default gen_random_uuid(),
  singleton boolean not null default true unique check (singleton),
  name text not null default '', headline_en text not null default '', headline_fr text not null default '',
  bio_en text not null default '', bio_fr text not null default '', location_en text not null default '', location_fr text not null default '',
  avatar_media_id uuid references public.media_assets(id) on delete set null,
  cv_media_id uuid references public.media_assets(id) on delete set null,
  status text not null default 'draft' check (status in ('draft','published')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.skill_categories (
  id uuid primary key default gen_random_uuid(), slug text not null unique check (slug in ('frontend','backend','mobile','database','tools','other')),
  name_en text not null, name_fr text not null,
  status text not null default 'active' check (status in ('active','inactive')),
  display_order integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
insert into public.skill_categories(slug,name_en,name_fr,display_order) values
 ('frontend','Frontend','Frontend',1),('backend','Backend','Backend',2),('mobile','Mobile','Mobile',3),
 ('database','Database','Base de données',4),('tools','Tools','Outils',5),('other','Other','Autre',6)
on conflict (slug) do nothing;

create table if not exists public.skills (
  id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 100),
  category_id uuid not null references public.skill_categories(id) on delete restrict,
  category text not null default 'other' check(category in ('frontend','backend','mobile','database','tools','other')),
  description_en text not null default '', description_fr text not null default '', icon text not null default '',
  level smallint not null default 0 check(level between 0 and 100), featured boolean not null default false,
  status text not null default 'inactive' check(status in ('active','inactive')), display_order integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(), slug text not null unique check(slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title_en text not null check(length(trim(title_en)) between 1 and 180), title_fr text not null check(length(trim(title_fr)) between 1 and 180),
  description_en text not null default '', description_fr text not null default '',
  category_en text not null default '', category_fr text not null default '',
  technologies text[] not null default '{}', github_url text not null default '', demo_url text not null default '',
  image_media_id uuid references public.media_assets(id) on delete set null,
  featured boolean not null default false, status text not null default 'draft' check(status in ('draft','published')),
  display_order integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint projects_technology_limit check(cardinality(technologies) <= 30)
);

create table if not exists public.experiences (
  id uuid primary key default gen_random_uuid(), company text not null check(length(trim(company)) between 1 and 180),
  position_en text not null default '', position_fr text not null default '', description_en text not null default '', description_fr text not null default '',
  location text not null default '', employment_type text not null default 'full-time' check(employment_type in ('full-time','part-time','internship','freelance')),
  start_date date not null, end_date date, current boolean not null default false,
  logo_media_id uuid references public.media_assets(id) on delete set null, technologies text[] not null default '{}',
  status text not null default 'inactive' check(status in ('active','inactive')), display_order integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint experience_dates check(end_date is null or end_date >= start_date),
  constraint current_role_has_no_end check(not current or end_date is null)
);

create table if not exists public.education (
  id uuid primary key default gen_random_uuid(), institution text not null check(length(trim(institution)) between 1 and 180),
  degree_en text not null default '', degree_fr text not null default '', field_en text not null default '', field_fr text not null default '',
  description_en text not null default '', description_fr text not null default '', location text not null default '',
  start_date date not null, end_date date, current boolean not null default false,
  logo_media_id uuid references public.media_assets(id) on delete set null,
  status text not null default 'inactive' check(status in ('active','inactive')), display_order integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint education_dates check(end_date is null or end_date >= start_date),
  constraint current_education_has_no_end check(not current or end_date is null)
);

create table if not exists public.certifications (
  id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 180),
  organization text not null check(length(trim(organization)) between 1 and 180), credential_id text not null default '', credential_url text not null default '',
  issue_date date not null, expiration_date date, does_not_expire boolean not null default false,
  description_en text not null default '', description_fr text not null default '',
  image_media_id uuid references public.media_assets(id) on delete set null,
  status text not null default 'inactive' check(status in ('active','inactive')), display_order integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint certification_expiration check(does_not_expire or expiration_date is null or expiration_date >= issue_date)
);

create table if not exists public.social_links (
  id uuid primary key default gen_random_uuid(), platform text not null check(length(trim(platform)) between 1 and 60),
  label_en text not null default '', label_fr text not null default '', url text not null check(url ~ '^https?://'),
  status text not null default 'inactive' check(status in ('active','inactive')), display_order integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.contact_settings (
  id uuid primary key default gen_random_uuid(), singleton boolean not null default true unique check(singleton),
  public_email text not null default '', phone text not null default '', location_en text not null default '', location_fr text not null default '',
  website_url text not null default '', github_url text not null default '', linkedin_url text not null default '', other_links jsonb not null default '[]'::jsonb,
  status text not null default 'inactive' check(status in ('active','inactive')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 100),
  email text not null check(length(email) between 3 and 254 and email ~* '^[^@ ]+@[^@ ]+\.[^@ ]+$'),
  subject text not null default '' check(length(subject) <= 200), content text not null check(length(trim(content)) between 10 and 5000),
  status text not null default 'unread' check(status in ('unread','read','replied','archived')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.site_settings (
  id uuid primary key default gen_random_uuid(), setting_key text not null unique check(setting_key ~ '^[a-z][a-z0-9_.-]+$'),
  value jsonb not null default '{}'::jsonb, is_public boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create index if not exists skills_public_order_idx on public.skills(status,display_order);
create index if not exists projects_public_order_idx on public.projects(status,display_order);
create index if not exists experiences_public_order_idx on public.experiences(status,display_order,start_date desc);
create index if not exists education_public_order_idx on public.education(status,display_order,start_date desc);
create index if not exists certifications_public_order_idx on public.certifications(status,display_order,issue_date desc);
create index if not exists social_links_public_order_idx on public.social_links(status,display_order);
create index if not exists messages_status_created_idx on public.contact_messages(status,created_at desc);
create index if not exists media_public_status_idx on public.media_assets(is_public,status);
create index if not exists profile_avatar_media_idx on public.profile(avatar_media_id);
create index if not exists profile_cv_media_idx on public.profile(cv_media_id);
create index if not exists skills_category_fk_idx on public.skills(category_id);
create index if not exists projects_image_media_fk_idx on public.projects(image_media_id);
create index if not exists experiences_logo_media_fk_idx on public.experiences(logo_media_id);
create index if not exists education_logo_media_fk_idx on public.education(logo_media_id);
create index if not exists certifications_image_media_fk_idx on public.certifications(image_media_id);

do $$ declare t text; begin
  foreach t in array array['admin_users','media_assets','profile','skill_categories','skills','projects','experiences','education','certifications','social_links','contact_settings','contact_messages','site_settings'] loop
    execute format('drop trigger if exists set_updated_at on public.%I',t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()',t);
  end loop;
end $$;

alter table public.media_assets enable row level security;
alter table public.profile enable row level security;
alter table public.skill_categories enable row level security;
alter table public.skills enable row level security;
alter table public.projects enable row level security;
alter table public.experiences enable row level security;
alter table public.education enable row level security;
alter table public.certifications enable row level security;
alter table public.social_links enable row level security;
alter table public.contact_settings enable row level security;
alter table public.contact_messages enable row level security;
alter table public.site_settings enable row level security;

drop policy if exists media_public_read on public.media_assets;
create policy media_public_read on public.media_assets for select to anon,authenticated using (status='published' and is_public);
drop policy if exists media_admin_all on public.media_assets;
create policy media_admin_all on public.media_assets for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists profile_public_read on public.profile;
create policy profile_public_read on public.profile for select to anon,authenticated using (status='published');
drop policy if exists profile_admin_all on public.profile;
create policy profile_admin_all on public.profile for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists skill_categories_public_read on public.skill_categories;
create policy skill_categories_public_read on public.skill_categories for select to anon,authenticated using (status='active');
drop policy if exists skill_categories_admin_all on public.skill_categories;
create policy skill_categories_admin_all on public.skill_categories for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists skills_public_read on public.skills;
create policy skills_public_read on public.skills for select to anon,authenticated using (status='active' and exists (select 1 from public.skill_categories c where c.id=skills.category_id and c.status='active'));
drop policy if exists skills_admin_all on public.skills;
create policy skills_admin_all on public.skills for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists projects_public_read on public.projects;
create policy projects_public_read on public.projects for select to anon,authenticated using (status='published');
drop policy if exists projects_admin_all on public.projects;
create policy projects_admin_all on public.projects for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists experiences_public_read on public.experiences;
create policy experiences_public_read on public.experiences for select to anon,authenticated using (status='active');
drop policy if exists experiences_admin_all on public.experiences;
create policy experiences_admin_all on public.experiences for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists education_public_read on public.education;
create policy education_public_read on public.education for select to anon,authenticated using (status='active');
drop policy if exists education_admin_all on public.education;
create policy education_admin_all on public.education for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists certifications_public_read on public.certifications;
create policy certifications_public_read on public.certifications for select to anon,authenticated using (status='active');
drop policy if exists certifications_admin_all on public.certifications;
create policy certifications_admin_all on public.certifications for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists social_links_public_read on public.social_links;
create policy social_links_public_read on public.social_links for select to anon,authenticated using (status='active');
drop policy if exists social_links_admin_all on public.social_links;
create policy social_links_admin_all on public.social_links for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists contact_settings_public_read on public.contact_settings;
create policy contact_settings_public_read on public.contact_settings for select to anon,authenticated using (status='active');
drop policy if exists contact_settings_admin_all on public.contact_settings;
create policy contact_settings_admin_all on public.contact_settings for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists messages_public_insert on public.contact_messages;
create policy messages_public_insert on public.contact_messages for insert to anon,authenticated with check (status = 'unread' and length(trim(name)) between 1 and 100 and length(trim(content)) between 10 and 5000);
drop policy if exists messages_admin_read on public.contact_messages;
create policy messages_admin_read on public.contact_messages for select to authenticated using ((select public.is_portfolio_admin()));
drop policy if exists messages_admin_update on public.contact_messages;
create policy messages_admin_update on public.contact_messages for update to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));
drop policy if exists messages_admin_delete on public.contact_messages;
create policy messages_admin_delete on public.contact_messages for delete to authenticated using ((select public.is_portfolio_admin()));
drop policy if exists site_settings_public_read on public.site_settings;
create policy site_settings_public_read on public.site_settings for select to anon,authenticated using (is_public);
drop policy if exists site_settings_admin_all on public.site_settings;
create policy site_settings_admin_all on public.site_settings for all to authenticated using ((select public.is_portfolio_admin())) with check ((select public.is_portfolio_admin()));

grant select on public.media_assets,public.profile,public.skill_categories,public.skills,public.projects,public.experiences,public.education,public.certifications,public.social_links,public.contact_settings,public.site_settings to anon,authenticated;
grant insert on public.contact_messages to anon,authenticated;
grant select,insert,update,delete on public.admin_users,public.media_assets,public.profile,public.skill_categories,public.skills,public.projects,public.experiences,public.education,public.certifications,public.social_links,public.contact_settings,public.contact_messages,public.site_settings to authenticated;
grant usage,select on all sequences in schema public to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('portfolio-assets','portfolio-assets',false,15728640,array['image/jpeg','image/png','image/webp','image/avif','application/pdf'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists portfolio_asset_read_published on storage.objects;
create policy portfolio_asset_read_published on storage.objects for select to anon,authenticated using (
  bucket_id='portfolio-assets' and exists (
    select 1 from public.media_assets m where m.bucket_id=storage.objects.bucket_id and m.storage_path=storage.objects.name and m.is_public and m.status='published'
  )
);
drop policy if exists portfolio_asset_admin_insert on storage.objects;
create policy portfolio_asset_admin_insert on storage.objects for insert to authenticated with check (bucket_id='portfolio-assets' and (select public.is_portfolio_admin()));
drop policy if exists portfolio_asset_admin_update on storage.objects;
create policy portfolio_asset_admin_update on storage.objects for update to authenticated using (bucket_id='portfolio-assets' and (select public.is_portfolio_admin())) with check (bucket_id='portfolio-assets' and (select public.is_portfolio_admin()));
drop policy if exists portfolio_asset_admin_delete on storage.objects;
create policy portfolio_asset_admin_delete on storage.objects for delete to authenticated using (bucket_id='portfolio-assets' and (select public.is_portfolio_admin()));
