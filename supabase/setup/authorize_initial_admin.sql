-- Run in the Supabase Dashboard SQL Editor after creating the Auth user
-- and applying the portfolio schema migration. Replace NULL with the
-- intended user's UUID from Authentication > Users before running.
do $$
declare
  target_user_id uuid := null;
begin
  if target_user_id is null then
    raise exception 'Set target_user_id to the intended Auth user UUID before running this script.';
  end if;

  if not exists (select 1 from auth.users where id = target_user_id) then
    raise exception 'No Supabase Auth user exists with UUID %', target_user_id;
  end if;

  insert into public.admin_users(user_id)
  values (target_user_id)
  on conflict (user_id) do nothing;
end
$$;

select user_id from public.admin_users;
