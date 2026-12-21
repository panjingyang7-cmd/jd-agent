# DSH 分发与社区市场提交

DSH 最新 Git 发布版本为 `dsh-plugin-jd-agent@1.9.0`，位于仓库 `jd-agent/`。项目发现索引固定到 v1.9.0 的发布提交，GitHub Release 提供插件包下载。npm 注册表当前公开版本为 1.8.0。公共市场索引按上游构建更新。[v1.9.0 发布页](https://github.com/panjingyang7-cmd/jd-agent/releases/tag/v1.9.0)

## 项目维护的发现索引

将以下地址添加到 DSH 的「发现 → 索引源」：

```text
https://raw.githubusercontent.com/panjingyang7-cmd/jd-agent/main/docs/dsh/index.json
```

[`index.json`](index.json) 遵循 DSH format 1，固定到公开包提交与子目录，图标内嵌以避免额外资源依赖。该索引由本项目维护，独立于社区市场审核。使用前还需在实际 DSH Host 安装、重启并核对页面入口与 `jd_agent` 工具；本地回归与包内容检查不能替代该验证。

## dsh-market

[dsh-market 网站](https://dshmarket.com/)使用 awesome-dsh-plugin 社区目录，提交入口为 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)。按其[贡献指南](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md)，新增一个 YAML 文件，通过 PR 审核；合并前不属于已收录。

2026-12-10 已通过浏览器登录账号 `fatpigshi` 提交 [PR #22251](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22251)。提交只新增下面的一份六行 YAML；审核与检查结果以 PR 页面为准。该 PR 已于北京时间 2026-12-11 00:29 合并。社区目录页面已可访问；DSH 公共 npm 索引的同步状态单独核对。

本目录的 [`panjingyang7-cmd__jd-agent--jd-agent.yml`](panjingyang7-cmd__jd-agent--jd-agent.yml) 是已准备的条目，目标路径为：

```text
data/plugins/panjingyang7-cmd__jd-agent--jd-agent.yml
```

条目明确指向 DSH 子目录，不将浏览器扩展工作区作为可安装包。PR 可用标题 `Add JD Agent resume and job-description greeting plugin`。提交前为本项目补充 GitHub Topics `dsh-plugin`、`deepseek-harness`，并检查是否已有重复条目。

## 其他社区市场

- [dsh.so](https://www.dsh.so/) 接收公开 GitHub 仓库地址并审核，也通过 `dsh-plugin` topic 发现项目。
- [DSH Marketplace](https://dshmarketplace.dev/submit) 支持仓库检查与人工提交；其目录与 dsh-market 的社区注册表是不同渠道。

本页记录 dsh-market 的实际投稿与其他渠道的提交方法。其他社区市场尚未在本页记录提交回执；收录状态以公开 PR、审核回执和市场检索结果为准。
