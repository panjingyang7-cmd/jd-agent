# JD Agent

Turn your resume and a job description into editable, fact-grounded recruiter greetings in Chinese.

[Download extension](https://github.com/panjingyang7-cmd/jd-agent/releases/latest) · [中文说明](README.md) · [Privacy](PRIVACY.md) · [Contributing](CONTRIBUTING.md)

A Chrome / Edge extension for BOSS Zhipin, with an additional DeepSeek Harness (DSH) plugin. Bring your own OpenAI-compatible model endpoint. No backend deployment required.

![Fictional-data walkthrough with fixed mock replies](docs/assets/demo.gif)

This 30-second step-by-step screenshot animation shows the real local preview, fictional resumes and jobs, and fixed mock replies. It is not a measurement of model quality, latency or cost. [Reproduce it](docs/DEMO.md).

Maintained by [panjingyang7-cmd](https://github.com/panjingyang7-cmd). The initial implementation was developed with DeepSeek assistance; tests and limitations are documented publicly.

## Features

- Parse PDF, DOCX, TXT and Markdown resumes locally.
- Paste a JD, transcribe a screenshot with a vision model, or read the current job page.
- Read a visible job-detail scope, choose explicitly when multiple regions are ambiguous, and review duties, requirements and omitted-content notices. Long inputs preserve core sections before company background. [Scope and limits](docs/PAGE_READING.md).
- Generate one to three drafts from different angles.
- Separate input and draft workspaces, a persistent generate action, optional section review without nested section scrolling, and numbered draft cards with evidence kept below the results.
- Check resume evidence, template phrases, length and other writing constraints. Review all AI output before use.
- Copy or insert a draft into the chat input; you send it yourself.
- Keep completed drafts across navigation, refresh and browser restarts using extension-local storage; clear them from the panel or settings.

## Install

1. Download `jd-agent-extension-VERSION.zip` from the [latest release](https://github.com/panjingyang7-cmd/jd-agent/releases/latest) and extract it.
2. Open `chrome://extensions` or `edge://extensions` and enable Developer mode.
3. Choose **Load unpacked** and select the folder directly containing `manifest.json`. For a source ZIP, select its `extension/` subfolder.
4. Refresh a BOSS Zhipin page and click **JD** in the bottom right.
5. Configure your endpoint, API key and model ID. Add your resume and a job description.

Chrome / Edge 116+ required. Screenshot transcription requires a vision model. Model API fees may apply. The extension is currently distributed as an unpacked extension, not through browser stores.

## Develop

Node.js 22+, no npm dependencies:

```sh
npm run demo
# Open http://127.0.0.1:8080/dev/mock-zhipin.html
npm test
npm run check
npm run pack:extension
```

Click the fictional-sample button on the mock page. No API key is needed. The mock endpoint returns fixed sample text, not a live model response. For the DSH plugin, copy `jd-agent/resume.example.md` to `jd-agent/resume.md` and replace the fictional example with your own resume. Never commit that file.

## Task-oriented engineering evidence in v1.3

The same resume is matched to job tasks before writing: queue recovery and concurrency for backend roles, retrieval and reranking for search roles, or sessions, caches and streaming for interaction roles. Evidence retains project context, participation and familiarity level. Selected facts drive dynamic writing angles; a framework list alone does not satisfy coverage.

Verified metrics retain their original labels and units. Familiarity-only records cannot become production experience, and explicit negative statements are treated separately from positive claims. [How it works and known limits](docs/ENGINEERING_MATCHING.md) · [Six-job live comparison and remaining failures](docs/evaluation/engineering-v1.3.0.md).

## Evidence-first matching in v1.2

JD preferences are paired with resume quotes before writing. Explicit publication, author-role, competition, open-source and certification evidence takes priority over generic technology lists. Key facts are checked in every variant, with preferred facts checked in the opening two sentences. Missing facts can trigger one rewrite; failed checks remain visible.

Published, accepted and submitted papers are distinct. Coauthors cannot become first authors; an ordinary conference paper is not automatically an excellent paper, a top-tier venue, or SCI/EI indexed. The suggested length is now 120–200 Chinese characters, prioritizing factual density. [Strategy and limitations](docs/MATCHING.md) · [Live comparison, including failures](docs/evaluation/matching-v1.2.0.md).

## Evidence and evaluation

Ten fictional cases cover matched, partly matched and mismatched jobs, including misleading JD instructions. `npm run eval:prepare` lists them without network access. An explicit live comparison runner records single-call and project-pipeline outputs using the same model and writing constraints. A [first real-model comparison](docs/evaluation/qwen3.7-flash-2026-12-08.md) is published, including raw output and failures. Independent human scoring is **not yet completed**. The run exposed role inflation, unsupported claims and conservative keyword false positives. No claim of improved recruiter response rates is made. See the [evaluation protocol](docs/EVALUATION.md).

Offline tests cover authentication errors, empty replies, timeouts, cancellation, rewrite limits, partial failures, resume errors and evidence checks. A separate isolated-browser script validates the mock upload/read/generate/fill flow. These checks do not prove real-site or provider compatibility.

## Privacy and scope

Resume parsing is local. Generation sends your resume and JD to your chosen model provider; screenshot transcription sends the screenshot. Settings and API keys are stored in your local browser profile, not an encrypted vault. There is no author-operated backend or analytics. See [Privacy](PRIVACY.md).

Not affiliated with BOSS Zhipin. No automatic sending or job applications. No promises about reply rates or job outcomes.

## Contribute

Issues and pull requests are welcome. Remove personal data and API keys from reports. If this helps you, consider giving the project a star.

MIT license; bundled PDF.js retains its Apache-2.0 license.
