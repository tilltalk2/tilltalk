-- Per-customer totals for the Customers screen. security_invoker makes the
-- view obey the same security rules as the tables underneath, so each
-- store still sees only its own customers.
create or replace view public.customer_stats
with (security_invoker = true) as
select
  c.id as customer_id,
  c.store_id,
  coalesce(count(b.id), 0)::int + c.prev_visits                       as visits,
  coalesce(sum(b.total), 0) + c.prev_spend                            as spent,
  greatest(max(b.created_at), c.prev_last_visit::timestamptz)         as last_visit,
  coalesce(sum(b.total - b.advance) filter (where b.payment_mode = 'Credit' and b.paid_at is null), 0) as credit_due
from public.customers c
left join public.bills b on b.customer_id = c.id and b.cancelled_at is null
group by c.id;

grant select on public.customer_stats to authenticated;

-- Plans are public (shown on the sign-up screen before anyone logs in).
create policy plans_public on public.plans for select to anon using (active);
grant select on public.plans to anon;
