begin;
do $$
declare h uuid; other uuid; c uuid; l uuid; rev timestamptz;
begin
  perform test.mk_users(1);
  perform test.as_user(1);
  h := public.create_household('Home');
  other := public.create_household('Other');
  insert into public.cellars(household_id,name) values (h,'Home') returning id into c;
  insert into public.cellar_locations(household_id,cellar_id,label) values (h,c,'Rack') returning id, updated_at into l, rev;
  perform test.rec('structure, appearance, index and zone writes require the server',
    (select bool_and(not has_column_privilege('authenticated','public.cellar_locations',col,'insert,update'))
       from unnest(array['template','slot_semantics','cell_capacity','appearance']) col)
    and not has_column_privilege('authenticated','public.bottles','loc_index','insert,update')
    and not has_any_column_privilege('authenticated','public.cellar_location_zones','insert,update')
    and not has_table_privilege('authenticated','public.cellar_location_zones','delete'));
  perform test.rec('both saves and indexed swap are restricted to the server',
    (select count(*)=3 and bool_and(has_function_privilege('service_role',oid,'execute')
           and not has_function_privilege('authenticated',oid,'execute')
           and not has_function_privilege('anon',oid,'execute'))
       from pg_proc where pronamespace='public'::regnamespace
        and proname in ('swap_bottles_v2','save_storage_layout','save_storage_layout_v2')));
  perform test.rec('a member cannot change a template or insert a zone directly',
    test.denied(format('update public.cellar_locations set template=''rack_classic'', slot_semantics=''depth'' where id=%L',l))
    and test.denied(format('insert into public.cellar_location_zones(location_id,household_id,zone_index,from_row,to_row,purpose)
                            values (%L,%L,1,1,1,''storage'')',l,h)));
  perform test.as_service();
  perform test.rec('server can save a matching revision',
    public.save_storage_layout_v2(h,l,'rack','rack_classic','depth',4::smallint,4::smallint,1::smallint,null,'[]',rev)='saved');
  perform test.rec('the server role writes a place only under its own household',
    public.save_storage_layout_v2(other,l,'rack','rack_classic','depth',4::smallint,4::smallint,1::smallint,null,'[]',rev)='not_found'
    and public.save_storage_layout(other,l,'rack','rack_classic','depth',4::smallint,4::smallint,1::smallint,null,'[]')='not_found');
  perform test.rec('the previous revision is now stale',
    public.save_storage_layout_v2(h,l,'rack','rack_classic','depth',5::smallint,4::smallint,1::smallint,null,'[]',rev)='stale');
  perform test.as_user(1);
  perform test.rec('a member can read and rename the place but a templated resize needs validation',
    (select template='rack_classic' from public.cellar_locations where id=l)
    and test.affected(format('update public.cellar_locations set label=''New'' where id=%L',l))=1
    and test.error_of(format('update public.cellar_locations set grid_rows=5 where id=%L',l)) like '42501:%');
end $$;
rollback;
