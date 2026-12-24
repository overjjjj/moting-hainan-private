-- Apply once after history.sql and registry/schema.sql. Legacy samples stay unattributed.
ALTER TABLE voltage_samples ADD COLUMN binding_id uuid REFERENCES registry.bindings;
CREATE INDEX binding_time ON voltage_samples(binding_id,source,received DESC,sample_id DESC);
CREATE UNIQUE INDEX active_topic_station ON registry.bindings(topic,station)
 WHERE active_feed AND ended_at IS NULL;
CREATE VIEW registry.routes AS
 SELECT m.id,m.code,b.binding_id,b.topic,b.station,b.gateway,b.port
 FROM registry.motors m LEFT JOIN registry.bindings b
 ON b.motor=m.id AND b.ended_at IS NULL AND b.active_feed;
GRANT SELECT ON registry.routes TO hainan_uplink;
CREATE VIEW registry.last_report AS
 SELECT b.binding_id,(SELECT received::float8 FROM voltage_samples s
 WHERE s.binding_id=b.binding_id AND source='public-mqtt'
 ORDER BY received DESC,sample_id DESC LIMIT 1) AS received
 FROM registry.bindings b WHERE ended_at IS NULL AND active_feed;
GRANT SELECT ON registry.last_report TO hainan_registry;
REVOKE SELECT ON public.voltage_snapshot FROM hainan_registry;


-- Invoker rights only. The read client and ordinary registry user cannot activate a feed.
CREATE FUNCTION registry.confirm_voltage_feed(
 expected_motor text, expected_binding uuid, expected_gateway text, expected_port int,
 expected_station int, expected_topic text
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(301,1216);
 UPDATE registry.bindings b SET active_feed=true
 FROM registry.motors m
 WHERE m.id=b.motor AND b.motor=expected_motor AND b.binding_id=expected_binding
 AND b.gateway=expected_gateway AND b.port=expected_port AND b.station=expected_station
 AND b.topic=expected_topic AND b.ended_at IS NULL AND NOT b.active_feed
 AND m.family='30100000-0000-4000-8000-000000000001' AND m.version=1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Channel or voltage profile mismatch'; END IF;
 INSERT INTO registry.changes(kind,target,detail)
 VALUES('confirm_voltage_feed',expected_motor,jsonb_build_object('binding',expected_binding));
END;
$$;
REVOKE ALL ON FUNCTION registry.confirm_voltage_feed(text,uuid,text,int,int,text) FROM PUBLIC;
