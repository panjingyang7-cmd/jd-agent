# 维护者导读

本项目主要使用 JavaScript，浏览器扩展与 DSH 插件分别实现。初版由维护者使用 DeepSeek 辅助开发；AI 辅助不替代代码审查、测试和对输出负责。

## 浏览器扩展的数据路径

1. `src/content.js`：在招聘页面显示入口，通过消息与面板交互，按用户点击填入草稿；动态载入 `src/core/page.js` 在局部可见职位区域提取 JD，歧义候选交给面板选择。
2. `panel.js`：面板事件、状态、简历上传、设置与结果展示。
3. `src/core/resume.js` / `docx.js`：本地解析简历；PDF 使用内置 PDF.js。
4. `src/core/anchors.js` + `matching.js` + `engineering.js`：先对照 JD 条件与简历原文，给论文、竞赛等明确优势排优先级，再补技术词。原文证据与优先事实进入提示词及遗漏检查；模型提炼失败仍保留本地明确事实。缓存同时绑定策略版本、JD 与简历。保守匹配仍不等于完整事实验证。
5. `src/core/prompt.js`：生成写作约束、JD 和重写提示。
6. `src/core/llm.js`：OpenAI 兼容请求、鉴权错误、超时、取消和思考参数兼容重试。
7. `src/core/generate.js`：并行生成 1–3 版；每版不通过最多重写一次；返回成功草稿与请求失败项。
8. `src/core/check.js`：字数、问句、模板词、联系方式、关键词规则。`checksPassed` 只代表这些规则通过。
9. `src/core/store.js` / `viewStore.js`：本地设置与面板草稿，扩展使用 `chrome.storage.local`，预览使用 `localStorage`；兼容迁移旧会话草稿。每版完成即存档，写入与清除按顺序执行。Key 并非加密存储。
10. `src/core/identity.js`：从设置或完整简历确定姓名，在工程事实精简后仍明确传给写作模型；独立姓名行和占位符检查与 DSH 共享。
11. `src/core/jd.js`：本地职责/要求/优先条件分区与 12,000 字符预算；浏览器读取和两个生成入口共用，超长时保留核心条目并报告省略。

`node scripts/check-persistence.mjs` 使用独立无头 Chrome 和本地固定模拟回复，验证关闭重开、宿主 DOM 重建、刷新、页面跳转、新标签页、重新生成及部分完成时切页、主动清空后的恢复行为。可通过 `JD_BROWSER_PATH` 指定浏览器路径；不调用真实模型，结果写入被忽略的 `build/persistence-check.json`。

以上路径均相对 `extension/`。简历与 JD 在调用模型时离开本机，接收方是用户配置的服务商。截图转录也会发送图片。没有作者运营的后端。

## 用自己能解释的方式维护

每改一项，写清楚：原先什么输入会出问题、现在怎样处理、测试证明了什么、还有什么限制。重点练习：

- 为什么 PDF 本地解析，扫描版为什么不行？
- 为什么事实依据需要模型和代码分别检查，仍然可能出错？
- 为什么生成三版会增加成本，重写何时触发？
- 一个版本请求失败时，怎样保留其他结果？
- 取消与超时怎样区分？Key 存在哪里？

## 当前验证边界

`npm test` 使用受控模型回复和文件样例，不访问真实服务。`npm run demo:capture` 验证本地模拟页面的浏览器流程。两者都不能证明所有服务商、真实简历格式、招聘页面版本兼容。

内置 `extension/vendor/` 是第三方代码，已用 `.gitattributes` 标记为 vendored；GitHub 语言统计可能异步更新，代码比例不是个人工作量证明。

`extension/src/core/matching.js` 是事实规划的源文件，`jd-agent/matching.js` 是相同内容的分发副本；修改时一起同步，测试会检查一致性。这样两个目录仍可独立安装。

`engineering.js` 负责工程事实拆解、任务排序、动态角度、写作上下文、角色与指标检查。与 `matching.js` 一样在 DSH 目录有同内容分发副本；不能只改一侧。
