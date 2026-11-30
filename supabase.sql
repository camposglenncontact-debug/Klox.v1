-- Permisos del bucket "archivos" (imágenes y videos) para los escritorios compartidos.
-- Pégalo completo en Supabase → SQL Editor → New query → Run. Se puede correr otra vez sin problema.
-- Usa la tabla public.equipo y la función public.es_del_equipo() que ya existen (las creó el SQL de antes).
--
-- Ver:    cualquiera que abra un escritorio de esta web (también sin cuenta, con el link). Los nombres de
--         los archivos son 32 letras al azar: solo los ve quien tiene el link del escritorio donde están.
-- Subir:  cualquiera que haya entrado con Google (así quien tiene permiso de editar un escritorio puede subir).
-- Borrar: solo el equipo.
-- Firebase no manda el rol "authenticated", así que Supabase lo trata como "anon": por eso van los dos.

create or replace function public.es_de_klox()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    auth.jwt()->>'iss' = 'https://securetoken.google.com/klox-3e982'
    and auth.jwt()->>'aud' = 'klox-3e982',
  false);
$$;
revoke all on function public.es_de_klox() from public;
grant execute on function public.es_de_klox() to anon, authenticated;

create or replace function public.entro_con_google()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    public.es_de_klox()
    and (auth.jwt()->>'email_verified')::boolean
    and auth.jwt()->'firebase'->>'sign_in_provider' = 'google.com',
  false);
$$;
revoke all on function public.entro_con_google() from public;
grant execute on function public.entro_con_google() to anon, authenticated;

drop policy if exists "equipo ve archivos" on storage.objects;
drop policy if exists "equipo sube archivos" on storage.objects;
drop policy if exists "equipo borra archivos" on storage.objects;
drop policy if exists "klox ve archivos" on storage.objects;
drop policy if exists "google sube archivos" on storage.objects;
create policy "klox ve archivos" on storage.objects for select to anon, authenticated
  using (bucket_id = 'archivos' and (select public.es_de_klox()));
create policy "google sube archivos" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'archivos' and (select public.entro_con_google()));
create policy "equipo borra archivos" on storage.objects for delete to anon, authenticated
  using (bucket_id = 'archivos' and (select public.es_del_equipo()));
