-- スポミル チーム機能（2026-12-03）
-- 設計書: docs/superpowers/specs/2026-12-03-team-admin-design.md
-- Supabase の SQL エディタで実行する。何度実行しても壊れないよう if not exists / or replace を使う。
--
-- 4つの表はすべて RLS を有効にし、ポリシーは作らない。
-- 公開キー（anon）と会員のログイン（authenticated）からは読み書きできず、
-- Cloudflare Functions が使う service_role だけが通る。

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  join_code text not null unique check (join_code ~ '^[A-Z0-9]{8}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.team_staff (
  id uuid primary key default gen_random_uuid(),
  login_id text not null unique check (login_id ~ '^[a-z0-9_-]{4,32}$'),
  password_hash text not null,
  display_name text not null check (char_length(display_name) between 1 and 50),
  role text not null check (role in ('coach', 'dietitian')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table if not exists public.team_staff_teams (
  staff_id uuid not null references public.team_staff(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  primary key (staff_id, team_id)
);

create table if not exists public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create index if not exists team_members_user_id_idx on public.team_members (user_id);
create index if not exists team_staff_teams_team_id_idx on public.team_staff_teams (team_id);

alter table public.teams enable row level security;
alter table public.team_staff enable row level security;
alter table public.team_staff_teams enable row level security;
alter table public.team_members enable row level security;

revoke all on table public.teams, public.team_staff, public.team_staff_teams, public.team_members
  from anon, authenticated;

-- 担当者を作る（パスワードは bcrypt で保存）
create or replace function public.team_staff_create(
  p_login_id text, p_display_name text, p_role text, p_password text
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
begin
  if p_password is null or char_length(p_password) < 12 then
    raise exception 'password must be at least 12 characters';
  end if;
  insert into public.team_staff (login_id, password_hash, display_name, role)
  values (lower(p_login_id), extensions.crypt(p_password, extensions.gen_salt('bf', 10)), p_display_name, p_role)
  returning id into v_id;
  return v_id;
end;
$$;

-- ログインの照合（有効な担当者だけ。成功したら last_login_at を更新）
create or replace function public.team_staff_verify(p_login_id text, p_password text)
returns table (staff_id uuid, staff_display_name text, staff_role text)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  return query
  with hit as (
    update public.team_staff as s
       set last_login_at = now()
     where s.login_id = lower(p_login_id)
       and s.is_active
       and s.password_hash = extensions.crypt(p_password, s.password_hash)
    returning s.id, s.display_name, s.role
  )
  select hit.id, hit.display_name, hit.role from hit;
end;
$$;

-- パスワードの再発行
create or replace function public.team_staff_set_password(p_staff_id uuid, p_password text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_password is null or char_length(p_password) < 12 then
    raise exception 'password must be at least 12 characters';
  end if;
  update public.team_staff
     set password_hash = extensions.crypt(p_password, extensions.gen_salt('bf', 10))
   where id = p_staff_id;
end;
$$;

-- チーム画面に出してよい選手か（チームに参加していて、今アプリを使える状態）
-- アプリを使える状態 = profiles.subscription_status が active か trialing で、削除予定日を過ぎていない
-- （/api/check-subscription の判定に合わせる。支払いが止まった選手は自動で見えなくなる）
create or replace function public.team_member_visible(p_team_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.team_members tm
      join public.profiles p on p.id = tm.user_id
     where tm.team_id = p_team_id
       and tm.user_id = p_user_id
       and p.subscription_status in ('active', 'trialing')
       and not (coalesce(p.pending_deletion, false)
                and p.scheduled_deletion_at is not null
                and p.scheduled_deletion_at <= now())
  );
$$;

-- チームの選手一覧（名前・ふりがな・最後の食事記録日・最後の体組成記録日）を1回で返す
create or replace function public.team_member_summary(p_team_id uuid)
returns table (
  member_id uuid, full_name text, furigana text, joined_at timestamptz,
  last_meal_date text, last_body_date text
)
language sql
stable
security definer
set search_path = public
as $$
  select tm.user_id,
         coalesce(u.raw_user_meta_data ->> 'full_name', ''),
         coalesce(u.raw_user_meta_data ->> 'furigana', ''),
         tm.joined_at,
         (select max(m.meal_date)::text from public.meal_records m where m.user_id = tm.user_id),
         (select max(b.date)::text from public.body_records b where b.user_id = tm.user_id)
    from public.team_members tm
    join auth.users u on u.id = tm.user_id
   where tm.team_id = p_team_id
     and public.team_member_visible(tm.team_id, tm.user_id)
   order by 2, 1;
$$;

revoke all on function public.team_staff_create(text, text, text, text) from public, anon, authenticated;
revoke all on function public.team_staff_verify(text, text) from public, anon, authenticated;
revoke all on function public.team_staff_set_password(uuid, text) from public, anon, authenticated;
revoke all on function public.team_member_summary(uuid) from public, anon, authenticated;
revoke all on function public.team_member_visible(uuid, uuid) from public, anon, authenticated;

grant execute on function public.team_staff_create(text, text, text, text) to service_role;
grant execute on function public.team_staff_verify(text, text) to service_role;
grant execute on function public.team_staff_set_password(uuid, text) to service_role;
grant execute on function public.team_member_summary(uuid) to service_role;
grant execute on function public.team_member_visible(uuid, uuid) to service_role;

notify pgrst, 'reload schema';

-- 2026-12-03 追記: ログインIDは3文字から使えるようにする（本部が短いIDを使うため。本番で実行済み）
-- 管理画面からの発行（/api/admin/team-staff）は今までどおり4文字以上。
alter table public.team_staff drop constraint if exists team_staff_login_id_check;
alter table public.team_staff add constraint team_staff_login_id_check check (login_id ~ '^[a-z0-9_-]{3,32}$');
