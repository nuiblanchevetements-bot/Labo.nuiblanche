-- nuiblanche · 004 · Finanzas (después de 001, 002 y 003)
-- Deja guardar los gastos e ingresos apuntados a mano (colección "finanzas") en la tabla docs.
-- No borra ni cambia ningún dato. Se puede ejecutar más de una vez. Hay que ejecutarlo ANTES de publicar la app con Finanzas.
alter table public.docs drop constraint if exists docs_col_valida;
alter table public.docs add constraint docs_col_valida
  check (col in ('articulos','ventas','cierres','materias','productos','encargos','historico','config','finanzas'));
