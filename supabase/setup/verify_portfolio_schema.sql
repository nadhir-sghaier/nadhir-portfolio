-- Run after 202612010001_portfolio_schema.sql and before provisioning admin_users.
do $$
declare
  missing_tables text;
  missing_rls text;
  missing_admin_policies text;
  expected_tables text[] := array[
    'admin_users','media_assets','profile','skill_categories','skills','projects',
    'experiences','education','certifications','social_links','contact_settings',
    'contact_messages','site_settings'
  ];
begin
  select string_agg(t, ', ' order by t) into missing_tables
  from unnest(expected_tables) as expected(t)
  where to_regclass(format('public.%I', t)) is null;
  if missing_tables is not null then
    raise exception 'Portfolio tables are missing: %', missing_tables;
  end if;

  select string_agg(expected.t, ', ' order by expected.t) into missing_rls
  from unnest(expected_tables) as expected(t)
  join pg_namespace n on n.nspname = 'public'
  left join pg_class c on c.relnamespace = n.oid and c.relname = expected.t
  where c.oid is null or not c.relrowsecurity;
  if missing_rls is not null then
    raise exception 'RLS is not enabled for: %', missing_rls;
  end if;

  if to_regprocedure('public.is_portfolio_admin()') is null then
    raise exception 'public.is_portfolio_admin() is missing';
  end if;

  with expected(table_name, policy_name) as (values
    ('admin_users','admin_users_read_self'),
    ('media_assets','media_admin_all'), ('profile','profile_admin_all'),
    ('skill_categories','skill_categories_admin_all'), ('skills','skills_admin_all'),
    ('projects','projects_admin_all'), ('experiences','experiences_admin_all'),
    ('education','education_admin_all'), ('certifications','certifications_admin_all'),
    ('social_links','social_links_admin_all'), ('contact_settings','contact_settings_admin_all'),
    ('site_settings','site_settings_admin_all'),
    ('contact_messages','messages_admin_read'), ('contact_messages','messages_admin_update'),
    ('contact_messages','messages_admin_delete'), ('contact_messages','messages_admin_insert'),
    ('contact_messages','messages_client_insert')
  )
  select string_agg(expected.table_name || '.' || expected.policy_name, ', ' order by expected.table_name, expected.policy_name)
    into missing_admin_policies
  from expected
  where not exists (
    select 1 from pg_policies p
    where p.schemaname = 'public'
      and p.tablename = expected.table_name
      and p.policyname = expected.policy_name
  );
  if missing_admin_policies is not null then
    raise exception 'Required administrator policies are missing: %', missing_admin_policies;
  end if;

  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='portfolio_asset_admin_insert')
     or not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='portfolio_asset_admin_update')
     or not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='portfolio_asset_admin_delete') then
    raise exception 'Required administrator Storage policies are missing';
  end if;
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='storage' and c.relname='objects' and c.relrowsecurity
  ) then
    raise exception 'RLS is not enabled for storage.objects';
  end if;
end
$$;

select 'Portfolio schema, RLS, administrator authorization, and Storage policies are present.' as result;
