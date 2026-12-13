# JD Agent · DeepSeek Harness 插件

在 DSH 页面或对话中，将本地简历与岗位 JD 组合为可核对的求职开场白。适合主要在 DSH 工作、希望使用当前模型配置的人；需要直接读取 BOSS 页面和填入聊天框时，可使用[浏览器扩展](https://github.com/panjingyang7-cmd/jd-agent/blob/main/extension/README.md)。

[为什么选择 JD Agent](https://github.com/panjingyang7-cmd/jd-agent/blob/main/docs/WHY_JD_AGENT.md) · [工程事实策略](https://github.com/panjingyang7-cmd/jd-agent/blob/main/docs/ENGINEERING_MATCHING.md) · [项目首页](https://github.com/panjingyang7-cmd/jd-agent)

## 安装与版本

DSH 插件包：`dsh-plugin-jd-agent`，版本 **1.8.0**，MIT。源码位于仓库的 `jd-agent/` 子目录；仓库根目录是浏览器扩展工作区，不能作为 DSH 插件直接安装。可通过 Git 来源安装此版本。npm 已有公开版本，最新版本以 npm 注册表为准。

在支持自定义索引的 DSH 中，启用「Custom plugin indexes / 自定义插件索引」，进入「发现」，添加：

```text
https://raw.githubusercontent.com/panjingyang7-cmd/jd-agent/main/docs/dsh/index.json
```

搜索 **JD Agent**，核对来源后安装并按 DSH 提示重启。索引将安装源固定到具体提交与 `jd-agent/` 子目录。该索引由本项目维护，不代表已被其他市场审核收录。

命令行安装同一发布版本：

```sh
dsh plugin --profile web add 'git+https://github.com/panjingyang7-cmd/jd-agent.git#v1.8.0&path:/jd-agent'
```

`web` 应替换为实际使用的 profile；桌面端可优先使用「发现」安装。安装后需要配置简历，不能直接使用维护者的经历。若已安装旧的 `@local/jd-agent`，先保留自己的 `resume.md`，通过 DSH 停用旧实例后再启用新版，避免重复注册；不要把个人文件上传到市场。

## 准备简历

在 DSH 插件详情或安装目录中找到本插件的文件夹，将 `resume.example.md` 复制为同目录的 `resume.md`，替换为自己的经历。示例为虚构资料，真实 `resume.md` 已被 Git 忽略，不要提交。

工具每次读取该文件；修改并保存后，下次调用即可使用。PDF 请先导出文字并核对排版；浏览器扩展另有本地 PDF / DOCX 解析入口。

## 页面使用

安装插件后，通过 DSH 中的 JD 入口打开页面：

1. 粘贴 JD，或上传 / 粘贴截图转录为文字。
2. 核对转录结果，选择风格、模型与 1–3 个版本。
3. 生成后查看正文与检查问题，选一版复制到招聘页面修改。

页面通过 DSH Host 提供的模型通道请求。模型选择与鉴权取决于当前 DSH 配置；截图需要图片模型，发生模型回退时应核对界面提示。

## 对话使用

可以这样请求：

> 根据我的本地简历，为下面的 JD 生成一版打招呼。先突出最相关的具体经历，保留原角色与事实。
> （粘贴 JD）

工具为 `jd_agent`；只需要一版时指定 `variants=1`。图片路径可通过 `imagePath` 提供，转录文字会随结果返回，便于核对。

## 工作方式

- 以本地简历为候选人事实来源，先匹配岗位任务与明确优先条件，再组织项目、技术和成果。
- 与扩展共用事实规划、工程事实、姓名与 JD 长度处理模块；DSH 的明确成果选择在本地进行。
- 角度有具体工程依据时随岗位任务变化；缺少独立角度时复用事实，不为凑版本补经历。
- 1–3 个版本并行生成，每版触发规则问题时最多重写一次，仍失败则保留草稿和原因。
- 建议约 120–200 汉字，优先事实完整；常规规则范围约 100–240，明确匹配缺口时允许更短表达。
- 检查姓名占位符、项目动作、可识别的角色升级、指标口径、模板句、问句与联系方式等。规则通过不等于全部事实正确。

生成输入最多 12,000 字符；超长时按职责、要求和优先条件分配预算，无法完整保留时需要本人核对。

## 数据、费用与维护

生成会把所用简历上下文与 JD 发给 DSH 配置的模型服务商；截图转录也会发送图片。多版本与重写可能增加调用，不能将版本数量直接当作费用比例。

本插件不自动发送消息、不操作 BOSS 账号。姓名、项目归属、角色、目标技术差距和指标都应在使用前核对。

修改 `resume.md` 不需要重装；修改 Host 代码、生成逻辑或页面代码后，需要按 DSH 的加载方式重新构建或重启。浏览器与 DSH 是独立入口，浏览器实拍不代表 DSH 的端到端实测。

[验证与限制](https://github.com/panjingyang7-cmd/jd-agent/blob/main/docs/EVALUATION.md) · [贡献指南](https://github.com/panjingyang7-cmd/jd-agent/blob/main/CONTRIBUTING.md)
