do $$
declare t text; n bigint; d text;
begin
for t in select tablename from pg_tables where schemaname='public' order by tablename loop
 execute format('select count(*),encode(sha256(convert_to(coalesce(string_agg(rh,'','' order by rh),''''),''UTF8'')),''hex'') from (select encode(sha256(convert_to(to_jsonb(r)::text,''UTF8'')),''hex'') rh from public.%I r) rows',t) into n,d;
 raise notice 'CHECK|%|%|%',t,n,d;
end loop;
end$$;
