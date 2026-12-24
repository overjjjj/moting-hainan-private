# C-301 云端历史回放试点

2026-12-15 在广州测试机部署。仅使用 12 月 14 日的实测日志，不读本机持久化 SQLite 库，不包含助手快照、既有扫码授权或现场连接。此版本只验证固定设备和三类测试身份，不能用于生产登录、现场入库或设备操作。

## 重建与核对

1. 使用 Node 24 在此目录运行 `node replay-sql.cjs > seed.sql`，保存 UTF-8 输出。程序通过原有 store.cjs、isf.cjs 和 replay.txt 在内存中重建回放，检查去重后生成 psql 输入。不要提交生成的 SQL 文件。
2. 服务端使用 PostgreSQL 16 和 Ubuntu 的 node-pg。系统用户与 PostgreSQL 登录角色均为 hainan_api，使用本机 Unix 套接字与 peer 认证。空库 hainan_replay 由 postgres 持有，取消 PUBLIC 的数据库权限，仅给服务角色 CONNECT。
3. 在空库中用管理员依次执行 schema.sql、grants.sql 和 seed.sql，使用 psql 的 -X -v ON_ERROR_STOP=1。前两项只执行一次。seed.sql 在事务中导入，重复执行时对比样本、状态、汇总并拒绝不一致的数据，不执行增量采集。时间戳和序号使用 BIGINT，保留毫秒，JSON 文本沿用原试点字段。
4. 将 api.cjs、verify.cjs 安装到 /opt/hainan-api，将 hainan-api.service 安装到 /etc/systemd/system。Nginx 的 127.0.0.1:8080/api/ 保留原路径转至 127.0.0.1:3000。运行 systemctl daemon-reload 和 systemctl enable --now hainan-api。
5. 每次启动重新生成三个短期测试身份，凭据只保存在服务用户专用运行目录。请求使用 Bearer 身份，禁止把凭据放在 URL、日志或前端源码里。服务重启后旧凭据失效，已写入的扫码关系保留。不要直接向公网发布此服务。

## 接口与验收

前缀为 /api/v1。GET /overview、/devices、/me/devices 返回可见设备、权限、指标及核验状态。GET /devices/C-301/state 返回分项值和时间、版本、接收时间、质量和来源。source=replay、live=false、measured=null、connection_state=unknown。母线按现有样例换算，其他未核倍率保留原值，故障 99 含义待确认。

监控及后台可以 GET /devices/C-301/trend?metric=bus&sec=30，支持 30 或 180 秒，最多 120 个非空时段。GET /audit 仅后台可读。mini 身份 POST /scans 提交纯文本 PILOT-301，仅增加扫码查看关系与审计，无历史或控制权限。扫码用户均为同一个试点身份，接微信前需改为独立会话。

在 /opt/hainan-api 下运行 `sudo -u hainan_api env NODE_PATH=/usr/share/nodejs /usr/local/bin/node verify.cjs` 检查 Nginx 和未扫码初始库。加 --copy 只对由未扫码备份还原的 hainan_replay_verify 验证库运行，测试会写入扫码关系，重测前需用干净副本。

本次验证的 20 表含 24 条采样（3 条七项、21 条双电压）、12 条汇总、24 条待投递事件、1 条状态。重复导入数量一致，原库扫码记录为 0。副本双扫码只记一次。服务重启前后代理检查通过。事件尚无消费者，未测试整机重启。

本次同机备份为 /home/ubuntu/hn-stage-1215/hainan_replay_1215.dump，已用 pg_restore 在验证库完成恢复。SHA-256 为 d8fbce735a1f9653c09bd674cd8be2907eee6aec9d5144fcd6391b0a034cda38。正式运行前另做异机定时备份。需要停用时运行 systemctl disable --now hainan-api，保留数据库与备份，原 Windows 试点独立运行。
