-- Create a profiles row for every new auth user.
-- SECURITY DEFINER because the inserting role (supabase_auth_admin) has no rights on public.profiles;
-- search_path is empty so every reference must be schema-qualified (no search_path hijacking).

create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, role, games_quota)
  values (new.id, 'user'::public.user_role, 1500)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();
