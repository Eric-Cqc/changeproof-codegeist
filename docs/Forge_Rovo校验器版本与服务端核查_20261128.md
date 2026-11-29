# Forge `app.rovo` 校验冲突：版本与执行路径核查

核查：2026-11-28。**更正：先前结果是直接调用 `@forge/manifest` 独立消费者校验器的本地 schema 失败；没有运行过 `forge lint`，不能称 CLI 真实 lint 已失败，也不能判断 Atlassian 服务端接受或拒绝此清单。**

## 已确认

1. 本机已存在的临时工具包中 `@forge/cli` 为 16.0.0，所用 `@forge/manifest` 为 13.9.1。npm 官方注册表实时元数据显示二者分别于 2026-11-23 02:11:56 UTC 与 01:45:08 UTC 发布；查询时二者仍是各自 latest。独立包的 `manifest-schema.json` 的 `AppSchema` 不含 `rovo` 且 `additionalProperties: false`，所以先前本地独立校验报 `app should NOT have additional property 'rovo'`。Node 24.18.0 未满足该 CLI 声明的 24.x 下限 24.22.1，完整 CLI 执行也未验证。
2. [Atlassian 2026-11-27 官方公告](https://developer.atlassian.com/changelog/?rl_entry=05dc981d1220)新引入 `app.rovo`，用于 `rovo:skill` 或 `rovo:mcp` 的发现元数据，要求字段包括 tag、description 和 keywords；公告说明 2027-01-05 起开始强制实施。当前[官方 manifest 文档](https://developer.atlassian.com/platform/forge/manifest-reference/)和 [Rovo Skill 文档](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-skill/)列出该字段。已安装包在公告四天前发布，时间顺序与本地 schema 缺字段一致；这**支持版本滞后的解释，但不证明 Atlassian 的服务端实际行为或发布安排**。
3. 本地 `@forge/manifest` 的官方 CHANGELOG 自 13.9.0 明写 CLI 清单 schema 校验移至服务端，同时保留给包消费者的 schema 校验。只读检查 CLI 16.0.0 及 `@forge/lint` 源码：`lint-controller` 使用 `both` 模式；本地 manifest-linter 创建 processor 时调用 `withoutSchemaValidation()`；server-side linter 使用 GraphQL 创建上传地址、上传清单并请求部署前检查。也就是说，直接调用独立包默认 schema 与真实 `forge lint` 并不等价；不能用该直接调用判断 CLI 服务端 lint 的结果。

## 下一步与边界

保留现有 `app.rovo`，不为消除离线旧 schema 错误而修改正式清单。要确认真正的 CLI 及服务端表现，需要受支持的 Node、实际 Forge 项目与具备权限的账号，并按用户授权使用会上传清单的正式 lint/部署前检查；当前没有登录、注册、上传清单、运行正式 `forge lint` 或部署。也不能假设此版本最终一定被服务端接受。原报告中的诊断性删字段副本仅说明旧本地 schema 结果，不是推荐配置。

本次只读取既有临时工具包源码及官方公开资料，未删除或改动此前被自动审查拒绝清理的目录、未安装新包或修改项目清单。比赛适用版本、账号能力、产品价值及实际参赛资格仍待核实。
