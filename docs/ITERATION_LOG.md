# 迭代台账

## 2026-12-09 · 跨行项目角色字段

| 状态 | 记录 |
| --- | --- |
| 基线 | `main` 为 `0a895a6`。本轮复现基线是草稿 PR #1 的 `2b2a0f4`。 |
| 已完成 | 虚构简历将 `项目角色：`、`参与实现后台任务队列，通过` 和 `PostgreSQL 持久化任务并支持 Worker 并发领取。` 写在三行。基线提取不到该工程事实。修复保留原文、动作、机制、项目和参与角色。独立审查发现初版补丁还会选中同一字段中明确否认或归给他人的工作，现已加入过滤及负向回归。失败案例与回归见 [PR #1](https://github.com/panjingyang7-cmd/jd-agent/pull/1)。 |
| 验证 | `node --test --test-name-pattern='wrapped' tests/engineering.test.mjs` 覆盖跨行、原文所属项目和排除明确否认或归给同事、后端团队的工作。`npm run verify` 检查配套 DSH 文件、版本和打包。 |
| 进行中 | 三份草稿按 #1 → #2 → #3 依次验收。后续分支保留前序修复，分别审阅本机用量和离线降本候选。[PR #2](https://github.com/panjingyang7-cmd/jd-agent/pull/2) · [PR #3](https://github.com/panjingyang7-cmd/jd-agent/pull/3) |
| 阻塞 | 真实质量、服务商 token 和费用的同条件对照需要明确授权服务、模型、输入及费用上限。当前证据来自合成素材、离线工具和固定响应。 |
| 下一步 | 验收三份草稿。确认项目证据边界、本机计量记录及去重候选的离线结果后，再决定是否授权真实对照。 |
