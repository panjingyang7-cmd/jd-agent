# JD Agent · JD 打招呼助手

**把你的简历和岗位 JD，变成有事实依据、可以自己修改的求职开场白。**

[下载扩展](https://github.com/panjingyang7-cmd/jd-agent/releases/latest) · [安装图解](docs/INSTALL.md) · [English](README.en.md) · [隐私说明](PRIVACY.md)

上传简历 → 粘贴 JD / 识别截图 / 读取页面 → 生成 1–3 个版本 → 核对后复制或填入聊天框。

适用于 BOSS 直聘网页的 Chrome / Edge 扩展，也提供 DeepSeek Harness（DSH）插件。使用你自己的 OpenAI 兼容模型接口，不需要部署后端；调用可能产生服务商费用。

![虚构数据操作演示，固定模拟回复](docs/assets/demo.gif)

> 约 30 秒分步演示：真实本地界面、虚构简历与职位、固定模拟回复。展示操作流程，不代表真实模型质量或响应速度。[自己操作 / 重录演示](docs/DEMO.md)

**适合谁：** 正在用 BOSS 直聘求职，希望按岗位修改开场白、愿意配置个人模型接口的人。

维护者：[panjingyang7-cmd](https://github.com/panjingyang7-cmd)。初版使用 DeepSeek 辅助开发，后续通过公开测试、案例与问题修复迭代。[实现与维护导读](docs/ARCHITECTURE.md)

## 为什么做这个

给每个岗位写一段合适的开场白很费时间，套模板又说不清自己和岗位的关系。JD Agent 会对照简历提炼岗位关键词，分别从项目深度、技术广度、业务贴合三个角度生成草稿，并标出规则检查的问题。**模型仍可能出错，发送前请核对。**

- **简历本地解析**：PDF、DOCX、TXT、Markdown，也支持直接粘贴。
- **三种 JD 输入**：粘贴文字、截图识别、读取当前职位页面。
- **按简历写**：对照 JD 关键词，区分有经历支持和缺少依据的内容。
- **生成后自检**：检查字数、问句、模板句、量化数字和联系方式；失败自动重写一次。
- **模型自己选**：连接 OpenAI 兼容接口；截图识别需要视觉模型。
- **手动决定发送**：可复制或填入聊天框，发送由你操作。

## 为什么不直接问聊天模型

本项目把已保存的简历、招聘页面读取、结果检查与填入操作连起来，减少在网页和聊天工具之间复制内容的步骤。它并不保证文案优于直接问模型。

已准备 **10 组虚构案例**，覆盖匹配、部分匹配、不匹配与 JD 指令干扰。可用同一模型对比「单次提示」和「关键词对照 + 自检重写」。**首轮真实对比已公开，独立人工评分尚未完成。** 实测暴露了偏短、角色夸大和关键词误报，规则通过不代表事实正确。[查看结果与失败案例](docs/evaluation/qwen3.7-flash-2026-12-08.md) · [素材、方法与限制](docs/EVALUATION.md)

## 快速安装

1. 打开 [最新 Release](https://github.com/panjingyang7-cmd/jd-agent/releases/latest)，下载 `jd-agent-extension-版本号.zip` 并解压到固定目录。
2. Chrome 打开 `chrome://extensions`，Edge 打开 `edge://extensions`，开启开发者模式。
3. 点击「加载已解压的扩展程序」，选择**直接包含 `manifest.json` 的目录**。若下载的是源码 ZIP，则选择里面的 `extension/`。
4. 打开 BOSS 直聘网页并刷新，点击右下角 JD 图标；在齿轮设置中填个人 API 地址、Key 与模型 ID，点击「测试文本」。
5. 上传简历、读取或粘贴 JD，先选 **1 个版本**试用。核对后复制或填入，自己决定发送。

要求 Chrome / Edge 116 或以上。接口调用可能产生服务商费用；Key 和模型由你提供。安装后旧标签页需要刷新。当前采用开发者模式安装，未发布到浏览器商店。

第一次使用见 [安装图解与故障排查](docs/INSTALL.md)，详细功能见 [扩展指南](extension/README.md)。使用 DSH 的用户见 [插件指南](jd-agent/README.md)，首次使用先将 `resume.example.md` 复制为本地 `resume.md`。

## 无账号本地体验

需要 Node.js 22 或以上，无需安装 npm 依赖：

```sh
npm run demo
```

打开 <http://127.0.0.1:8080/dev/mock-zhipin.html>，点击「载入虚构示例」，即可体验读取、生成和填入。仅访问本地模拟接口，不需要 Key；不代表真实模型效果。

```sh
npm test
npm run check
npm run pack:extension
```

最后一条生成 `dist/jd-agent-extension-1.1.0.zip`，解压后选择包含 `manifest.json` 的目录加载。

## 数据去哪里

简历和 API Key 存在本机浏览器。生成时，简历和 JD 会发给你配置的模型服务商；截图识别会发送截图。扩展没有作者运营的后端，也没有分析埋点。API Key 存储并非加密保险箱，请使用个人浏览器配置，不要共享配置目录。详见 [PRIVACY.md](PRIVACY.md)。

## 项目结构

| 目录 | 内容 |
| --- | --- |
| `extension/` | Manifest V3 扩展、面板、本地简历解析与生成逻辑 |
| `jd-agent/` | DSH 工具与页面插件，简历由用户在本地配置 |
| `dev/` | 模拟页面、模型接口与开发辅助脚本 |
| `scripts/` | 语法检查与扩展打包 |
| `tests/` | 规则、事实依据、接口失败、取消、重写与文件解析测试 |
| `examples/` | 虚构简历与 10 组评测案例 |
| `docs/` | 安装、演示、评测与维护导读 |

## 一起完善

欢迎提交 Bug、兼容性反馈和 PR，见 [贡献指南](CONTRIBUTING.md)。反馈时请移除真实简历、联系方式和 API Key。

欢迎用 [首次试用反馈表](https://github.com/panjingyang7-cmd/jd-agent/issues/new?template=trial-feedback.yml) 告诉我们在哪一步卡住、文案需要改什么。不需要提供真实简历或 Key。[首批试用方案](docs/USER_TRIAL.md)

后续方向：

- [x] 虚构示例、可复现操作演示和关键失败场景测试
- [x] 十组效果对比素材与评测脚本
- [x] 完成首轮真实模型对比与开发助手复核，公开失败案例
- [ ] 完成独立人工盲评，按实测问题改进角色与事实约束
- [ ] 根据首批用户反馈改进安装与生成体验
- [ ] 改进招聘页面变化时的 JD 提取兼容性
- [ ] 浏览器商店发布

[版本更新记录](CHANGELOG.md) · [评测状态](docs/EVALUATION.md)

如果它帮你少写了一次重复开场白，欢迎点个 **Star**，也欢迎反馈哪里还不好用。

## 许可证与声明

[MIT](LICENSE)。内置 PDF.js 按其 [Apache-2.0 许可证](extension/vendor/LICENSE-pdfjs.txt) 分发。非 BOSS 直聘官方产品，与其无关联；使用时请遵守目标平台规则。此工具不自动投递、不自动发送消息，不承诺回复率或求职结果。
