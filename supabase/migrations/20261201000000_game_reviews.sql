create table if not exists public.game_reviews (
  user_id uuid not null references auth.users (id) on delete cascade,
  signature text not null,
  record_id text not null,
  depth integer not null check (depth > 0),
  saved_at bigint not null,
  evaluations jsonb not null check (jsonb_typeof(evaluations) = 'object'),
  primary key (user_id, signature)
);

create index if not exists game_reviews_user_saved_at_idx
  on public.game_reviews (user_id, saved_at desc);

alter table public.game_reviews enable row level security;

grant select, insert, update, delete on public.game_reviews to authenticated;

drop policy if exists "Users can read their own game reviews" on public.game_reviews;
create policy "Users can read their own game reviews"
  on public.game_reviews for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own game reviews" on public.game_reviews;
create policy "Users can insert their own game reviews"
  on public.game_reviews for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own game reviews" on public.game_reviews;
create policy "Users can update their own game reviews"
  on public.game_reviews for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own game reviews" on public.game_reviews;
create policy "Users can delete their own game reviews"
  on public.game_reviews for delete
  using (auth.uid() = user_id);
