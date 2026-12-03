-- Indkøb: tabeller i Supabase-projektet "budgetoverblik" (deler login og allowed_users med budgetappen).
-- Anvendt som migration "indkob_schema". Bruger eksisterende public.is_allowed_user() og public.set_updated_at().

create table public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  icon text not null default '🛒',
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shopping_lists(id) on delete cascade,
  name text not null,
  qty text not null default '',
  category text not null default 'Andet',
  note text not null default '',
  price numeric(10,2),
  urgent boolean not null default false,
  checked boolean not null default false,
  checked_at timestamptz,
  added_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shopping_items_list_idx on public.shopping_items(list_id);

-- Husker varer man har købt: kategori, seneste antal/pris, antal gange og favorit
create table public.shopping_catalog (
  name_key text primary key,
  name text not null,
  category text not null default 'Andet',
  last_qty text not null default '',
  last_price numeric(10,2),
  use_count int not null default 0,
  favorite boolean not null default false,
  last_used timestamptz not null default now()
);

create table public.shopping_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  icon text not null default '📋',
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger shopping_lists_updated before update on public.shopping_lists for each row execute function public.set_updated_at();
create trigger shopping_items_updated before update on public.shopping_items for each row execute function public.set_updated_at();
create trigger shopping_templates_updated before update on public.shopping_templates for each row execute function public.set_updated_at();

alter table public.shopping_lists enable row level security;
alter table public.shopping_items enable row level security;
alter table public.shopping_catalog enable row level security;
alter table public.shopping_templates enable row level security;

do $$
declare t text;
begin
  foreach t in array array['shopping_lists','shopping_items','shopping_catalog','shopping_templates'] loop
    execute format('create policy "allowed users all %1$s" on public.%1$I for all to authenticated using (public.is_allowed_user()) with check (public.is_allowed_user())', t);
  end loop;
end $$;

create or replace function public.my_display_name()
returns text language sql stable security definer set search_path = public as $$
  select coalesce(display_name, split_part(email,'@',1)) from allowed_users where email = auth.jwt() ->> 'email';
$$;
revoke execute on function public.my_display_name() from anon, public;
grant execute on function public.my_display_name() to authenticated;

alter table public.shopping_items replica identity full;
alter table public.shopping_lists replica identity full;
alter publication supabase_realtime add table public.shopping_items, public.shopping_lists, public.shopping_catalog, public.shopping_templates;

-- Prislog (migration "indkob_prices"): set/købte priser pr. vare, med beregnet kilo-/liter-/stykpris
create table public.shopping_prices (
  id uuid primary key default gen_random_uuid(),
  name_key text not null,
  price numeric(10,2),
  amount numeric(12,4),
  unit text check (unit in ('kg','l','stk')),
  unit_price numeric(12,2),
  store text not null default '',
  kind text not null default 'set' check (kind in ('set','købt')),
  note text not null default '',
  seen_at timestamptz not null default now(),
  added_by text,
  created_at timestamptz not null default now()
);
create index shopping_prices_key_idx on public.shopping_prices(name_key);
alter table public.shopping_prices enable row level security;
create policy "allowed users all shopping_prices" on public.shopping_prices for all to authenticated using (public.is_allowed_user()) with check (public.is_allowed_user());
alter publication supabase_realtime add table public.shopping_prices;

-- Kategorier (migration "indkob_categories"): fælles for familien, rækkefølge = butikkens rækkefølge.
-- builtin_key peger på det oprindelige navn, så de automatiske nøgleord virker selvom kategorien omdøbes.
create table public.shopping_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  emoji text not null default '📦',
  position int not null default 0,
  builtin_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger shopping_categories_updated before update on public.shopping_categories for each row execute function public.set_updated_at();
alter table public.shopping_categories enable row level security;
create policy "allowed users all shopping_categories" on public.shopping_categories for all to authenticated using (public.is_allowed_user()) with check (public.is_allowed_user());
alter table public.shopping_categories replica identity full;
alter publication supabase_realtime add table public.shopping_categories;

create or replace function public.shopping_move_category(old_name text, new_name text)
returns void language sql security invoker set search_path = public as $$
  update shopping_items set category = new_name where category = old_name;
  update shopping_catalog set category = new_name where category = old_name;
