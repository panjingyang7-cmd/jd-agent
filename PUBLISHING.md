# 开发、检查与发布

本仓库是唯一源码来源。`extension/` 是扩展源码，`dist/` 和浏览器实际加载的安装目录是分发副本。只修改 Git 检出里的源码，再通过脚本同步副本；GitHub 推送本身不会更新浏览器正在运行的扩展。

需要 Node.js 22+、Python 3.10+、Git。以下命令在仓库根目录执行。

## 开始一轮修改

先看 `git status` 和相关代码，明确复现步骤、预期行为与改动范围。问题可记录为 Issue；公开材料只使用虚构/脱敏输入。一个修复保留相关回归验证，再提交清晰的 commit。团队约定见 [AGENTS.md](AGENTS.md)。

修改运行代码时先更新版本，例如：

```sh
python scripts/workflow.py version 1.3.3 --note "描述这次具体修复"
```

例子中的版本需替换为高于当前版本的新版本。命令同步根包版本、扩展清单、面板页脚、README 包名和 CHANGELOG；DSH 也有改动时加 `--dsh`。之后完善 CHANGELOG 中的行为变化、验证与限制。纯文档或维护工具改动可以只提交，不强行升级程序版本。

## 一次检查并打包

```sh
npm run verify
```

依次检查版本/共用模块/已跟踪隐私文件，运行 JavaScript 与部署工具回归、语法检查、Git 空白检查，然后生成 ZIP 并同步本机 `dist/`。成功后在忽略的 `build/prepared-extension.json` 写入扩展文件摘要。检查失败不会留下本轮通过凭据。

界面、页面提取或面板生命周期改动，还要执行：

```sh
npm run verify -- --browser
```

这条命令开始时移除三项标准浏览器检查的旧 JSON 报告。刚生成的标准 ZIP 解压到临时目录，页面读取、持久化及面板三个检查都从该目录读取文件。浏览器使用独立临时配置、虚构数据和本地固定回复。各项检查在浏览器退出并完成清理后写出本轮报告，报告与截图保存在 `build/`。全部通过后，`build/prepared-extension.json` 的 `browserZipSha256` 记录本轮验证的 ZIP 摘要。可用 `JD_BROWSER_PATH` 指定 Chrome 可执行文件。可选 BGE-M3 包有独立的[组装与回归命令](docs/TECHNICAL_MATCHING.md#面板和可选本地模型包)。实际 MV3 安装和 BOSS 实站另行验收。真实模型评测需要另行明确授权。

ZIP 为 `dist/jd-agent-extension-当前版本.zip`，只含扩展文件和许可证。同一批文件具有稳定的压缩元数据，便于校验重复构建。工作机与 CI 的文本换行差异仍可能产生不同字节，应以发布附件自身摘要为准。

`npm run verify` 和 `npm run pack:extension` 在写入 ZIP 或同步 `dist/` 前检查扩展源码目录。发现 `.env`、`.env.*`、`.key`、`.pem`、`extension/resume.md` 或符号链接会停止打包，即使文件尚未被 Git 跟踪。可选 BGE-M3 组装复用该预检，只复制返回的源码清单。移出本地文件后可重新运行检查。

## 同步实际安装目录

第一次在浏览器扩展「详细信息」中核对加载位置，再配置该现有目录：

```sh
python scripts/workflow.py configure "浏览器实际加载的现有目录"
npm run extension:status
npm run extension:sync
```

路径只保存在已忽略的 `build/workflow.local.json`，不进入 GitHub。同步要求源码与最近一次通过检查的摘要一致；先备份将覆盖的文件，再复制并逐项核对。备份与记录位于 `build/extension-backups/`、`build/installed-extension.json`，不会改动浏览器内的 Key 或简历。复制中途失败会尝试恢复旧文件，并保留备份供排查。

`extension:status` 分开显示源码版本、安装目录中的文件版本和差异。**它不能确认浏览器已加载新版。** 同步后还要在浏览器重新加载扩展、刷新 BOSS 页面，核对扩展管理页和面板页脚版本；确认前不能宣称更新已生效。

## 提交与 GitHub Release

检查通过、审阅待提交文件后，提交并推送主分支。`Checks` 工作流会再次执行 `npm run verify`。真实简历 `jd-agent/resume.md`、`.env`、本机配置、浏览器测试目录、`build/` 和 `dist/` 不得强制加入提交。

需要正式发布时，先确认主分支检查通过，核对版本和提交，再执行：

```sh
git tag v当前版本
git push origin v当前版本
```

`v当前版本` 要换成清单里的实际版本，例如 `v1.3.3`。标签触发 [Release extension](.github/workflows/release.yml)：核对标签与清单，运行全套检查，打包，从当前版本 CHANGELOG 生成说明，创建 Release 并上传 ZIP。认证使用 GitHub Actions 自带的短期令牌，不在仓库保存个人凭据。

已经存在且内容不同的同名附件会阻止上传；不覆盖附件，不强推/重写公开标签。修正已经发布的问题应使用新版本。新增的发布工作流需要首次新标签运行才能完成端到端验证；已有版本不通过改标签来补测。

## 回退与未覆盖场景

已推送的错误修改使用 `git revert 提交号` 产生可追踪的回退提交，重新测试，再用新版本发布和同步。不要为回退重写主分支历史。紧急恢复安装文件时先核对备份记录中的原目录与版本，恢复后仍需重新加载浏览器；配置和真实简历不参与源码回退。

自动化测试不能证明所有 BOSS 页面或模型兼容性。Chrome/Edge 商店、DSH 插件目录是独立发布渠道，GitHub 发布不代表已经上架。发送前核对模型草稿，不承诺 star、准确率或求职结果。
