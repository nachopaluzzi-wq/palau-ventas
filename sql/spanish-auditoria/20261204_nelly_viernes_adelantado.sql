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
  prior_absent boolean;
  friday date:=p_end-2; friday_minutes integer:=0;
  field text;
  period_plan integer:=0; provisional_absence integer:=0; excess_blockers integer:=0;
  d date; dm jsonb;
BEGIN
  -- Only Nelly's scoped Friday payroll reaches this helper. A planned Friday
  -- is included in the contracted base without synthesizing attendance.
  SELECT st.scheduled_minutes INTO friday_minutes
  FROM public.audit_employee_schedules s
  CROSS JOIN LATERAL private.audit_schedule_timestamps(friday,s.work_start,s.work_end) st
  WHERE s.employee_id=p_employee_id AND s.iso_weekday=5 AND s.active;
  friday_minutes:=coalesce(friday_minutes,0);
  IF EXISTS (
    SELECT 1 FROM public.audit_attendance_overrides o
    WHERE o.employee_id=p_employee_id AND o.work_date=friday AND o.status='ABSENT'
  ) OR (
    EXISTS (
      SELECT 1 FROM public.audit_time_entries t WHERE t.employee_id=p_employee_id AND t.work_date=friday
      AND NOT coalesce(t.is_test,false) AND t.clock_in_at IS NOT NULL AND t.clock_out_at>t.clock_in_at
      AND NOT coalesce(t.auto_closed,false) AND t.close_source IN ('EMPLOYEE','ADMIN')
      AND t.review_status IN ('AUTO_OK','AUTO_NO_EXTRA','APPROVED','NO_SCHEDULE')
      AND coalesce(t.anomaly_code,'') NOT IN ('MISSING_CLOCK_OUT','ASSUMED_MISSING_PUNCH')
    ) AND NOT EXISTS (
      SELECT 1 FROM public.audit_time_entries t WHERE t.employee_id=p_employee_id AND t.work_date=friday
      AND NOT coalesce(t.is_test,false) AND (
        t.clock_in_at IS NULL OR t.clock_out_at IS NULL OR t.clock_out_at<=t.clock_in_at
        OR coalesce(t.auto_closed,false) OR t.close_source NOT IN ('EMPLOYEE','ADMIN')
        OR t.review_status NOT IN ('AUTO_OK','AUTO_NO_EXTRA','APPROVED','NO_SCHEDULE')
        OR coalesce(t.anomaly_code,'') IN ('MISSING_CLOCK_OUT','ASSUMED_MISSING_PUNCH')
      )
    )
  ) THEN friday_minutes:=0; END IF;
  IF past_end>=p_start THEN
    -- A Mon–Sat (or shorter) span uses the unchanged legacy daily rules.
    m:=private.audit_weekly_time_metrics(p_employee_id,p_start,past_end);
    IF (m->>'unpaid_vacation')::boolean IS TRUE THEN RETURN m; END IF;
    IF NOT (coalesce((m->>'automatic_no_pin')::boolean,false) OR coalesce((m->>'weekly_auto_hours')::boolean,false)
      OR coalesce((m->>'weekly_auto_hours_except_confirmed_absences')::boolean,false)) THEN
      FOR d IN SELECT gs::date FROM generate_series(p_start,past_end,interval '1 day') gs LOOP
        dm:=private.audit_weekly_time_metrics(p_employee_id,d,d);
        IF d=friday AND friday_minutes>0 THEN
          FOREACH field IN ARRAY ARRAY['worked_minutes','regular_worked_minutes','absence_minutes','extra_minutes','review_count','unresolved_count'] LOOP
            m:=jsonb_set(m,ARRAY[field],to_jsonb(greatest(0,coalesce((m->>field)::integer,0)-coalesce((dm->>field)::integer,0))));
          END LOOP;
          CONTINUE;
        END IF;
        IF coalesce((dm->>'unresolved_count')::integer,0)>0 THEN
          IF d=friday AND friday_minutes>0 THEN
          FOREACH field IN ARRAY ARRAY['worked_minutes','regular_worked_minutes','absence_minutes','extra_minutes','review_count','unresolved_count'] LOOP
            m:=jsonb_set(m,ARRAY[field],to_jsonb(greatest(0,coalesce((m->>field)::integer,0)-coalesce((dm->>field)::integer,0))));
          END LOOP;
          CONTINUE;
        END IF;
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

  -- Both planned advances are separate from actual worked time and never fabricate overtime.
  RETURN m || jsonb_build_object(
    'scheduled_minutes',period_plan,
    'worked_minutes',coalesce((m->>'worked_minutes')::integer,0),
    'regular_worked_minutes',coalesce((m->>'regular_worked_minutes')::integer,0),
    'absence_minutes',greatest(0,coalesce((m->>'absence_minutes')::integer,0)-provisional_absence),
    'extra_minutes',coalesce((m->>'extra_minutes')::integer,0)+sunday_extra,
    'review_count',coalesce((m->>'review_count')::integer,0)+sunday_pending,
    'unresolved_count',greatest(0,coalesce((m->>'unresolved_count')::integer,0)-excess_blockers)+sunday_pending+
       CASE WHEN today<p_end-2 THEN 1 ELSE 0 END,
    'advance_friday_minutes',friday_minutes,'advance_sunday_minutes',sunday_minutes,'prior_sunday_extra_minutes',sunday_extra);
END
$fn$;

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
   v_version:=case when v_advance then 'v4-friday-sunday-advance' else 'v2' end;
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
   IF r.pay_date>private.audit_local_today() AND coalesce((m->>'unresolved_count')::integer,0)=0 THEN
     RAISE EXCEPTION 'A future payroll must still be blocked';
   END IF;
   UPDATE public.audit_weekly_payrolls w SET period_start=r.pay_date-4,period_end=r.pay_date+2,
     calculation_version='v4-friday-sunday-advance',scheduled_minutes=(m->>'scheduled_minutes')::integer,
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
