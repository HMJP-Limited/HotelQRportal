-- Append-only kitchen log. Operational acknowledgments never post a sale or a payment.
CREATE TABLE kitchen_log (
 id text primary key default gen_random_uuid()::text,
 site text not null references outlets(id) on delete cascade,
 subject text not null, action text not null, actor text,
 detail jsonb not null default '{}', created timestamptz not null default clock_timestamp()
);
CREATE INDEX kitchen_history ON kitchen_log(site,subject,created desc);
CREATE INDEX kitchen_stream ON kitchen_log(site,action,created desc);
CREATE FUNCTION kitchen_change_alert() RETURNS trigger LANGUAGE plpgsql AS $$
declare ref text; msg text; kind text;
begin
 if TG_TABLE_NAME='orders' then
  if new.status=old.status or new.status not in ('voided','rejected','cancelled') then return new;end if;
  ref:=new.id;kind:='cancel';msg:=coalesce(new."cancelReason",new.status);
 elsif TG_OP='INSERT' then
  ref:=new."orderId";kind:='amend';msg:=concat('Added ',new."menuItemSnapshot"->>'name',' × ',new.quantity,' ',new."menuItemSnapshot"->>'notes');
 elsif TG_OP='DELETE' then
  ref:=old."orderId";kind:='amend';msg:=concat('Removed ',old."menuItemSnapshot"->>'name',' × ',old.quantity);
 else
  if new.quantity=old.quantity and new."menuItemSnapshot"=old."menuItemSnapshot" and not (new.status<>old.status and new.status in ('cancelled','voided')) then return new;end if;
  ref:=new."orderId";kind:='amend';
  msg:=concat(old."menuItemSnapshot"->>'name',' × ',old.quantity,' → ',new."menuItemSnapshot"->>'name',' × ',new.quantity,' ',new.status,' ',new."menuItemSnapshot"->>'notes');
 end if;
 insert into kitchen_log(site,subject,action,detail)
 select coalesce(t.destination,o."outletId"),coalesce(t.id,o.id),kind,jsonb_build_object('number',o.number,'note',msg)
 from orders o left join prep_tickets t on t.order_id=o.id
 where o.id=ref and (TG_OP<>'INSERT' or o.xmin::text<>pg_current_xact_id()::text)
 and not o."isSynthetic" and (o."acceptedAt" is not null or t.accepted_at is not null)
 and (t.id is null or t.archived_at is null)
 and (kind='cancel' or t.id is null or t.lines @> jsonb_build_array(jsonb_build_object('id',coalesce(new.id,old.id))));
 return new;
end $$;
CREATE TRIGGER kitchen_stop AFTER UPDATE OF status ON orders FOR EACH ROW EXECUTE FUNCTION kitchen_change_alert();
CREATE TRIGGER kitchen_edit AFTER INSERT OR DELETE OR UPDATE OF quantity,status,"menuItemSnapshot" ON order_items FOR EACH ROW EXECUTE FUNCTION kitchen_change_alert();
