-- repositories/indexedDb.ts の defaultColors と同じ色にする
create or replace function public.seed_default_categories() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.categories (user_id, name, color, direction) values
    (new.id, '上工程', '#1d4ed8', 'up'),
    (new.id, '右工程', '#facc15', 'right'),
    (new.id, '下工程', '#15803d', 'down'),
    (new.id, '左工程', '#e879f9', 'left')
  on conflict (user_id, direction) do nothing;
  return new;
end;
$$;
