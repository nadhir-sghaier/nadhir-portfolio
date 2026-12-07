-- Contact messaging hardening. Apply after 202612010001_portfolio_schema.sql.
-- This migration intentionally leaves existing message and Storage policies in
-- place except for the known legacy public INSERT policy. New RESTRICTIVE
-- guards constrain these resources even if an additional permissive policy is
-- present. The attachment bucket remains private.

do $$ begin
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'contact_messages'
      and c.relrowsecurity
  ) then
    raise exception 'RLS must be enabled on public.contact_messages before this migration';
  end if;
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage' and c.relname = 'objects'
      and c.relrowsecurity
  ) then
    raise exception 'RLS must be enabled on storage.objects before this migration';
  end if;
end $$;

alter table public.contact_messages
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists origin text not null default 'client',
  add column if not exists attachment_path text,
  add column if not exists attachment_name text,
  add column if not exists attachment_mime_type text,
  add column if not exists attachment_size bigint;

-- Add the origin constraint separately so the migration remains re-runnable.
do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.contact_messages'::regclass
      and conname = 'contact_messages_origin_check'
  ) then
    alter table public.contact_messages
      add constraint contact_messages_origin_check
      check (origin in ('client','admin')) not valid;
  end if;
end $$;
alter table public.contact_messages validate constraint contact_messages_origin_check;

-- Metadata is either entirely absent, or complete and within the private
-- bucket's supported types and 15 MiB limit. Legacy rows have all NULL values.
do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.contact_messages'::regclass
      and conname = 'contact_messages_attachment_metadata_check'
  ) then
    alter table public.contact_messages
      add constraint contact_messages_attachment_metadata_check check (
        (
          attachment_path is null
          and attachment_name is null
          and attachment_mime_type is null
          and attachment_size is null
        )
        or
        (
          attachment_path is not null
          and attachment_name is not null
          and attachment_mime_type is not null
          and attachment_size is not null
          and length(trim(attachment_name)) between 1 and 255
          and attachment_name !~ E'[/\\\\]'
          and attachment_mime_type in (
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'image/png',
            'image/jpeg'
          )
          and attachment_size between 1 and 15728640
          and attachment_path !~ '(^/|//|(^|/)\.\.(/|$))'
          and split_part(attachment_path, '/', 2) <> ''
          and (
            (attachment_mime_type = 'application/pdf' and lower(attachment_name) ~ '\.pdf$')
            or (attachment_mime_type = 'application/msword' and lower(attachment_name) ~ '\.doc$')
            or (attachment_mime_type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' and lower(attachment_name) ~ '\.docx$')
            or (attachment_mime_type = 'image/png' and lower(attachment_name) ~ '\.png$')
            or (attachment_mime_type = 'image/jpeg' and lower(attachment_name) ~ '\.jpe?g$')
          )
        )
      ) not valid;
  end if;
end $$;
alter table public.contact_messages validate constraint contact_messages_attachment_metadata_check;

-- SECURITY DEFINER functions are deliberately small, stable, and have an empty
-- search_path. They accept no caller-supplied identity; identity comes from
-- Supabase's signed auth.uid()/auth.jwt() claims.
create or replace function public.is_verified_contact_user()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and lower(u.email) = lower(coalesce((select auth.jwt()->>'email'), ''))
  );
$$;
alter function public.is_verified_contact_user() owner to postgres;
revoke all on function public.is_verified_contact_user() from public, anon, authenticated;
-- RLS restrictive guards are evaluated for anon as well. For anon this
-- function can only return false because auth.uid() is NULL.
grant execute on function public.is_verified_contact_user() to anon, authenticated;

-- Storage SELECT normally evaluates as the querying user. A direct subquery to
-- contact_messages would itself be filtered by messages_admin_read, hiding the
-- owner's row and denying legitimate owner access. This narrowly scoped helper
-- reads only the exact attachment path and bypasses that nested RLS check.
create or replace function public.can_access_contact_attachment(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select public.is_portfolio_admin()), false)
    or exists (
      select 1
      from public.contact_messages m
      where m.user_id = (select auth.uid())
        and m.attachment_path = object_name
        and m.origin = 'client'
    );
