-- Base d'essai locale : le minimum de la base VRAICHAN dont le suivi a besoin. Données fictives. Ne jamais lancer sur la vraie base.
do $$ begin
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create role porte login noinherit password 'essai'; grant anon, authenticated, service_role to porte;
exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;     -- comme Supabase
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid $$;
create table public.equipe (user_id uuid primary key, nom text, role text);
create function public.est_equipe() returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from public.equipe where user_id = auth.uid()) $$;
create table public.clients (id uuid primary key, user_id uuid, raison_sociale text, nom_contact text, telephone text, whatsapp text);
create table public.commandes (id uuid primary key, client_id uuid references public.clients(id), numero text, statut text, adresse_livraison text, ville_livraison text, created_at timestamptz default now());
create table public.lignes_commande (id serial primary key, commande_id uuid references public.commandes(id), designation text, quantite numeric, unite text);
alter table public.clients enable row level security; alter table public.commandes enable row level security; alter table public.lignes_commande enable row level security;
create policy a on public.clients using (public.est_equipe() or user_id = auth.uid());
create policy a on public.commandes using (public.est_equipe() or exists (select 1 from public.clients c where c.id = client_id and c.user_id = auth.uid()));
create policy a on public.lignes_commande using (public.est_equipe());
insert into auth.users values ('00000000-0000-0000-0000-000000000001','gerant@essai'),('00000000-0000-0000-0000-00000000000a','a@essai'),('00000000-0000-0000-0000-00000000000b','b@essai');
insert into public.equipe values ('00000000-0000-0000-0000-000000000001','Gérant essai','gerant');
insert into public.clients values
 ('10000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000a','Quincaillerie Essai A','Awa Essai','07 00 00 00 01','07 00 00 00 01'),
 ('10000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000b','Chantier Essai B','Ben Essai','05 00 00 00 02',null);
insert into public.commandes (id, client_id, numero, statut, adresse_livraison) values
 ('20000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-00000000000a','ESSAI-001','confirmee','Riviera Palmeraie, Cocody'),
 ('20000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-00000000000b','ESSAI-002','confirmee','Yopougon');
insert into public.lignes_commande (commande_id, designation, quantite, unite) values
 ('20000000-0000-0000-0000-00000000000a','Ciment Dangote 42.5',30,'t'), ('20000000-0000-0000-0000-00000000000b','Ciment Dangote 32.5',25,'t');
