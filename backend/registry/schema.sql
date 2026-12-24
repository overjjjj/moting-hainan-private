CREATE SCHEMA registry;
CREATE TABLE registry.templates(
 family uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 manufacturer text NOT NULL, model text NOT NULL, protocol text NOT NULL,
 metrics jsonb NOT NULL,PRIMARY KEY(family,version), UNIQUE(manufacturer,model,version)
);
CREATE TABLE registry.motors(
 id text PRIMARY KEY, name text NOT NULL,
 code text UNIQUE NOT NULL DEFAULT ('HN1-'||replace(gen_random_uuid()::text,'-','')),
 revision integer NOT NULL DEFAULT 1, profile jsonb NOT NULL, configuration jsonb NOT NULL,
 family uuid NOT NULL, version integer NOT NULL,
 FOREIGN KEY(family,version) REFERENCES registry.templates
);
CREATE TABLE registry.bindings(
 binding_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), motor text NOT NULL REFERENCES registry.motors,
 gateway text NOT NULL, port integer NOT NULL CHECK(port>0), station integer NOT NULL CHECK(station BETWEEN 1 AND 247),
 drive_sn text NOT NULL, baud integer NOT NULL, framing text NOT NULL, topic text NOT NULL,
 active_feed boolean NOT NULL DEFAULT false,
 bound_at timestamptz DEFAULT clock_timestamp(), ended_at timestamptz
);
CREATE UNIQUE INDEX one_station ON registry.bindings(gateway,port,station) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX one_motor ON registry.bindings(motor) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX one_drive ON registry.bindings(drive_sn) WHERE ended_at IS NULL AND drive_sn<>'';
CREATE TABLE registry.changes(
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, changed_at timestamptz DEFAULT clock_timestamp(),
 actor text DEFAULT current_user, kind text NOT NULL, target text NOT NULL, detail jsonb NOT NULL
);
INSERT INTO registry.templates VALUES ('30100000-0000-4000-8000-000000000001',1,'C厂','ISF100B','Modbus RTU',
 '[["bus","母线电压","1002","V",0.1],["out","输出电压","1003","",null],["hz","运行频率","1001","",null],["current","输出电流","1004","",null],["rpm","转速","1007","",null],["state","运行状态","3000","状态码",null],["fault","故障代码","8000","代码",null]]');
INSERT INTO registry.motors(id,name,code,profile,configuration,family,version)
 VALUES('C-301','联调电机','PILOT-301','{}','{"mode":"被动上报","metrics":["bus","out"],"expires":30}','30100000-0000-4000-8000-000000000001',1);
INSERT INTO registry.bindings(motor,gateway,port,station,drive_sn,baud,framing,topic,active_feed)
 VALUES('C-301','G301',1,1,'',9600,'8N1','isf/301/up',true);
CREATE VIEW registry.scan AS SELECT m.id,m.code,coalesce(b.active_feed,false) AS linked
 FROM registry.motors m LEFT JOIN registry.bindings b ON b.motor=m.id AND b.ended_at IS NULL;
GRANT USAGE ON SCHEMA registry TO hainan_registry,hainan_uplink;
GRANT SELECT ON registry.scan TO hainan_uplink;
GRANT SELECT ON public.voltage_snapshot TO hainan_registry;
GRANT SELECT,INSERT ON registry.templates,registry.changes TO hainan_registry;
GRANT SELECT,INSERT,UPDATE(name,profile,configuration,family,version,revision) ON registry.motors TO hainan_registry;
GRANT SELECT,INSERT(motor,gateway,port,station,drive_sn,baud,framing,topic),UPDATE(ended_at) ON registry.bindings TO hainan_registry;