$$;
alter function public.can_access_contact_attachment(text) owner to postgres;
revoke all on function public.can_access_contact_attachment(text) from public, anon, authenticated;
grant execute on function public.can_access_contact_attachment(text) to anon, authenticated;

-- Insert authorization for a Storage object is also enforced restrictively,
-- so an overlapping permissive Storage policy cannot admit an unverified user
-- or a path outside that user's UUID folder.
create or replace function public.can_upload_contact_attachment(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null
    and not (select public.is_portfolio_admin())
    and split_part(object_name, '/', 1) = (select auth.uid())::text
    and split_part(object_name, '/', 2) <> ''
    and exists (
      select 1
      from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
        and lower(u.email) = lower(coalesce((select auth.jwt()->>'email'), ''))
    );
$$;
alter function public.can_upload_contact_attachment(text) owner to postgres;
revoke all on function public.can_upload_contact_attachment(text) from public, anon, authenticated;
grant execute on function public.can_upload_contact_attachment(text) to anon, authenticated;

-- Confirm a client message points to an already uploaded Storage object in
-- this client's folder, and that the server-recorded system metadata matches
-- the message metadata. Supabase Storage stores these system fields in
-- storage.objects.metadata as "size" and "mimetype". This validates Storage's
-- recorded metadata, not the file's binary contents or true file format.
create or replace function public.contact_attachment_matches(
  owner_id uuid,
  object_name text,
  declared_mime text,
  declared_size bigint
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select auth.uid()) is not null
    and owner_id = (select auth.uid())
    and not (select public.is_portfolio_admin())
    and split_part(object_name, '/', 1) = (select auth.uid())::text
    and exists (
      select 1
      from storage.objects o
      where o.bucket_id = 'contact-attachments'
        and o.name = object_name
        and o.metadata->>'mimetype' = declared_mime
        and case
          when coalesce(o.metadata->>'size', '') ~ '^[0-9]+$'
          then coalesce(o.metadata->>'size', '')::bigint = declared_size
          else false
        end
    ),
    false
  );
$$;
alter function public.contact_attachment_matches(uuid, text, text, bigint) owner to postgres;
revoke all on function public.contact_attachment_matches(uuid, text, text, bigint)
  from public, anon, authenticated;
-- The restrictive INSERT guard also runs for anon; the function is safe there
-- because it returns false whenever auth.uid() is NULL.
grant execute on function public.contact_attachment_matches(uuid, text, text, bigint)
  to anon, authenticated;

-- These functions must be owned by the trusted migration role (normally
-- postgres in Supabase) so SECURITY DEFINER bypasses table RLS. No dynamic SQL
-- is used; all object/table/function names are schema-qualified.

-- Remove only the known legacy public INSERT policy. Keep the allowlist-backed
-- admin SELECT/UPDATE/DELETE policies from the base migration intact.
drop policy if exists messages_public_insert on public.contact_messages;
drop policy if exists messages_client_insert on public.contact_messages;
drop policy if exists messages_admin_insert on public.contact_messages;
drop policy if exists contact_messages_insert_guard on public.contact_messages;
drop policy if exists contact_messages_select_guard on public.contact_messages;
drop policy if exists contact_messages_update_guard on public.contact_messages;
drop policy if exists contact_messages_delete_guard on public.contact_messages;

create policy messages_client_insert on public.contact_messages
  for insert to authenticated
  with check (
    not (select public.is_portfolio_admin())
    and (select public.is_verified_contact_user())
    and user_id = (select auth.uid())
    and origin = 'client'
    and status = 'unread'
    and lower(email) = lower((select auth.jwt()->>'email'))
    and length(trim(name)) between 1 and 100
    and length(trim(content)) between 10 and 5000
    and (
      attachment_path is null
      or (
        attachment_name is not null
        and attachment_mime_type is not null
        and attachment_size is not null
        and (select public.contact_attachment_matches(
          user_id,
          attachment_path,
          attachment_mime_type,
          attachment_size
        ))
      )
    )
  );

