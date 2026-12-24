-- Install once after registry and uplink/routes.sql.
CREATE TABLE registry.fault_profiles(
 vendor text PRIMARY KEY, model text NOT NULL, manual text NOT NULL, revision text UNIQUE NOT NULL
);
INSERT INTO registry.fault_profiles VALUES
('A','PFC25M','A厂变频器通讯协议(1).pdf','2e8048d000faa9a7b4abca0bb83f39371fa302da8b999e01d561101af9bf8458'),
('B','北京伺服驱动器','G3_modbus_V120(1).pdf','79893998c2241b2e6ed00ff92920bb604cdbfd41204601902936ca71d9c4e383'),
('C','ISF100B','ISF100B驱动器-modbus通讯说明.pdf','f8ce875589eb1924a16469b9525c44a291df3f7cfbc7e7039638592a982bd415');
CREATE TABLE registry.fault_codes(
 vendor text REFERENCES registry.fault_profiles, address text, code text, title text NOT NULL,
 page int NOT NULL, PRIMARY KEY(vendor,address,code)
);
INSERT INTO registry.fault_codes VALUES
('A','8000','0000','无故障',3),
('A','8000','0002','加速过电流',3),
('A','8000','0003','减速过电流',3),
('A','8000','0004','恒速过电流',3),
('A','8000','0005','加速过电压',3),
('A','8000','0006','减速过电压',3),
('A','8000','0007','恒速过电压',3),
('A','8000','0009','欠压故障',3),
('A','8000','000A','驱动器过载',3),
('A','8000','000B','电机过载',3),
('A','8000','000C','输入缺相',3),
('A','8000','000D','输出缺相',3),
('A','8000','000E','驱动器过热',3),
('A','8000','000F','外部故障',3),
('A','8000','0010','通讯异常',3),
('A','8000','0012','电流检测故障',3),
('A','8000','0013','电机参数辨识故障',3),
('A','8000','0015','参数读写异常',3),
('A','8000','0017','电机对地短路故障',3),
('A','8000','001A','运行时间到达',3),
('A','8000','001B','用户自定义故障 1',3),
('A','8000','001C','用户自定义故障 2',3),
('A','8000','001D','上电时间到达',3),
('A','8000','001F','PID 反馈异常',3),
('A','8000','0028','快速限流故障',4),
('A','8000','002A','速度偏差过大',4),
('A','8000','0033','初始位置错误',4),
('A','8000','0034','位置同步控制偏差过大',4),
('A','8000','0035','定位控制偏差过大',4),
('A','8001','0000','无故障',4),
('A','8001','0001','密码错误',4),
('A','8001','0002','命令码错误',4),
('A','8001','0003','CRC 校验错误',4),
('A','8001','0004','无效地址',4),
('A','8001','0005','无效参数',4),
('A','8001','0006','参数更改无效',4),
('A','8001','0007','系统被锁定',4),
('A','8001','0008','正在 EEPROM 操作',4),
('C','8000','0000','无故障',9),
('C','8000','0001','保留',9),
('C','8000','0002','加速过电流',9),
('C','8000','0003','减速过电流',9),
('C','8000','0004','恒速过电流',9),
('C','8000','0005','加速过电压',9),
('C','8000','0006','减速过电压',9),
('C','8000','0007','恒速过电压',9),
('C','8000','0008','缓冲电阻过载故障',9),
('C','8000','0009','欠压故障',9),
('C','8000','000A','伺服驱动器过载',9),
('C','8000','000B','电机过载',9),
('C','8000','000C','输入缺相',9),
('C','8000','000D','输出缺相',9),
('C','8000','000E','模块过热',9),
('C','8000','000F','外部故障',9),
('C','8000','0010','通讯异常',9),
('C','8000','0011','接触器异常',9),
('C','8000','0012','电流检测故障',9),
('C','8000','0013','电机调谐故障',9),
('C','8000','0014','编码器/PG卡故障',9),
('C','8000','0015','参数读写异常',9),
('C','8000','0016','伺服驱动器硬件故障',9),
('C','8000','0017','电机对地短路故障',9),
('C','8000','0018','保留',9),
('C','8000','0019','保留',9),
('C','8000','001A','运行时间到达',9),
('C','8000','001B','用户自定义故障1',9),
('C','8000','001C','用户自定义故障2',9),
('C','8000','001D','上电时间到达',9),
('C','8000','001E','掉载',9),
('C','8000','001F','运行时PID反馈丢失',9),
('C','8000','0028','快速限流超时故障',9),
('C','8000','0029','运行时切换电机故障',9),
('C','8000','002A','速度偏差过大',9),
('C','8000','002B','电机超速度',9),
('C','8000','002D','电机过温',9),
('C','8000','005A','编码器线数设定错误',9),
('C','8000','005B','未接编码器',9),
('C','8000','005C','初始位置错误',9),
('C','8000','005E','速度反馈错误',9),
('C','8001','0000','无故障',10),
('C','8001','0001','密码错误',10),
('C','8001','0002','命令码错误',10),
('C','8001','0003','CRC校验错误',10),
('C','8001','0004','无效地址',10),
('C','8001','0005','无效参数',10),
('C','8001','0006','参数更改无效',10),
('C','8001','0007','系统被锁定',10),
('C','8001','0008','正在EEPROM操作',10),
('B','2820','bit7=0','无报警',18),
('B','2820','bit7=1','报警中',18),
('B','2821','00xx','通用功能报警 C.xx',19),
('B','2821','01xx','轴控制报警 A.xx',19),
('B','面板','A.46','编码器零点检测超时',27);
-- A template version must be explicitly matched to a reviewed protocol revision.
CREATE TABLE registry.fault_mapping(
 family uuid, version int, vendor text REFERENCES registry.fault_profiles,
 PRIMARY KEY(family,version), FOREIGN KEY(family,version) REFERENCES registry.templates
);
INSERT INTO registry.fault_mapping VALUES ('30100000-0000-4000-8000-000000000001',1,'C');
CREATE VIEW registry.fault_book AS
 SELECT c.*,p.model,p.manual,p.revision FROM registry.fault_codes c JOIN registry.fault_profiles p USING(vendor);
