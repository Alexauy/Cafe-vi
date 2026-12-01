create or replace function public.update_work_session(p_task_name text, p_duration_minutes smallint)
returns public.work_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  current_seat public.seats%rowtype;
  updated_session public.work_sessions%rowtype;
  operation_time timestamptz := clock_timestamp();
begin
  if current_user_id is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  if p_task_name is null or char_length(btrim(p_task_name)) not between 1 and 80 then
    raise exception using errcode = '22023', message = 'invalid_task_name';
  end if;

  if p_duration_minutes is null or p_duration_minutes not between 1 and 1440 then
    raise exception using errcode = '22023', message = 'invalid_session_duration';
  end if;

  select * into current_seat
  from public.seats
  where occupant_id = current_user_id and state = 'occupied'
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'seat_required';
  end if;

  update public.work_sessions
  set status = 'completed', finished_at = ends_at
  where user_id = current_user_id and status = 'active' and ends_at <= operation_time;

  update public.work_sessions
  set task_name = btrim(p_task_name),
      ends_at = operation_time + make_interval(mins => p_duration_minutes)
  where room_id = current_seat.room_id
    and seat_no = current_seat.seat_no
    and user_id = current_user_id
    and status = 'active'
  returning * into updated_session;

  if not found then
    raise exception using errcode = 'P0001', message = 'active_session_not_found';
  end if;

  return updated_session;
end;
$$;

revoke all on function public.update_work_session(text, smallint) from public;
grant execute on function public.update_work_session(text, smallint) to authenticated;
