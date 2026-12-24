-- Apply after faults/schema.sql. Existing code identities and historical reports are immutable.
ALTER TABLE registry.fault_codes
 ADD COLUMN extra jsonb NOT NULL DEFAULT '{}',
 ADD COLUMN edit_seq integer NOT NULL DEFAULT 1,
 ALTER COLUMN page DROP NOT NULL;
CREATE OR REPLACE VIEW registry.fault_book AS
 SELECT c.vendor,c.address,c.code,c.title,c.page,p.model,p.manual,p.revision,c.extra,c.edit_seq
 FROM registry.fault_codes c JOIN registry.fault_profiles p USING(vendor);
GRANT INSERT(vendor,address,code,title,page,extra),UPDATE(title,page,extra,edit_seq),SELECT
 ON registry.fault_codes TO hainan_registry;
