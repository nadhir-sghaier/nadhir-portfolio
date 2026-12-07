-- Read-only pre- and post-migration review queries. Run in Supabase SQL Editor
-- against the intended project. Inspect every returned policy; do not apply
-- the migration if an unrecognized policy grants broader access than intended.

-- 1. Inventory every policy that can affect message or Storage access.
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where (schemaname = 'public' and tablename = 'contact_messages')
   or (schemaname = 'storage' and tablename = 'objects')
order by schemaname, tablename, policyname;

-- 2. Confirm message-table RLS is enabled and not forced unexpectedly.
select n.nspname as schema_name, c.relname as table_name,
       c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where (n.nspname, c.relname) in (('public','contact_messages'),('storage','objects'));

-- 3. Inspect required message columns and check constraints.
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'contact_messages'
order by ordinal_position;

-- Report whether all columns introduced by the contact migration are present.
-- A partial set means the schema is incomplete and should be reviewed.
with required(column_name) as (
  values ('user_id'), ('origin'), ('attachment_path'), ('attachment_name'),
         ('attachment_mime_type'), ('attachment_size')
), present as (
  select c.column_name
  from information_schema.columns c
  join required r using (column_name)
  where c.table_schema = 'public' and c.table_name = 'contact_messages'
)
select case
         when (select count(*) from present) = (select count(*) from required)
           then 'APPLIED: all contact migration columns are present'
         when (select count(*) from present) = 0
           then 'UNAPPLIED: no contact migration columns are present'
         else 'INCOMPLETE: only some contact migration columns are present'
       end as contact_migration_status,
       array(
         select r.column_name from required r
         where not exists (select 1 from present p where p.column_name = r.column_name)
         order by r.column_name
       ) as missing_columns;

select conname, pg_get_constraintdef(oid) as definition, convalidated
from pg_constraint
where conrelid = 'public.contact_messages'::regclass
order by conname;

-- 4. Confirm the attachment bucket is private and has the expected restrictions.
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id in ('contact-attachments','portfolio-assets');

-- After uploading a staging test file through the app's Storage API, confirm
-- Storage records the system size and mimetype keys used by the helper. This
-- inspects metadata only and does not validate file bytes.
select name, metadata->>'mimetype' as storage_mimetype,
       metadata->>'size' as storage_size
from storage.objects
where bucket_id = 'contact-attachments'
order by created_at desc
limit 10;

-- 5. Inspect SECURITY DEFINER function owner, fixed search_path, and execution
-- grants. These functions must be owned by the trusted Supabase migration role.
select p.oid::regprocedure as function_name,
       pg_get_userbyid(p.proowner) as function_owner,
       p.prosecdef as security_definer,
       p.proconfig as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'is_portfolio_admin',
    'is_verified_contact_user',
    'can_access_contact_attachment',
    'can_upload_contact_attachment',
    'contact_attachment_matches'
  )
order by p.proname;

-- 6. Verify legacy public INSERT policy is gone and intended policies exist.
select policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public' and tablename = 'contact_messages'
order by policyname;
select policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
  and policyname like 'contact_attachment_%'
order by policyname;

-- 7. Inspect rows for invalid attachment metadata only when every required
-- column exists. The column references live inside dynamic SELECT text, so
-- they are not planned or executed on a pre-migration schema. This is read-only.
do $$
declare
  missing_columns text[];
  invalid_row record;
  invalid_count integer := 0;
begin
  select array_agg(r.column_name order by r.column_name)
    into missing_columns
  from (values
    ('user_id'), ('origin'), ('attachment_path'), ('attachment_name'),
    ('attachment_mime_type'), ('attachment_size')
  ) as r(column_name)
  where not exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'contact_messages'
      and c.column_name = r.column_name
  );

  if coalesce(cardinality(missing_columns), 0) > 0 then
    raise notice 'Contact migration appears unapplied or incomplete; skipping attachment-row audit. Missing columns: %', missing_columns;
    return;
  end if;

  raise notice 'Contact migration columns are present; checking attachment metadata rows.';
  for invalid_row in execute $audit$
    select id, user_id, origin, attachment_path, attachment_name,
           attachment_mime_type, attachment_size
    from public.contact_messages
    where not (
      (attachment_path is null and attachment_name is null
       and attachment_mime_type is null and attachment_size is null)
      or
      (attachment_path is not null and attachment_name is not null
       and attachment_mime_type is not null and attachment_size is not null
       and attachment_size between 1 and 15728640)
    )
  $audit$ loop
    invalid_count := invalid_count + 1;
    raise notice 'Invalid attachment metadata row: %', to_jsonb(invalid_row);
  end loop;

  if invalid_count = 0 then
    raise notice 'No invalid attachment metadata rows found.';
  end if;
end $$;
