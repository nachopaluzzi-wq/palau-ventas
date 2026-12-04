CREATE OR REPLACE FUNCTION private.audit_sunday_advance_policy(p_employee_id uuid, p_pay_date date)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $fn$
  SELECT p_employee_id = '37b5a86b-18f5-4ba8-94f4-b7a49b455ca7'::uuid
    AND p_pay_date >= DATE '2026-12-04' AND extract(isodow from p_pay_date)=5
$fn$;

CREATE OR REPLACE FUNCTION private.audit_prior_sunday_rounded(p_exit timestamptz, p_planned_exit timestamptz)
RETURNS integer LANGUAGE sql STABLE SET search_path TO ''
AS $fn$
  SELECT CASE WHEN p_exit IS NULL OR p_planned_exit IS NULL THEN 0
         ELSE private.audit_round_daily_extra(greatest(0,floor(extract(epoch from (p_exit-p_planned_exit))/60)::integer)) END
$fn$;

CREATE OR REPLACE FUNCTION private.audit_sunday_advance_metrics(p_employee_id uuid,p_start date,p_end date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $fn$
DECLARE
  today date:=private.audit_local_today();
  past_end date:=least(p_end-1,today);
  prior date:=p_start-1;
  m jsonb:='{}'::jsonb;
  sunday_minutes integer:=0; n integer:=0; Sunday_valid integer:=0;
  sunday_extra integer:=0; sunday_pending integer:=0; plan_end timestamptz;
  exit_at timestamptz; out_plan timestamptz;
  prior_absent boolean; awaiting_today integer:=0;
  period_plan integer:=0; provisional_absence integer:=0; excess_blockers integer:=0;
  d date; dm jsonb;
BEGIN
  IF past_end=today AND today>=p_start AND EXISTS (
    SELECT 1 FROM public.audit_employee_schedules s
    CROSS JOIN LATERAL private.audit_schedule_timestamps(today,s.work_start,s.work_end) st
    WHERE s.employee_id=p_employee_id AND s.iso_weekday=extract(isodow from today)::integer
          AND s.active AND now()<st.scheduled_end
    ) AND NOT EXISTS (
    SELECT 1 FROM public.audit_time_entries t WHERE t.employee_id=p_employee_id
      AND t.work_date=today AND t.clock_out_at IS NOT NULL AND NOT coalesce(t.is_test,false)
    ) AND NOT EXISTS (
    SELECT 1 FROM public.audit_attendance_overrides o WHERE o.employee_id=p_employee_id
      AND o.work_date=today AND o.status='ABSENT'
    ) THEN
    past_end:=today-1; awaiting_today:=1;
  END IF;
  IF past_end>=p_start THEN
    -- A Mon–Sat (or shorter) span uses the unchanged legacy daily rules.
    m:=private.audit_weekly_time_metrics(p_employee_id,p_start,past_end);
    IF (m->>'unpaid_vacation')::boolean IS TRUE THEN RETURN m; END IF;
    IF NOT (coalesce((m->>'automatic_no_pin')::boolean,false) OR coalesce((m->>'weekly_auto_hours')::boolean,false)
      OR coalesce((m->>'weekly_auto_hours_except_confirmed_absences')::boolean,false)) THEN
      FOR d IN SELECT gs::date FROM generate_series(p_start,past_end,interval '1 day') gs LOOP
        dm:=private.audit_weekly_time_metrics(p_employee_id,d,d);
        IF coalesce((dm->>'unresolved_count')::integer,0)>0 THEN
          IF coalesce((dm->>'regular_worked_minutes')::integer,0)=0 THEN
            provisional_absence:=provisional_absence+coalesce((dm->>'absence_minutes')::integer,0);
          END IF;
          excess_blockers:=excess_blockers+greatest(coalesce((dm->>'unresolved_count')::integer,0)-1,0);
        END IF;
      END LOOP;
    END IF;
  END IF;

  SELECT st.scheduled_minutes INTO sunday_minutes
  FROM public.audit_employee_schedules s
  CROSS JOIN LATERAL private.audit_schedule_timestamps(p_end,s.work_start,s.work_end) st
  WHERE s.employee_id=p_employee_id AND s.iso_weekday=7 AND s.active;
  sunday_minutes:=coalesce(sunday_minutes,0);
  SELECT coalesce(sum(st.scheduled_minutes),0)::integer INTO period_plan
  FROM generate_series(p_start,p_end,interval '1 day') AS days(day)
  JOIN public.audit_employee_schedules s ON s.employee_id=p_employee_id AND s.active AND s.iso_weekday=extract(isodow from days.day)::integer
  CROSS JOIN LATERAL private.audit_schedule_timestamps(days.day::date,s.work_start,s.work_end) st;

  IF prior<today THEN
    SELECT st.scheduled_end INTO plan_end
    FROM public.audit_employee_schedules s
    CROSS JOIN LATERAL private.audit_schedule_timestamps(prior,s.work_start,s.work_end) st
    WHERE s.employee_id=p_employee_id AND s.iso_weekday=7 AND s.active;
    SELECT EXISTS (SELECT 1 FROM public.audit_attendance_overrides o
                   WHERE o.employee_id=p_employee_id AND o.work_date=prior AND o.status='ABSENT') INTO prior_absent;
    IF plan_end IS NOT NULL AND NOT prior_absent THEN
      SELECT count(*), count(*) FILTER (WHERE t.clock_in_at IS NOT NULL AND t.clock_out_at>t.clock_in_at
          AND NOT coalesce(t.auto_closed,false) AND t.close_source IN ('EMPLOYEE','ADMIN')
          AND t.review_status IN ('AUTO_OK','AUTO_NO_EXTRA','APPROVED','NO_SCHEDULE','REJECTED')
          AND coalesce(t.anomaly_code,'') NOT IN ('MISSING_CLOCK_OUT','ASSUMED_MISSING_PUNCH')),
          max(t.clock_out_at) FILTER (WHERE t.review_status<>'REJECTED'), max(t.scheduled_end_at)
        INTO n,sunday_valid,exit_at,out_plan
      FROM public.audit_time_entries t
      WHERE t.employee_id=p_employee_id AND t.work_date=prior AND NOT coalesce(t.is_test,false);
      IF n=1 AND sunday_valid=1 THEN
        sunday_extra:=private.audit_prior_sunday_rounded(exit_at,coalesce(out_plan,plan_end));
      ELSE sunday_pending:=1;
      END IF;
    END IF;
  END IF;

  -- The last Sunday is a planned advance, not an attendance entry or source of extra.
  RETURN m || jsonb_build_object(
    'scheduled_minutes',period_plan,
    'worked_minutes',coalesce((m->>'worked_minutes')::integer,0),
    'regular_worked_minutes',coalesce((m->>'regular_worked_minutes')::integer,0),
    'absence_minutes',greatest(0,coalesce((m->>'absence_minutes')::integer,0)-provisional_absence),
    'extra_minutes',coalesce((m->>'extra_minutes')::integer,0)+sunday_extra,
    'review_count',coalesce((m->>'review_count')::integer,0)+sunday_pending,
    'unresolved_count',greatest(0,coalesce((m->>'unresolved_count')::integer,0)-excess_blockers)+sunday_pending+awaiting_today+
       CASE WHEN today<p_end-2 THEN 1 ELSE 0 END,
    'advance_sunday_minutes',sunday_minutes,'prior_sunday_extra_minutes',sunday_extra);
END
$fn$;

REVOKE ALL ON FUNCTION private.audit_sunday_advance_policy(uuid,date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.audit_prior_sunday_rounded(timestamptz,timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.audit_sunday_advance_metrics(uuid,date,date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.audit_weekly_time_metrics(p_employee_id uuid, p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 d date; sched public.audit_employee_schedules%rowtype; ov public.audit_attendance_overrides%rowtype;
 day_worked integer; day_bad integer; expected integer; regular_day integer; extra_day integer;
 scheduled_total integer:=0; worked_total integer:=0; regular_total integer:=0; absence_total integer:=0;
 extra_total integer:=0; review_total integer:=0; unresolved_total integer:=0; schedule_missing boolean:=false;
 automatic_minutes integer; preserved_extra integer:=0; confirmed_absent integer:=0;
begin
 IF p_end=p_start+6 AND private.audit_sunday_advance_policy(p_employee_id,p_end-2) THEN
   RETURN private.audit_sunday_advance_metrics(p_employee_id,p_start,p_end);
 END IF;
 automatic_minutes := round(coalesce((
   select e.weekly_regular_hours * 60 from public.audit_employees e where e.id=p_employee_id
 ),0))::integer;

 if exists (
   select 1 from public.audit_attendance_overrides o
   where o.employee_id=p_employee_id and o.work_date=p_start
     and o.status='REPLACEMENT'
     and coalesce(o.reason,'') like 'WEEKLY_AUTO_HOURS_EXCEPT_CONFIRMED_ABSENCES_%'
 ) then
   select coalesce(w.extra_minutes,0)::integer into preserved_extra
   from public.audit_weekly_payrolls w
   where w.employee_id=p_employee_id and w.status<>'PAID' and ( (w.period_start=p_start and w.period_end=p_end) or w.pay_date between p_start and (p_end + 1) )
   order by w.updated_at desc limit 1;

   select coalesce(sum(st.scheduled_minutes),0)::integer into confirmed_absent
   from public.audit_attendance_overrides o
   join public.audit_employee_schedules s
     on s.employee_id=o.employee_id
    and s.iso_weekday=extract(isodow from o.work_date)::integer
    and s.active=true
   cross join lateral private.audit_schedule_timestamps(o.work_date,s.work_start,s.work_end) st
   where o.employee_id=p_employee_id and o.work_date between p_start and p_end and o.status='ABSENT';

   return jsonb_build_object(
     'scheduled_minutes',automatic_minutes,
     'worked_minutes',greatest(automatic_minutes-confirmed_absent,0),
     'regular_worked_minutes',greatest(automatic_minutes-confirmed_absent,0),
     'absence_minutes',confirmed_absent,
     'extra_minutes',preserved_extra,
     'review_count',0,'unresolved_count',0,'schedule_missing',false,
     'weekly_auto_hours_except_confirmed_absences',true
   );
 end if;

 if exists (
   select 1 from public.audit_attendance_overrides o
   where o.employee_id=p_employee_id and o.work_date=p_start
     and o.status='REPLACEMENT'
     and coalesce(o.reason,'') like 'WEEKLY_AUTO_HOURS_%'
 ) then
   select coalesce(w.extra_minutes,0)::integer into preserved_extra
   from public.audit_weekly_payrolls w
   where w.employee_id=p_employee_id and w.status<>'PAID' and ( (w.period_start=p_start and w.period_end=p_end) or w.pay_date between p_start and (p_end + 1) )
   order by w.updated_at desc limit 1;
   return jsonb_build_object(
     'scheduled_minutes',automatic_minutes,'worked_minutes',automatic_minutes,
     'regular_worked_minutes',automatic_minutes,'absence_minutes',0,
     'extra_minutes',preserved_extra,'review_count',0,'unresolved_count',0,
     'schedule_missing',false,'weekly_auto_hours',true
   );
 end if;

 if exists (
   select 1 from public.audit_employee_vacations v
   where v.employee_id=p_employee_id and v.entry_type='PERIOD'
     and v.start_date is not null and v.end_date is not null
     and v.start_date<=p_end and v.end_date>=p_start
     and coalesce(v.notes,'') ilike '%no paga%'
 ) then
   return jsonb_build_object(
     'scheduled_minutes',automatic_minutes,'worked_minutes',0,'regular_worked_minutes',0,
     'absence_minutes',automatic_minutes,'extra_minutes',0,'review_count',0,
     'unresolved_count',0,'schedule_missing',false,'unpaid_vacation',true
   );
 end if;

 if not exists (
   select 1 from public.audit_employee_access a
   where a.employee_id=p_employee_id and a.active=true
 ) then
   return jsonb_build_object(
     'scheduled_minutes',automatic_minutes,'worked_minutes',automatic_minutes,
     'regular_worked_minutes',automatic_minutes,'absence_minutes',0,'extra_minutes',0,
     'review_count',0,'unresolved_count',0,'schedule_missing',false,'automatic_no_pin',true
   );
 end if;

 if not exists (select 1 from public.audit_employee_schedules where employee_id=p_employee_id) then schedule_missing:=true; end if;

 for d in select gs::date from generate_series(p_start,p_end,interval '1 day') gs loop
  select * into sched from public.audit_employee_schedules
   where employee_id=p_employee_id and iso_weekday=extract(isodow from d)::integer limit 1;
  select * into ov from public.audit_attendance_overrides
   where employee_id=p_employee_id and work_date=d and status<>'CLEAR'
   order by updated_at desc limit 1;
  select
   coalesce(sum(case when t.clock_out_at is not null
      and t.review_status in ('AUTO_OK','AUTO_NO_EXTRA','APPROVED','NO_SCHEDULE')
      and coalesce(t.anomaly_code,'')<>'MISSING_CLOCK_OUT'
      then coalesce(t.worked_minutes,0) else 0 end),0)::integer,
   count(*) filter(where t.review_status='REVIEW' or t.clock_in_at is null
      or (t.anomaly_code='MISSING_CLOCK_OUT' and not (
        coalesce(t.auto_closed,false)=true and t.clock_out_at is not null
        and t.review_status='AUTO_NO_EXTRA')))::integer
  into day_worked,day_bad
  from public.audit_time_entries t
  where t.employee_id=p_employee_id and t.work_date=d and coalesce(t.is_test,false)=false;

  if sched.id is null then
   if day_worked>0 or day_bad>0 then schedule_missing:=true; end if;
   continue;
  end if;

  if sched.active=true then
   select coalesce(st.scheduled_minutes,0)::integer into expected
   from private.audit_schedule_timestamps(d,sched.work_start,sched.work_end) st;
   scheduled_total:=scheduled_total+expected; review_total:=review_total+day_bad;
   if ov.status='ABSENT' then absence_total:=absence_total+expected; continue; end if;
   if day_bad>0 then unresolved_total:=unresolved_total+day_bad; end if;
   if day_worked=0 then
    absence_total:=absence_total+expected;
    if ov.status is null then unresolved_total:=unresolved_total+1; end if;
    continue;
   end if;
   worked_total:=worked_total+day_worked;
   regular_day:=least(day_worked,expected); regular_total:=regular_total+regular_day;
   absence_total:=absence_total+greatest(expected-day_worked,0);
   extra_day:=greatest(day_worked-expected,0);
   extra_total:=extra_total+private.audit_round_daily_extra(extra_day);
  else
   review_total:=review_total+day_bad;
   if day_bad>0 then unresolved_total:=unresolved_total+day_bad; end if;
   if day_worked>0 then
    worked_total:=worked_total+day_worked;
    extra_total:=extra_total+private.audit_round_daily_extra(day_worked);
   end if;
  end if;
 end loop;
 if schedule_missing then unresolved_total:=unresolved_total+1; end if;
 return jsonb_build_object(
  'scheduled_minutes',scheduled_total,'worked_minutes',worked_total,
  'regular_worked_minutes',regular_total,'absence_minutes',absence_total,
  'extra_minutes',extra_total,'review_count',review_total,
  'unresolved_count',unresolved_total,'schedule_missing',schedule_missing
 );
end
$function$;

CREATE OR REPLACE FUNCTION public.audit_refresh_weekly_payrolls()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 e record; today date:=private.audit_local_today(); latest_pay date; next_pay date; pdate date;
 v_start date; v_end date; v_advance boolean; v_version text;
 inserted_count integer:=0; m jsonb; v_target integer; v_absence integer; v_extra integer; v_regular_pay integer; v_review integer; v_unresolved integer;
begin
 if not private.audit_session_is_admin() and auth.role() is distinct from 'service_role' and current_user not in ('postgres','supabase_admin') then raise exception 'Acción reservada al administrador.'; end if;
 perform public.audit_refresh_time_anomalies();
 for e in select ae.id,ae.weekly_regular_hours,ae.hourly_rate,ae.pay_schedule from public.audit_employees ae where ae.active=true and ae.pay_schedule in ('SATURDAY','FRIDAY') loop
  latest_pay:=private.audit_latest_pay_date(today,case when e.pay_schedule='SATURDAY' then 6 else 5 end); next_pay:=latest_pay+7;
  foreach pdate in array array[latest_pay,next_pay] loop
   v_advance:=e.pay_schedule='FRIDAY' AND private.audit_sunday_advance_policy(e.id,pdate);
   v_start:=case when v_advance then pdate-4 else pdate-7 end;
   v_end:=case when v_advance then pdate+2 else pdate-1 end;
   v_version:=case when v_advance then 'v3-sunday-advance' else 'v2' end;
   insert into public.audit_weekly_payrolls(employee_id,period_start,period_end,pay_date,pay_schedule,regular_hours,hourly_rate,status,source_mode,overtime_source,calculation_version)
   values(e.id,v_start,v_end,pdate,e.pay_schedule,coalesce(e.weekly_regular_hours,0),coalesce(e.hourly_rate,0),case when pdate<=today then 'DUE' else 'OPEN' end,'AUTO','AUTO',v_version) on conflict(employee_id,pay_date) do nothing;
   if found then inserted_count:=inserted_count+1; end if;
   m:=private.audit_weekly_time_metrics(e.id,v_start,v_end);
   v_target:=round(coalesce(e.weekly_regular_hours,0)*60)::integer;
   v_absence:=coalesce((m->>'absence_minutes')::integer,0); v_extra:=coalesce((m->>'extra_minutes')::integer,0);
   v_regular_pay:=greatest(v_target-v_absence,0); v_review:=coalesce((m->>'review_count')::integer,0); v_unresolved:=coalesce((m->>'unresolved_count')::integer,0);
   update public.audit_weekly_payrolls w set
    period_start=case when v_advance and w.source_mode='AUTO' then v_start else w.period_start end,
    period_end=case when v_advance and w.source_mode='AUTO' then v_end else w.period_end end,
    status=case when w.status='PAID' then 'PAID' when w.pay_date<=today then 'DUE' else 'OPEN' end,
    regular_hours=case when w.status='PAID' or w.source_mode='LEGACY_CONFIRM' then w.regular_hours else coalesce(e.weekly_regular_hours,0) end,
    hourly_rate=case when w.status='PAID' or w.source_mode='LEGACY_CONFIRM' then w.hourly_rate else coalesce(e.hourly_rate,0) end,
    scheduled_minutes=case when w.status='PAID' then w.scheduled_minutes else coalesce((m->>'scheduled_minutes')::integer,0) end,
    worked_minutes=case when w.status='PAID' then w.worked_minutes else coalesce((m->>'worked_minutes')::integer,0) end,
    regular_worked_minutes=case when w.status='PAID' then w.regular_worked_minutes else coalesce((m->>'regular_worked_minutes')::integer,0) end,
    absence_minutes=case when w.status='PAID' then w.absence_minutes else v_absence end,
    extra_minutes=case when w.status='PAID' then w.extra_minutes else v_extra end,
    review_count=case when w.status='PAID' then w.review_count else v_review end,
    unresolved_count=case when w.status='PAID' then w.unresolved_count else v_unresolved end,
    overtime_minutes=case when w.status='PAID' then w.overtime_minutes else v_extra end,
    overtime_source=case when w.status='PAID' then w.overtime_source else 'AUTO' end,
    base_amount=case when w.status='PAID' or w.source_mode='LEGACY_CONFIRM' then w.base_amount else round((v_regular_pay::numeric/60)*coalesce(e.hourly_rate,0),2) end,
    overtime_amount=case when w.status='PAID' then w.overtime_amount else round((v_extra::numeric/60)*coalesce(e.hourly_rate,0),2) end,
    net_total=case when w.status='PAID' then w.net_total else round((v_regular_pay::numeric/60)*coalesce(e.hourly_rate,0)+(v_extra::numeric/60)*coalesce(e.hourly_rate,0)-coalesce(w.other_discounts,0)-coalesce(w.advance_deduction,0),2) end,
    calculation_version=case when w.status='PAID' then w.calculation_version else v_version end,updated_at=now()
   where w.employee_id=e.id and w.pay_date=pdate and w.status<>'PAID';
  end loop;
 end loop; return inserted_count;
end
$function$;

DO $check$
DECLARE r record; m jsonb; wc constant uuid:='37b5a86b-18f5-4ba8-94f4-b7a49b455ca7';
BEGIN
 IF NOT private.audit_sunday_advance_policy(wc,'2026-12-04') OR private.audit_sunday_advance_policy(wc,'2026-11-27')
 OR private.audit_sunday_advance_policy('00000000-0000-0000-0000-000000000000','2026-12-04') THEN RAISE EXCEPTION 'Invalid scope'; END IF;
 IF private.audit_prior_sunday_rounded('2026-11-30 00:18-03','2026-11-29 23:00-03')<>90
 OR private.audit_prior_sunday_rounded('2026-11-29 23:14:59-03','2026-11-29 23:00-03')<>0
 OR private.audit_prior_sunday_rounded('2026-11-29 23:15-03','2026-11-29 23:00-03')<>30
 OR private.audit_prior_sunday_rounded('2026-11-29 23:45-03','2026-11-29 23:00-03')<>60
 OR private.audit_prior_sunday_rounded(NULL,'2026-11-29 23:00-03')<>0 THEN RAISE EXCEPTION 'Invalid overtime rounding'; END IF;
 -- Materialize only the scoped pending rows. No time entries, overrides, payments, or other employees are written.
 FOR r IN SELECT w.id,w.pay_date,e.weekly_regular_hours,e.hourly_rate
     FROM public.audit_weekly_payrolls w JOIN public.audit_employees e ON e.id=w.employee_id
     WHERE e.id=wc AND e.pay_schedule='FRIDAY' AND w.status<>'PAID' AND w.source_mode='AUTO'
       AND w.pay_date IN (DATE '2026-12-04', DATE '2026-12-11') LOOP
   m:=private.audit_weekly_time_metrics(wc,r.pay_date-4,r.pay_date+2);
   UPDATE public.audit_weekly_payrolls w SET period_start=r.pay_date-4,period_end=r.pay_date+2,
     calculation_version='v3-sunday-advance',scheduled_minutes=(m->>'scheduled_minutes')::integer,
     worked_minutes=(m->>'worked_minutes')::integer,regular_worked_minutes=(m->>'regular_worked_minutes')::integer,
     absence_minutes=(m->>'absence_minutes')::integer,extra_minutes=(m->>'extra_minutes')::integer,
     review_count=(m->>'review_count')::integer,unresolved_count=(m->>'unresolved_count')::integer,
     overtime_minutes=(m->>'extra_minutes')::integer,overtime_source='AUTO',
     base_amount=round(greatest(round(r.weekly_regular_hours*60)-(m->>'absence_minutes')::integer,0)/60*r.hourly_rate,2),
     overtime_amount=round((m->>'extra_minutes')::numeric/60*r.hourly_rate,2),
     net_total=round((greatest(round(r.weekly_regular_hours*60)-(m->>'absence_minutes')::integer,0)+(m->>'extra_minutes')::integer)/60*r.hourly_rate-coalesce(w.other_discounts,0)-coalesce(w.advance_deduction,0),2),
     updated_at=now()
    WHERE w.id=r.id AND w.status<>'PAID';
 END LOOP;
END
$check$;
