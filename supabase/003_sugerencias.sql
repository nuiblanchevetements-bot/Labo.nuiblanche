-- nuiblanche · 003 · sugerencias (después de 001 y 002)
-- Se puede ejecutar más de una vez sin romper nada. No toca la tabla docs.

-- 1) Quién recibe las sugerencias (la dueña o el dueño de la app). Solo se cambia desde el panel de Supabase.
create table if not exists public.administradores (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.administradores enable row level security;
revoke all on public.administradores from anon, authenticated;
grant select on public.administradores to authenticated;
grant select on public.administradores to service_role;
drop policy if exists admin_ver on public.administradores;
create policy admin_ver on public.administradores for select to authenticated using (user_id = (select auth.uid()));

-- 2) Las sugerencias. Las crea solo la función "sugerencia" (que además manda el correo).
create table if not exists public.sugerencias (
  id      uuid        primary key default gen_random_uuid(),
  user_id uuid        not null references auth.users(id) on delete cascade,
  correo  text        not null default '',
  sobre   text        not null check (sobre in ('app','web')),
  texto   text        not null default '' check (char_length(texto) <= 2000),
  fotos   text[]      not null default '{}' check (cardinality(fotos) <= 4),   -- rutas en el almacén "sugerencias"
  audio   text,
  estado  text        not null default 'nueva' check (estado in ('nueva','hecha')),
  avisado boolean     not null default false,      -- true = el correo de aviso ha salido
  creado  timestamptz not null default now(),
  constraint sugerencias_con_algo check (char_length(texto) >= 3 or audio is not null)
);
create index if not exists sugerencias_user_idx on public.sugerencias (user_id, creado desc);
alter table public.sugerencias enable row level security;
revoke all on public.sugerencias from anon, authenticated;
grant select on public.sugerencias to authenticated;
grant update (estado) on public.sugerencias to authenticated;
grant select, insert, update on public.sugerencias to service_role;

-- cada cuenta ve las suyas; quien administra las ve todas y las marca como hechas
drop policy if exists sug_ver on public.sugerencias;
drop policy if exists sug_estado on public.sugerencias;
create policy sug_ver on public.sugerencias for select to authenticated
  using (user_id = (select auth.uid()) or exists (select 1 from public.administradores a where a.user_id = (select auth.uid())));
create policy sug_estado on public.sugerencias for update to authenticated
  using (exists (select 1 from public.administradores a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.administradores a where a.user_id = (select auth.uid())));

-- 3) Almacén PRIVADO para las capturas y los audios: cada cuenta sube a su carpeta; las ve ella y quien administra.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sugerencias', 'sugerencias', false, 5242880, array['image/jpeg','audio/mp4','audio/webm','audio/ogg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists sug_archivo_subir on storage.objects;
drop policy if exists sug_archivo_ver on storage.objects;
create policy sug_archivo_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'sugerencias' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy sug_archivo_ver on storage.objects for select to authenticated
  using (bucket_id = 'sugerencias' and ((storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.administradores a where a.user_id = (select auth.uid()))));

-- 4) Elegir quién administra (cambiar el correo por el de la cuenta y ejecutar una vez):
-- insert into public.administradores (user_id) select id from auth.users where email = 'TU_CORREO' on conflict do nothing;