$$;
revoke execute on function public.shopping_move_category(text,text) from anon, public;
grant execute on function public.shopping_move_category(text,text) to authenticated;

-- Papirkurv (migrations "indkob_trash" + fixes): alt der slettes gemmes i 15 dage via triggere,
-- genskabes med shopping_restore(), og ryddes dagligt af pg_cron.
create table public.shopping_trash (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('item','catalog','list','template')),
  data jsonb not null,
  label text not null default '',
  deleted_at timestamptz not null default now(),
  deleted_by text
);
create index shopping_trash_deleted_idx on public.shopping_trash(deleted_at desc);
alter table public.shopping_trash enable row level security;
create policy "allowed users all shopping_trash" on public.shopping_trash for all to authenticated using (public.is_allowed_user()) with check (public.is_allowed_user());

create or replace function public.shopping_to_trash()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if TG_ARGV[0] = 'item' then
    if (to_jsonb(OLD)->>'checked')::boolean then return OLD; end if; -- ryddet fra kurven = købt
  end if;
  insert into shopping_trash(kind, data, label, deleted_by)
  values (TG_ARGV[0], to_jsonb(OLD), coalesce(to_jsonb(OLD)->>'name', ''), public.my_display_name());
  return OLD;
end $$;
create trigger shopping_items_trash after delete on public.shopping_items for each row execute function public.shopping_to_trash('item');
create trigger shopping_catalog_trash after delete on public.shopping_catalog for each row execute function public.shopping_to_trash('catalog');
create trigger shopping_lists_trash after delete on public.shopping_lists for each row execute function public.shopping_to_trash('list');
create trigger shopping_templates_trash after delete on public.shopping_templates for each row execute function public.shopping_to_trash('template');

-- shopping_restore(trash_id uuid): se migration "indkob_trash" (genskaber også en listes varer)

create extension if not exists pg_cron;
select cron.schedule('indkob-trash-purge', '17 3 * * *', $$delete from public.shopping_trash where deleted_at < now() - interval '15 days'$$);

-- Push-notifikationer (migration "indkob_push"): se også supabase/functions/indkob-push
-- shopping_push_subscriptions: telefoner (RLS: kun egne rækker), prefs pr. type (added/urgent/shopping/done)
-- shopping_push_events: kø af hændelser. Varer tilføjet/markeret vigtig indsættes af trigger på shopping_items;
--   'shopping'/'done' indsættes af appen. En trigger kalder edge-funktionen via pg_net, som venter 12 sek.,
--   samler hændelser fra samme person og sender til alle andres telefoner.
-- shopping_push_config: VAPID-nøgler (laves af funktionen selv, kun service role kan læse).
-- Gamle hændelser ryddes dagligt (pg_cron 'indkob-push-events-purge').

-- Butikker (migration "indkob_stores"): sektioner pr. butik på listen
create table public.shopping_stores (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  emoji text not null default '🏪',
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- (RLS: allowed users; realtime; replica identity full — som de andre tabeller)
alter table public.shopping_items add column store text;                                   -- butikkens navn, null = hvor som helst
alter table public.shopping_catalog add column store_counts jsonb not null default '{}';   -- {"Rema 1000": 3, ...} — hvor varen plejer at blive købt
alter table public.shopping_catalog add column last_store text;
-- shopping_move_store(old_name, new_name): omdøb/slet butik og flyt varer + hukommelse med

-- Butikslogoer (migration "indkob_store_domain"): hjemmeside pr. butik. Kendte butikkers logoer ligger i
-- icons/stores/<domæne>.png; andre hentes som favicon fra hjemmesiden, emoji bruges hvis der ikke er et logo.
alter table public.shopping_stores add column domain text;

-- Kurven ryddes ved midnat (migration "indkob_clear_basket_daily"): sletter afkrydsede varer fra før i dag (dansk tid).
-- pg_cron 'indkob-clear-basket' kører hver time (minut 2), så sommer-/vintertid håndteres automatisk.
-- Varer der ryddes fra kurven kommer ikke i papirkurven (de er købt).

-- Standard antal pr. fast vare (migration "indkob_catalog_default_qty"). Tom = brug det antal der blev købt sidst (last_qty).
alter table public.shopping_catalog add column default_qty text not null default '';
