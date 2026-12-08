# 发布说明

## 发布前

运行 `npm test` 与 `npm run check`，检查待提交文件。真实简历 `jd-agent/resume.md`、本地简历附件、`.env`、浏览器配置、`build/` 与 `dist/` 已在 `.gitignore` 中排除。不要强制添加这些文件。

DSH 插件使用通用提示词与虚构 `resume.example.md`。本地 `resume.md` 不应出现在 Git 或 npm 发布包中。

## 扩展 ZIP

```sh
npm run pack:extension
```

产物位于 `dist/`，仅包含 `extension/` 下的文件及项目许可证，可作为 GitHub Release 附件。用户解压后加载包含 `manifest.json` 的目录。

## GitHub

仓库建议名称 `jd-agent`，描述：`Resume-grounded recruiter greetings for BOSS Zhipin. Chrome/Edge extension + DSH plugin, bring your own LLM.`

Topics：`browser-extension`, `chrome-extension`, `job-search`, `resume`, `llm`, `openai-compatible`, `dsh-plugin`。

初版标签为 `v1.0.0`；当前优化版本为 `v1.1.0`。发布前核对默认分支、许可证、ZIP 安装和隐私说明；发布说明应区分真实验证与未验证功能。

## 其他渠道

Chrome / Edge 商店、DSH 插件目录属于独立发布渠道，本仓库发布不代表已经上架。投稿前核对各平台当前要求；需要页面截图、权限说明与隐私文档。不要提交个人简历、Key 或浏览器测试配置。
