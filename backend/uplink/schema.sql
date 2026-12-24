REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE TABLE voltage_snapshot(
 source text PRIMARY KEY CHECK(source IN ('public-mqtt','local-test')),
 received bigint NOT NULL,
 bus_raw integer NOT NULL CHECK(bus_raw BETWEEN 0 AND 65535),
 out_raw integer NOT NULL CHECK(out_raw BETWEEN 0 AND 65535),
 frames bigint NOT NULL CHECK(frames>0)
);
GRANT SELECT,INSERT,UPDATE ON voltage_snapshot TO hainan_uplink;
