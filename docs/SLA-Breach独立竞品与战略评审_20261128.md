# SLA-Breach：Codegeist 独立竞品与战略评审

日期：2026-11-28。状态：**不另立主项目；只允许小规模证伪，不增加正式开发承诺。** 评审对象来自 Gemini 的交接摘要：在变更发布前结合 Jira/Jira Service Management（JSM）客户 SLA 和关联变更，展示影响并建议阻断；设想 Forge、Teamwork Graph、Rovo。没有独立读取该 Gemini 报告全文，因此不把未提供的设计细节当事实。

## 给普通人的例子

系统管理员准备周五晚上升级支付服务。某客户合同承诺特定时间内服务可用，变更的计划维护窗口又可能碰上该承诺。管理员希望审批前看到受影响服务、适用合同条款、时间重叠的依据以及谁需要确认。**这是拟解决的问题，不代表本项目已能连接合同、判断风险或阻断发布。**

## 决定性发现：最强对手就是 Atlassian 自己

1. **Prevention Center（官方原生）**：Atlassian 公开描述该功能整合变更上下文、受影响服务及依赖、变更日历冲突、AI 风险分析、补救任务和人工审批；商业风险维度明确包含合同 SLA 罚款。对“发布前用 Rovo 给出客户 SLA 风险建议”的方向形成直接且强的替代压力。官方描述**不等于**我们已验证它自动计算每家客户的精确合同罚款、自动导入任意合同或覆盖所有边界；不能反向夸大竞品，也不能假称我们的功能领先。部分相关高级变更功能需 Premium/Enterprise，具体租户资格与访问条件仍待核验。[官方 Prevention Center](https://support.atlassian.com/jira-service-management-cloud/docs/incident-prevention-centre-in-service-collection/) · [风险洞察及版本说明](https://support.atlassian.com/jira-service-management-cloud/docs/what-are-risk-insights-in-change-management/)
2. **ServiceNow**：其官方变更工作区描述了把配置项、受影响服务和服务承诺关联到变更，并访问 SLA/可用性要求；其风险计算可按条件配置。这是企业用户的跨平台强替代，不证明其所有具体工作流免费或等同本提案。[变更工作区](https://www.servicenow.com/docs/r/it-service-management/service-operations-workspace/create-change-sow.html) · [风险条件](https://www.servicenow.com/docs/r/it-service-management/change-management/define-risk-and-impact-conditions.html)
3. **JSM 原生规则 + Marketplace**：Jira 自动化提供工单 SLA 接近或已经超时的触发器；SaaSJet 的 SLA Time and Report 描述了按工单类型/优先级管理计时、临近违约提醒和 Rovo 分析。它们针对工单 SLA 的现有计时与提醒，不应被写成已实现本提案全部“合同窗口+发布前”能力，但足以构成同权限对照基线。[官方触发器](https://support.atlassian.com/cloud-automation/docs/jira-automation-triggers/) · [Marketplace 产品页](https://marketplace.atlassian.com/apps/1220741/sla-time-and-report-for-jira-sla-management-compliance?hosting=cloud&tab=overview)
4. **公开代码仓库对照**：[Xsolla proactive-realtime-sla-tracking](https://github.com/xsolla/proactive-realtime-sla-tracking) README 描述用合同、Jira 事件和维护日历做客户 SLA 提取、人工确认、归因与预警，并展示源码目录。它是可检查的相邻方案，不证明本次已运行、已在客户生产中验证或可无条件复用；页面未见明确开源许可，应先核实许可再考虑使用代码。

## 最大概念风险：两种 SLA 不能混算

JSM 的 request SLA API 返回客户**请求的响应/解决时钟**及其周期、开始/结束和是否超时；合同中的**服务可用性承诺、计划维护排除条款和罚款**是不同指标。某工单快超时不自动说明客户合同可用性将违约；计划变更与时钟相交也不自动导致停机。只有拿到对应合同版本、客户—服务映射、变更影响、维护排除、时间/时区、计算窗口与事实依据，才能做有条件评估；否则输出“信息不足，需人工核实”。不能把模型的猜测、未审批合同提取或工单的剩余响应时间包装成确定的金额罚款或真实违约。[JSM Cloud SLA API](https://developer.atlassian.com/cloud/jira/service-desk/rest/api-group-request/) · [SLA 创建和周期说明](https://support.atlassian.com/jira-service-management-cloud/docs/create-an-sla/)

## 技术和赛事门槛

- JSM Cloud SLA 查询需要项目访问和对应 agent 权限；官方列出 `read:jira-work` 或更细的 `read:request.sla:jira-service-management`，权限和数据可见性还会限制结果。403、空结果或无 SLA 都不能等同“没有风险”。[官方 API](https://developer.atlassian.com/cloud/jira/service-desk/rest/api-group-request/)
- Teamwork Graph 属于 Preview；新应用应使用 curated 或已注册的 persisted Cypher，scope 必须覆盖所有读取对象，结果按用户权限过滤。缺少 scope 或未授权可能导致结果缺失，**空图不是安全证明**；图中能否得到客户—服务—合同链尚未在目标租户验证。[调用与权限](https://developer.atlassian.com/platform/teamwork-graph/call-the-teamwork-graph-api/) · [curated 查询](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/)
- 真正拦截 Jira **工作流状态迁移**可研究 Forge `jira:workflowValidator`，它是 Preview，需在相应工作流配置并验证；拦截 Jira transition 不自动等于拦截 GitHub、CI/CD 或生产环境发布。建议/提示、界面禁用和实际执行门禁必须分开演示。[官方 validator](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-workflow-validator/)
- Codegeist 截止北京时间 **2026-12-23 04:00**（官方 12-22 12:00 PST）。必须真实 Forge app、至少一个 Atlassian 产品/平台能力、可供评委安装的链接及配置说明；公开 YouTube 视频建议少于 5 分钟，评委无需观看超出部分。Rovo/Graph 奖项需对应实际模块/集成，命名不够。资格、真实租户安装、权限、安装链接和视频目前均未证明。[官方规则](https://codegeist2026.devpost.com/rules)

## 与现有 ChangeProof 的取舍

| | ChangeProof 当前已验证 | SLA-Breach 提案额外要求 |
|---|---|---|
| 用户决策 | 合成变更的证据是否齐全、审批是否可核 | 特定客户与服务的具体承诺是否可能受计划变更影响 |
| 当前能力 | 本地 28 项测试和 3 个模拟场景；缺证据保守阻断；未安装真实 Forge | 仅概念，尚无实时 JSM、合同、客户映射、Graph 或 SLA 评估的工程证据 |
| 风险 | 图片/任意文本语义及真实权限未验证；与原生 Prevention Center 就绪度分析重叠 | 在现有风险上新增合同条款、客户权限、归因和真实工作流阻断；与 Prevention Center 的商业风险模块直接重叠 |
| 选择 | 继续保留为待实证候选，但不能自称独特或投稿完成 | 不作为全新主线重写；若下述证据出现，再评估是否作为明确限定的数据能力并入 |

ChangeProof 的状态取自本机 `ADVERSARIAL_RETEST_20261128.md`；测试是合成快照/假 HTTP，不是 Jira 线上实测。两者都没有已证明的用户复购、真实商业效果或竞赛胜算。

## 四视角判断（方法推演，非人物真实表态）

- **主要瓶颈**：赛题要求真实 Forge 评委可安装；现有团队连租户、scope、关联数据和真正执行链都未验，叠加原生产品已覆盖核心演示。先判断能否交付可复现的增量，而不是继续堆 Graph 与 Rovo 标签。
- **权力与责任**：租户管理员决定 app 安装和数据授权；服务负责人掌握变更影响，合同/法务负责人决定条款效力，审批人承担阻断或放行的后果。模型和演示系统都无权替代这些人；必须给出证据、缺口及可追责人工复核。
- **工程第一性原理**：真正需要的是“某客户的有效合同条款 + 受影响服务及时间 + 已知/未知 + 有权人决定”，不是先读取所有工单倒推出罚款。用确定性时区、维护排除和版本规则处理可算部分，语义提取仅作为需确认的候选。缺数据、超权、过期、服务映射冲突均不能输出安全或确定违约。
- **用户与复用**：潜在用户是经常审核多客户关键服务变更的变更经理，愿意重复使用的条件是较原生面板更快、更可靠且能看到原始有效条款；当前既没有用户，也没有同权限对照证明这点。对于没有维护客户合同映射的团队，这个工具可能反而增加输入成本。

**综合决定：暂不新建完整 SLA-Breach，也不把它宣称为 ChangeProof 已实现功能。** 现有竞品高度接近，关键增量与数据可得性尚未通过门槛。若后续有真实开发站点与可授权的合成数据，优先运行下面的同条件对照，结果再决定继续还是缩减。不会因“获得 Rovo 奖项可能”虚报实际模块。

## 预先写明的最小对照与止损（尚未运行）

用至少 12 个独立设计、隐藏预期的合成发布案，对比：A 原生 Prevention Center（实际租户可用时）、B Jira Automation/JQL + 固定规则（同样可见字段）、C 候选工具；在同租户、同权限、同版合同、相同人工确认机制下，分别记录证据定位、风险分级、错误安全放行、误阻断、人工准备/判断总时长。若原生功能因计划/权限不可用，标为“无法比较”，不把缺席算作胜利。实际能力、评委可复现、实验身份和随机顺序均先记录。

至少覆盖：不同客户合同同一服务、计划维护被排除/未被排除、响应时钟和服务可用性分别计量、跨时区和夏令时、合同修订生效、部分服务受影响、并行变更、无服务映射、证据过期、403/Graph 行级过滤、模型建议与规则冲突、紧急变更人工例外。每个条目均需输出引用和有效版本。

**立即止损**：任何证据缺失或权限受限却报告“安全/已合规”；虚构合同或罚款；把 Jira 工单超时直接当服务可用性违约；无法让评委实际安装；或比较结果显示简单规则/原生能力在相同输入下以相当人工成本达到相同结果。**继续的条件**：严格限定的试验中零错误安全放行、所有结论可追溯；对照与组织反馈说明至少一项现成方案不易完成且有价值的任务；确认真实租户的权限/关联关系和人工例外流程。12 案只能暴露问题，不能估计可靠性或证明商业价值；目标和阈值是本评审提出的决策规则，不是比赛官方评分。
