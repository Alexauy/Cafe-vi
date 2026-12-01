create table public.user_daily_task_completions (
  user_id uuid not null references public.profiles (id) on delete cascade,
  activity_date date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, activity_date)
);

create index user_daily_task_completions_date_user_idx
  on public.user_daily_task_completions (activity_date, user_id);

alter table public.user_daily_task_completions enable row level security;
revoke all on public.user_daily_task_completions from public, anon, authenticated;

create function public.record_completed_task_day()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  completed_at timestamptz;
begin
  if new.status <> 'completed' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'completed' then
    return new;
  end if;

  completed_at := new.ends_at;

  insert into public.user_daily_task_completions (user_id, activity_date)
  values (new.user_id, (completed_at at time zone 'America/Los_Angeles')::date)
  on conflict (user_id, activity_date) do nothing;

  return new;
end;
$$;

revoke all on function public.record_completed_task_day() from public, anon, authenticated;

create trigger work_sessions_record_completed_task_day
  after insert or update of status on public.work_sessions
  for each row execute function public.record_completed_task_day();

insert into public.user_daily_task_completions (user_id, activity_date)
select
  session.user_id,
  (session.ends_at at time zone 'America/Los_Angeles')::date
from public.work_sessions as session
where session.status = 'completed'
on conflict (user_id, activity_date) do nothing;

create function public.get_monthly_task_leaderboard()
returns table (
  leaderboard_rank integer,
  username text,
  avatar_id text,
  daily_task_streak integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  return query
  with recursive
  pacific_today as (
    select (statement_timestamp() at time zone 'America/Los_Angeles')::date as activity_date
  ),
  month_users as (
    select daily.user_id, count(*)::integer as completed_days
    from public.user_daily_task_completions as daily
    cross join pacific_today as today
    where daily.activity_date >= date_trunc('month', today.activity_date)::date
      and daily.activity_date <= today.activity_date
    group by daily.user_id
  ),
  latest_days as (
    select monthly.user_id, latest.activity_date
    from month_users as monthly
    cross join pacific_today as today
    cross join lateral (
      select daily.activity_date
      from public.user_daily_task_completions as daily
      where daily.user_id = monthly.user_id
        and daily.activity_date <= today.activity_date
      order by daily.activity_date desc
      limit 1
    ) as latest
  ),
  streak_walk(user_id, activity_date, streak_days) as (
    select latest.user_id, latest.activity_date, 1
    from latest_days as latest
    cross join pacific_today as today
    where latest.activity_date >= today.activity_date - 1

    union all

    select streak.user_id, prior.activity_date, streak.streak_days + 1
    from streak_walk as streak
    join public.user_daily_task_completions as prior
      on prior.user_id = streak.user_id
     and prior.activity_date = streak.activity_date - 1
  ),
  streak_totals as (
    select streak.user_id, max(streak.streak_days)::integer as streak_days
    from streak_walk as streak
    group by streak.user_id
  ),
  ranked as (
    select
      row_number() over (
        order by coalesce(streak.streak_days, 0) desc,
                 monthly.completed_days desc,
                 profile.username asc,
                 profile.id asc
      )::integer as rank,
      profile.username,
      profile.avatar_id,
      coalesce(streak.streak_days, 0)::integer as streak_days
    from month_users as monthly
    join public.profiles as profile on profile.id = monthly.user_id
    left join streak_totals as streak on streak.user_id = monthly.user_id
  )
  select ranked.rank, ranked.username, ranked.avatar_id, ranked.streak_days
  from ranked
  order by ranked.rank
  limit 10;
end;
$$;

revoke all on function public.get_monthly_task_leaderboard() from public, anon;
grant execute on function public.get_monthly_task_leaderboard() to authenticated;