CREATE VIEW registry.fault_routes AS
 SELECT r.*,m.profile->>'location' AS location,f.vendor,p.model,p.revision
 FROM registry.routes r JOIN registry.motors m ON m.id=r.id
 JOIN registry.fault_mapping f ON (m.family,m.version)=(f.family,f.version)
 JOIN registry.fault_profiles p USING(vendor) WHERE r.binding_id IS NOT NULL;
CREATE TABLE registry.fault_state(
 binding_id uuid REFERENCES registry.bindings, source text CHECK(source IN ('public-mqtt','local-test')),
 revision text REFERENCES registry.fault_profiles(revision), address text, seen bigint NOT NULL,
 report jsonb NOT NULL, PRIMARY KEY(binding_id,source,revision,address)
);
CREATE TABLE registry.alarms(
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 binding_id uuid REFERENCES registry.bindings, motor text NOT NULL, source text NOT NULL,
 revision text REFERENCES registry.fault_profiles(revision), address text NOT NULL, code text NOT NULL,
 started bigint NOT NULL,last_seen bigint NOT NULL,hits int NOT NULL DEFAULT 1,
 recovered bigint, report jsonb NOT NULL, snapshot jsonb NOT NULL
);
CREATE UNIQUE INDEX one_open_alarm ON registry.alarms(binding_id,source,revision,address,code) WHERE recovered IS NULL;
CREATE VIEW registry.current_faults AS
 SELECT s.binding_id,s.source,jsonb_agg(s.report ORDER BY s.address) AS reports
 FROM registry.fault_state s JOIN registry.fault_routes r USING(binding_id,revision)
 GROUP BY s.binding_id,s.source;
GRANT SELECT ON registry.fault_book,registry.alarms TO hainan_registry;
GRANT SELECT ON registry.fault_book,registry.fault_routes,registry.current_faults TO hainan_uplink;
GRANT SELECT,INSERT,UPDATE(seen,report) ON registry.fault_state TO hainan_uplink;
GRANT SELECT,INSERT,UPDATE(last_seen,hits,recovered) ON registry.alarms TO hainan_uplink;
