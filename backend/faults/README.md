# 三厂故障知识库 · 离线候选版

当前未部署。数据库依赖顺序为 uplink/schema.sql、uplink/history.sql、registry/schema.sql、uplink/routes.sql、faults/schema.sql。最后一步必须先于新版管理 CLI 和采集接口，在隔离副本事务内执行一次。模板版本经校对后才关联 fault_mapping。初始只关联 C 厂试点，A、B 模拟模板仅在测试内存库创建，不具备实际电压或报警采集能力。资料文件及 SHA-256 见 fault_profiles，PDF 页码见 fault_codes。

record.cjs 的 record(db,s) 需要独占数据库会话，输入为已核对的档案编号 id、绑定 UUID binding、资料摘要 revision、source、服务器接收毫秒 seen、已确认的寄存器 address 和数值 raw。B 厂还需同次 2820H 的 status，状态位清零时忽略旧报警号。原始报警字不换算面板号。相同毫秒或更早的同通道数据忽略。当前每个地址取最后一次有效结果，明确清零才恢复该地址下未恢复事件。首次事件关联此前 30 秒内最近的电压样本，未保存连续波形。超时、换绑不自动结案。

没有把无地址的单字被动回复接入 record。自动上报目前仅能确定两项电压。接入现场前须先确认协议版本、故障和恢复报文上下文、B 厂状态配对、多个故障的覆盖规则及 4G 通道归属。不得把模拟模板映射或本地样本上传。管理后台支持知识库新增、编辑及 Excel 预览导入。处理工单及通知尚未实现。

## 离线维护与后续迁移

当前交付的维护版以 admin.json 为初始样本，通过 Electron 的 userData 目录持久化 fault-library.json，逐次保留变更记录，并备份上一次保存。不写入云端。测试使用独立 user-data-dir，禁止以交付用户的真实目录执行写入验收。

PostgreSQL 候选版在 schema.sql 后一次执行 maintenance.sql，部署 registry/book.cjs 与 registry.cjs。登记的协议型号固定，主键不可改。库表以 edit_seq 防止旧预览覆盖后续改动。以 registry.changes 记录每次修改的前后值。更换固件或协议版本应重新核对映射。已核实的准确原始字可供后续解码，面板示例不能自动推算 2821。历史报告不会随字典修改。

构建时使用 desktop/registry/build.ps1 并指定 -ExcelJS 为 exceljs 4.4.0 的包目录。运行环境只需随包的浏览器版脚本及许可证。离线版须传 -OfflineSample。单次限 500 条，5 MB。模板保留首行和 A 列空白，B5:M5 为表头，B6:M505 是导入区域。

在安装 @electric-sql/pglite 0.3.14 的本机执行 node backend/faults/test.cjs 可重建内存测试库。可选空输出目录导出 admin.json 和 fleet.json，分别作为 desktop/registry/build.ps1 和 desktop/cloud301/build.ps1 的 OfflineSample。微信离线副本通过 config.js 加载 fleet 样本，原项目默认无模拟包。管理端测试用 desktop/registry/fault-smoke.cjs，跨端测试用 desktop/cloud301/offline-smoke.cjs 加目录和 --faults。