create policy messages_admin_insert on public.contact_messages
  for insert to authenticated
  with check (
    (select public.is_portfolio_admin())
    and origin = 'admin'
    and user_id = (select auth.uid())
    and attachment_path is null
    and attachment_name is null
    and attachment_mime_type is null
    and attachment_size is null
  );

-- Restrictive guards prevent any other permissive policies from widening
-- message access. They do not replace/delete the existing admin policies.
create policy contact_messages_insert_guard on public.contact_messages
  as restrictive for insert to public
  with check (
    (
      (select public.is_portfolio_admin())
      and origin = 'admin'
      and user_id = (select auth.uid())
      and attachment_path is null
      and attachment_name is null
      and attachment_mime_type is null
      and attachment_size is null
    )
    or
    (
      not (select public.is_portfolio_admin())
      and (select public.is_verified_contact_user())
      and user_id = (select auth.uid())
      and origin = 'client'
      and status = 'unread'
      and lower(email) = lower((select auth.jwt()->>'email'))
      and length(trim(name)) between 1 and 100
      and length(trim(content)) between 10 and 5000
      and (
        attachment_path is null
        or (
          attachment_name is not null
          and attachment_mime_type is not null
          and attachment_size is not null
          and (select public.contact_attachment_matches(
            user_id,
            attachment_path,
            attachment_mime_type,
            attachment_size
          ))
        )
      )
    )
  );
create policy contact_messages_select_guard on public.contact_messages
  as restrictive for select to public
  using ((select public.is_portfolio_admin()));
create policy contact_messages_update_guard on public.contact_messages
  as restrictive for update to public
  using ((select public.is_portfolio_admin()))
  with check ((select public.is_portfolio_admin()));
create policy contact_messages_delete_guard on public.contact_messages
  as restrictive for delete to public
  using ((select public.is_portfolio_admin()));

-- Dedicated private bucket: 15 MiB maximum and the exact accepted MIME list.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'contact-attachments', 'contact-attachments', false, 15728640,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/png',
    'image/jpeg'
  ]
)
on conflict (id) do update
  set name = excluded.name,
      public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists contact_attachment_owner_insert on storage.objects;
drop policy if exists contact_attachment_owner_read on storage.objects;
drop policy if exists contact_attachment_owner_delete on storage.objects;
drop policy if exists contact_attachment_insert_guard on storage.objects;
drop policy if exists contact_attachment_select_guard on storage.objects;
drop policy if exists contact_attachment_update_guard on storage.objects;
drop policy if exists contact_attachment_delete_guard on storage.objects;

-- Permissive policies grant the intended operations. There is deliberately no
-- administrator DELETE policy: the existing dashboard does not delete or
-- replace message attachments through Storage.
create policy contact_attachment_owner_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'contact-attachments'
    and (select public.can_upload_contact_attachment(name))
  );
create policy contact_attachment_owner_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'contact-attachments'
    and (select public.can_access_contact_attachment(name))
  );
create policy contact_attachment_owner_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'contact-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Restrictive guards confine every role/command to this bucket. Existing
-- policies for portfolio-assets or other buckets remain untouched and cannot
-- accidentally broaden contact attachment access.
create policy contact_attachment_insert_guard on storage.objects
  as restrictive for insert to public
  with check (
    bucket_id <> 'contact-attachments'
    or (select public.can_upload_contact_attachment(name))
  );
create policy contact_attachment_select_guard on storage.objects
  as restrictive for select to public
  using (
    bucket_id <> 'contact-attachments'
    or (select public.can_access_contact_attachment(name))
  );
create policy contact_attachment_update_guard on storage.objects
  as restrictive for update to public
  using (bucket_id <> 'contact-attachments')
  with check (bucket_id <> 'contact-attachments');
create policy contact_attachment_delete_guard on storage.objects
  as restrictive for delete to public
  using (
    bucket_id <> 'contact-attachments'
    or (storage.foldername(name))[1] = (select auth.uid())::text
  );

grant insert on public.contact_messages to authenticated;
