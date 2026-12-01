begin;

drop table if exists public.web_push_events;
drop table if exists public.web_push_order_subscriptions;
drop table if exists public.web_push_subscriptions;

notify pgrst, 'reload schema';
commit;
