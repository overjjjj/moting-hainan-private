-- Apply once after schema.sql, in a transaction. Do not invent prior samples.
CREATE TABLE voltage_samples (
 sample_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 source text NOT NULL CHECK (source IN ('public-mqtt','local-test')),
 received bigint NOT NULL CHECK (received>0),
 bus_raw integer NOT NULL CHECK (bus_raw BETWEEN 0 AND 65535),
 out_raw integer NOT NULL CHECK (out_raw BETWEEN 0 AND 65535)
);
CREATE INDEX voltage_time ON voltage_samples(source,received DESC);
GRANT SELECT,INSERT ON voltage_samples TO hainan_uplink;
