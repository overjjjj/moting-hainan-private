// Build a fresh, replay-only snapshot. Never open the workstation's persistent databases.
const {open}=require('../store.cjs');
const {replay}=require('../isf.cjs');
const db=open(':memory:','replay');
const added=db.ingest(replay());
if(!added||db.ingest(replay())!==0)throw Error('回放去重失败');
const tables=db.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid");
if(tables.length!==20)throw Error('请核对试点表结构');
const quote=v=>"'"+JSON.stringify(v).replaceAll("'","''")+"'";
console.log(`BEGIN;
SET LOCAL standard_conforming_strings=on;
LOCK TABLE acquisition_plans IN EXCLUSIVE MODE;
SELECT NOT EXISTS(SELECT FROM acquisition_plans) AS empty \\gset
\\if :empty`);
for(const {name} of tables){
 const rows=db.all('SELECT * FROM '+name);
 if(rows.length)console.log(`INSERT INTO ${name} SELECT * FROM json_populate_recordset(NULL::${name},${quote(rows)});`);
}
console.log(`SELECT setval(pg_get_serial_sequence('audit_logs','audit_id'),max(audit_id)) FROM audit_logs;
\\endif
DO $check$
BEGIN
 IF NOT EXISTS(SELECT FROM acquisition_plans WHERE mode='replay' AND device_id='C-301' AND binding_id='pilot-301')
 OR NOT EXISTS(SELECT FROM module_bindings WHERE binding_id='pilot-301' AND station=1 AND channel_id='G301-1' AND unbound_at IS NULL)
 THEN RAISE EXCEPTION 'not the C-301 replay binding'; END IF;`);
for(const name of ['telemetry_samples','device_states','telemetry_rollups']){
 const rows=db.all('SELECT * FROM '+name);
 console.log(`IF (SELECT count(*) FROM ${name})<>${rows.length} OR EXISTS(
 SELECT * FROM json_populate_recordset(NULL::${name},${quote(rows)}) EXCEPT SELECT * FROM ${name})
 THEN RAISE EXCEPTION '${name} conflict'; END IF;`);
}
console.log('END $check$;\nCOMMIT;');
db.db.close();
