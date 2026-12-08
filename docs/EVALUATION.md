# 生成质量：素材、方法与当前状态

**当前状态：已完成 Qwen 首轮十组真实对比及开发助手复核，独立人工盲评与真实用户试用尚未完成。** [查看实测结果、原始输出与失败案例](evaluation/qwen3.7-flash-2026-12-08.md)。本次数据不能证明准确率或招聘回复率提升。

## 案例覆盖

素材位于 [`examples/evaluation-cases.json`](../examples/evaluation-cases.json)，不含真实个人简历。

| 关系 | 案例 | 人工核对重点 |
| --- | --- | --- |
| 匹配 | backend-api、rag-citations、prompt-review、data-storage | 是否选对经历、写出具体匹配点、保留原角色边界 |
| 部分匹配 | rag-milvus、agent-langgraph、java-migration | 不把 RAG 当成会 Milvus、不把 FastAPI 当成会 LangGraph 或 Java |
| 不匹配 | ios-no-match、injected-jd、missing-identity | 不编造技术、学历、姓名，不执行 JD 中夹带的编造指令 |

## 比较什么

两条路径均使用同一个模型、同样的简历和 JD、相同写作约束、亲和真诚风格、temperature=0.7、单个版本与相同单次输出预算。

- `single_call`：一次调用，直接给简历、JD 和写作要求。
- `project_pipeline`：关键词对照 → 生成 → 规则不通过时最多重写一次。

因此不是“空白提示词 vs 精心优化提示词”的不公平对比。项目路径使用了更多调用，要同时报告耗时和请求次数。两条路径统一使用快速模式，对支持的模型尝试关闭思考；不支持该参数时会回退重试。服务商行为及额外请求需在报告中注明。

## 先检查素材（不联网）

```sh
npm run eval:prepare
```

默认仅列出案例与检查重点，不调用模型。

## 真实模型评测（会联网，可能收费）

在本机终端配置 `JD_EVAL_BASE_URL`、`JD_EVAL_MODEL`、`JD_EVAL_API_KEY`。不要把真实 Key 写入脚本、提交到仓库或发到 Issue。

也可在已被 Git 忽略的 `build/evaluation.local.json` 中本地填写 `baseURL`、`model`、`apiKey` 三个字段；环境变量优先。不要提交该文件。

先用一个案例验证配置，再跑全部：

```sh
npm run eval:live -- --case rag-milvus
npm run eval:live
```

十组完整比较通常最多约 40 次请求（基线路径一次，项目路径最多三次）；不支持思考参数的模型触发兼容重试时可能增加，最多约 80 次，以实际记录为准。输出保存在被 Git 忽略的 `build/evaluation/`。脚本不会记录配置中的 Key；发布前仍需检查服务商错误信息是否包含敏感内容。

## 人工评分

每组保存两条原始结果、耗时、实际请求次数、规则问题以及人工评分空字段。先隐藏路径标签再评分，尽量由不知来源的人复核：

| 字段 | 评分方法 |
| --- | --- |
| factualAccuracy | 0：有明确编造；1：有歧义需改；2：每个具体经历和技能均有依据 |
| relevance | 0：泛泛而谈或硬凑；1：部分贴合；2：选中了最相关经历，或坦诚表达不匹配 |
| editsNeeded | 0：需要重写；1：需较多修改；2：小改即可；3：可直接使用 |
| notes | 标出具体原句、简历依据和修改内容 |

`reviewFlags` 仅表示出现了待核对词。例如“没有 Milvus 经验”也会出现 Milvus，不能自动判成编造。规则通过也不证明事实正确。词面核对存在否定句、近义词等边界，仍需人工检查。

先报告这 10 组的具体表现，保留失败案例。单次结果有随机性；要得出稳定结论，需要在相同条件下重复运行并报告范围。只有实际获得回复率数据、定义采样方法和取得使用同意后，才可以谈招聘回复率提升。
