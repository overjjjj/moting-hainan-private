# 多电机被动电压上报 · 离线候选版

本次未切换云端。以下顺序适用于下一轮独立验收环境。先备份，再依次安装 schema.sql、history.sql、../registry/schema.sql 和 routes.sql。已有前三项时只在事务中安装一次 routes.sql。必须同步更新 backend/registry/registry.cjs、backend/isf.cjs 和采集服务，旧版管理脚本依赖原快照权限。原始样本保留，未归属绑定的旧记录不会自动划入任何电机。

后台建档和绑定只登记计划。核对 4G 模块对应网关、通道、站号、独占上行主题及双字自动电压报文后，由数据库运维角色调用 registry.confirm_voltage_feed，依次传入电机号、当前绑定 UUID、网关、通道、站号和主题。仅接受试点预置的 C 厂 ISF100B V1。确认记录写入变更日志，普通管理账号无此权限。确认后需重启采集进程重新订阅。换绑或解绑立即阻断旧读数，新绑定需重新核验。切换前应确保同一主题和站号无旧设备继续上报。公共 MQTT 无法区分伪造报文或新连接上迟到的旧报文。

电脑监控使用私有套接字 GET /api/v1/fleet，授权电脑需具备对应只读调用权限。小程序只接收单机当前值和回显设备码，不返回绑定、网关和历史。监控每 3 秒、小程序每 5 秒读取，30 秒过期。设备码不是访问凭证。

离线验证可在 Node 24 的测试环境安装 @electric-sql/pglite 0.3.14 后运行 node offline-test.cjs，参数可指定新建的临时 JSON 输出文件交由 desktop/cloud301/build.ps1 的 OfflineSample 使用。测试只创建内存 PostgreSQL 和本机回环 HTTP 服务，使用模拟报文，未运行 MQTT 客户端。

2026-12-16 起，启动新版扫码接口前必须先安装 [管理后台数据库](../registry/README.md)。PILOT-301 继续兼容，已建档但未接入采集的设备返回 unlinked，未知码返回 404。

2026-12-15 在广州测试机以 hainan-uplink.service 部署。调试助手 12 月 14 日的订阅记录与 V2.9 说明一致。服务器作为订阅端接入现有公共 MQTT 测试链路，不更改 4G 模块端点，不发送查询或控制。订阅成功不等于设备在线。该链路没有设备身份保证，只用于临时联调。

## 运行和验证

Ubuntu 24.04 使用 mosquitto-clients、node-pg 和 Node 24。系统用户与数据库角色为 hainan_uplink，经本机 Unix 套接字访问同名独立数据库。新库先执行 schema.sql，已有快照表的库跳过此步。管理员用 psql -1 -v ON_ERROR_STOP=1 在采集库执行一次 history.sql。将本目录的 collector.cjs、frames.cjs、routes.cjs、history.cjs 放在 /opt/hainan-uplink/uplink，原 backend/isf.cjs 放在上一级，安装 hainan-uplink.service，重载 systemd 并启用服务。停止试点可用 sudo systemctl disable --now hainan-uplink。原回放 API 不受影响。

- 按已确认的绑定订阅主题，初始为 isf/301/up，过滤保留消息，按每条消息内的完整标准或双字节长度报文检查站号、功能、长度和 CRC。无待答上下文时不认领单字状态或故障。只按已记录的双字上报模板提取母线和输出电压。消息内如有错帧，整条不采用。
- 每条有效消息按绑定 UUID 和来源逐帧写入 voltage_samples。按接收时间和样本序号取最新值，不再写旧 voltage_snapshot。每分钟日志为本进程累计值。没有现场采集时间和序号，不能去除所有重复，也不能证明设备身份。
- 服务器本机 POST http://127.0.0.1:3010/api/v1/mini/state，正文纯文本设备码，原机保留 PILOT-301。返回 unlinked、waiting、unverified 或 stale。测试暂按 30 秒过期，过期清空两项读数，不能据此判定失联。此码是测试标识，不能当作正式登录凭证。不可直接开放该接口。
- journalctl -u hainan-uplink 查看计数。核对厂家上电时间和面板电压，必要时核查模块正在使用的上行主题和自动上报周期。勿让两个程序并行轮询。
- 使用 --local-test 启动独立验证进程，仅连接本机代理并使用档案内的主题，使用 local-test 行和 3011 端口。2026-12-15 云端验证样本为 505.3 V，30 秒后旧值清空。未向外部主题发布。测试命令为 node --test test.cjs mini-test.cjs，后者在完整本地工程运行。

## 趋势查询

只在采集服务的私有运行目录提供 Unix 套接字。服务器运维人员可使用以下命令。该趋势入口不转发到 Nginx 或扫码接口。

```sh
sudo -u hainan_uplink curl -fsS --unix-socket /run/hainan-uplink/trend.sock 'http://localhost/api/v1/devices/C-301/trend?metric=bus&sec=30'
```

bus 为母线电压（V），out 为输出寄存器原值。sec 只支持 30 或 180。按服务器接收毫秒对齐，返回含当前时段在内的最近 120 个时段中的非空项，分别覆盖约 1 或 6 小时。每项含最低、最高、算术平均值与有效帧数。当前时段未结束，空档不得补零。历史明细暂不自动删除。

## 备份和恢复

backup.sh 与采集程序同目录，由 postgres 运行。安装 hainan-backup.service 和 hainan-backup.timer，预建 postgres 所有、权限 0700 的 /var/backups/hainan-pilot。启用 timer 后每天北京时间 03:10 分别备份采集库与回放库。目录名为 UTC 时间，未完成的目录保留 .partial 后缀。两库各自一致，不保证跨库同一瞬间。备份不含数据库角色和系统配置。

用 systemctl status hainan-backup.service 和 systemctl list-timers hainan-backup.timer 检查。以 postgres 身份进入指定备份目录运行 sha256sum -c SHA256SUMS，预建所需角色及独立空库后，用 pg_restore -1 -e -d 新库名 对应库名.dump 恢复。核对明细条数、最新值、权限及审计。禁止覆盖运行库。当前仅同机备份，无自动清理，需关注磁盘余量。

## 2026-12-15 部署验收（北京时间）

- 迁移前备份和原程序在部署用户的 hn-stage-1215/history 目录。history-test.cjs 仅用于恢复自升级前备份、已建空历史表的 hainan_uplink_check_1215，测试事务回滚。已通过同毫秒多帧、迟到、非法帧回滚、来源隔离、时间边界和两种分桶验证。
- 16:49:21 重启只读采集服务，16:49:23.372 首帧入历史。16:51:52.962 共 137 帧，6 个 30 秒时段合计 137 帧。现有桌面包解析器两次收到 630.4 V 和 629.8 V。扫码通道请求历史返回 404。
- 手动触发备份 20261215T084959Z。两库校验通过，分别还原到 hainan_uplink_restore_1215 和 hainan_replay_restore_1215。采集库 33 帧，最后原值及接收时间与快照吻合。回放库 20 表、24 条样本、12 条汇总、无扫码授权。原 Nginx 回放验收通过。定时任务首次计划为 12 月 16 日 03:10，尚未观察自然触发。
