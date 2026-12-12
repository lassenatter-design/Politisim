-- ============================================================
-- PolitikSim – Patch 1 (nach database.sql ausführen)
-- Ergänzt serverseitige Regeln, die Clients nicht selbst setzen dürfen.
-- ============================================================

-- 1) Startzufriedenheit: jede neue Partei startet bei 50 % in allen Wählergruppen
create or replace function create_party_stats() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into party_stats (party_id, approval)
  select new.id, coalesce(jsonb_object_agg(id::text, 0.5), '{}'::jsonb) from voter_groups
  on conflict do nothing;
  return new;
end $$;

-- bestehende KI-Parteien nachziehen
update party_stats s
set approval = (select coalesce(jsonb_object_agg(id::text, 0.5), '{}'::jsonb) from voter_groups)
where s.approval = '{}'::jsonb;

-- 2) Spielerpartei ersetzt die ideologisch nächste KI-Partei (nie mehr als 5 Parteien)
create or replace function drop_closest_ai() returns trigger
language plpgsql security definer set search_path = public as $$
declare vid uuid;
begin
  if new.is_ai then return new; end if;
  if (select count(*) from parties) > 5 then
    select id into vid from parties
    where is_ai
    order by abs(eco - new.eco) + abs(soc - new.soc) + abs(eu - new.eu)
           + abs(mig - new.mig) + abs(kli - new.kli) + abs(sich - new.sich)
    limit 1;
    if vid is not null then delete from parties where id = vid; end if;
  end if;
  return new;
end $$;
create trigger parties_drop_closest_ai after insert on parties
  for each row execute function drop_closest_ai();

-- 3) Entscheidungen wirken auf die Zufriedenheit der Wählergruppen
create or replace function apply_decision() returns trigger
language plpgsql security definer set search_path = public as $$
declare pid uuid; eff jsonb; appr jsonb; k text; v numeric; cur numeric; ev_day int; today int;
begin
  select party_id into pid from profiles where id = new.profile_id;
  if pid is null then raise exception 'Du brauchst zuerst eine Partei.'; end if;
  select day_number, (options -> new.option_index::int) -> 'effects' into ev_day, eff
  from events where id = new.event_id;
  select current_day into today from game_state where id = 1;
  if ev_day is distinct from today then raise exception 'Diese Entscheidung ist nicht mehr aktuell.'; end if;
  if eff is null then raise exception 'Ungültige Antwortmöglichkeit.'; end if;
  select approval into appr from party_stats where party_id = pid;
  for k, v in select key, value::numeric from jsonb_each_text(eff) loop
    cur := coalesce((appr ->> k)::numeric, 0.5);
    appr := jsonb_set(appr, array[k], to_jsonb(least(1, greatest(0, cur + v))), true);
  end loop;
  update party_stats set approval = appr where party_id = pid;
  return new;
end $$;
create trigger daily_decisions_apply before insert on daily_decisions
  for each row execute function apply_decision();

-- 4) Koalition bilden (prüft Bereitschaft und Sitze serverseitig)
-- Partner sind in dieser Version KI-Parteien. Bereit ist eine Partei, wenn die mittlere
-- ideologische Distanz unter 1,0 liegt (wie im Spiel).
create or replace function form_coalition(partner_ids uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := my_party_id(); eid uuid; mp parties; pp parties; pid uuid;
        ids uuid[]; tot int; cid uuid; today int; d numeric;
begin
  if me is null then raise exception 'Du brauchst zuerst eine Partei.'; end if;
  select id into eid from elections order by day_number desc limit 1;
  if eid is null then raise exception 'Es hat noch keine Wahl stattgefunden.'; end if;
  if exists (select 1 from coalitions where election_id = eid) then
    raise exception 'Für diese Wahl wurde bereits eine Koalition gebildet.';
  end if;
  select * into mp from parties where id = me;
  if mp.seats <= 0 then raise exception 'Deine Partei hat keine Sitze im Bundestag.'; end if;
  ids := array[me];
  foreach pid in array coalesce(partner_ids, '{}') loop
    select * into pp from parties where id = pid;
    if pp.id is null or pp.id = me or not pp.is_ai or pp.seats <= 0 then continue; end if;
    d := (abs(pp.eco - mp.eco) + abs(pp.soc - mp.soc) + abs(pp.eu - mp.eu)
        + abs(pp.mig - mp.mig) + abs(pp.kli - mp.kli) + abs(pp.sich - mp.sich)) / 6;
    if d < 1.0 and not (pid = any(ids)) then ids := ids || pid; end if;
  end loop;
  select sum(seats) into tot from parties where id = any(ids);
  select current_day into today from game_state where id = 1;
  update party_stats s set longest_gov_days = greatest(s.longest_gov_days, today - c.formed_day)
    from coalitions c where c.ended_day is null and s.party_id = c.chancellor_party_id;
  update coalitions set ended_day = today where ended_day is null;
  insert into coalitions (election_id, chancellor_party_id, party_ids, seats, formed_day)
    values (eid, me, ids, tot, today) returning id into cid;
  update party_stats set chancellorships = chancellorships + 1 where party_id = me;
  return cid;
end $$;
revoke all on function form_coalition(uuid[]) from public;
grant execute on function form_coalition(uuid[]) to authenticated;

-- 5) Kanzler: Sonderdebatten ausrufen und Themen setzen
create or replace function i_am_chancellor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from coalitions c
                 where c.ended_day is null and c.chancellor_party_id = my_party_id())
$$;

create or replace function debate_special_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
declare d int;
begin
  if auth.role() = 'authenticated' then
    select current_day into d from game_state where id = 1;
    if exists (select 1 from debates where is_special and opened_by_party_id = my_party_id() and opened_day > d - 3) then
      raise exception 'Sonderdebatten sind nur alle 3 Tage möglich.';
    end if;
    new.is_special := true;
    new.opened_by_party_id := my_party_id();
    new.legislature := (d - 1) / 10 + 1;
    new.opened_day := d;
    new.closed_day := null;
    new.random_topics := '{}';
    new.number := coalesce((select max(number) from debates where legislature = new.legislature), 0) + 1;
  end if;
  return new;
end $$;
create trigger debates_special_defaults before insert on debates
  for each row execute function debate_special_defaults();

create policy debate_special_insert on debates for insert to authenticated
  with check (i_am_chancellor() and is_special);
create policy debate_topics_update on debates for update to authenticated
  using (i_am_chancellor() and closed_day is null) with check (i_am_chancellor());
revoke update on debates from authenticated;
grant update (chancellor_topics) on debates to authenticated;

-- 6) Logos
insert into storage.buckets (id, name, public) values ('party-logos', 'party-logos', true)
  on conflict do nothing;
create policy logo_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'party-logos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy logo_read on storage.objects for select using (bucket_id = 'party-logos');
