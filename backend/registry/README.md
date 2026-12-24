# 海南电机管理后台 · 广州单机试点

2026-12-16 已在 hainan_uplink 的 registry 下安装。保留原采集表和独立回放库。当前仅授权电脑使用 SSH 调用管理程序，未开放公网管理 API。管理程序不含私钥，依赖本机已核验的主机记录和 SSH 身份。此方式仅限内部试点，不能作为多人账号隔离。

## 原单机版安装记录

多电机候选版须同步安装 [采集迁移及绑定核验](../uplink/README.md)，下文为此前单机版记录。

1. 备份数据库与旧 collector.cjs。预先建立同名 Linux 用户与 PostgreSQL 登录角色 hainan_registry，通过本机 peer 认证，授予 hainan_uplink 库 CONNECT。采集角色、voltage_snapshot 表需已存在。
2. 由数据库管理员对 hainan_uplink 执行一次 psql -X -1 -v ON_ERROR_STOP=1 -d hainan_uplink -f schema.sql。禁止重复初始化。verify.cjs 含验收写入，仅供隔离库。
3. 将 registry.cjs 安装到 /opt/hainan-registry/，由 hainan_registry 运行，使用 Node 和系统 pg 模块。先验证 list，再更新采集目录的 collector.cjs 并重启 hainan-uplink。检查 PILOT-301、未知码及原趋势接口，完成后重新备份。异常时恢复旧 collector.cjs 并重启，保留管理表。旧接口固定关联原试点，换绑后不得直接回退到旧映射。
4. 在本机使用 desktop/registry/build.ps1 构建。smoke.cjs 接收成品目录，默认只读。--qa 只供明确指向 check.cjs 和独立数据库的验收副本。

## 数据边界

电机编号、设备码固定。保存时在云端生成随机标识，后台绘制二维码，PNG 和打印共用同一标识。PILOT-301 是保留的联调码。二维码只能在小程序内识别，不能用于登录、授权或控制。

采集进程通过 registry.scan 读取映射。只有初始 C-301 绑定关联原上报源。换绑会封存旧关系，当前状态返回 unlinked，不自动激活新通道。原订阅和历史趋势仍按原试点来源记录，扩展多设备前须按实际采集通道区分样本与历史归属。模板和采集配置仅记录计划，当前过期时间仍为 30 秒。未确认倍率留空。

管理记录和采集数据随 hainan_uplink 一起备份。恢复时需另行准备角色和服务文件。扫码接口只在服务器本机提供，微信真机联调另需配置合法 HTTPS 入口和 AppID。
