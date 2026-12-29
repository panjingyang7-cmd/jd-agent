# JD Agent

### Recruiter greetings grounded in your resume, inside the job page.

Polishing one message is straightforward. Repeating the surrounding work across jobs is harder: prepare the JD, choose relevant experience, restate constraints, review unsupported claims, and bring the draft back to the recruiter conversation.

**JD Agent connects that workflow inside BOSS Zhipin: reuse your resume, read the current job, select source evidence, review drafts, and decide what to send.**

[Download](https://github.com/panjingyang7-cmd/jd-agent/releases/latest) · [中文](README.md) · [Installation](docs/INSTALL.md) · [Real usage evidence](docs/REAL_USAGE.md) · [Design rationale](docs/WHY_JD_AGENT.md)

Chrome / Edge extension · Bring your own OpenAI-compatible endpoint · No backend deployment · MIT

**Score a job description against your resume.** Review a 0–100 evidence coverage score for responsibilities and requirements, with gaps and resume excerpts. The score uses your configured model. The built-in technical matching example uses fictional data and works without an API key.

![Actual Edge extension with a real job and existing real drafts; identifying details redacted](docs/assets/live/2026-12-08/overview.png)

*Captured on 2026-12-08 in Edge, extension v1.5.0. This collage shows two interface states with existing real inputs and drafts. Screenshots were cropped and privacy-redacted; UI and output text were not rewritten. [Provenance and case review](docs/REAL_USAGE.md).*

## Why use this instead of asking a language model directly?

**The model supplies the writing capability. JD Agent turns it into a repeatable job-specific workflow.**

| Work | Direct model conversation | Built into JD Agent |
| --- | --- | --- |
| Resume and current job context | Files and conversations can reuse information; you manage the current page and job changes | Locally stored resume, scoped job reading, paste and screenshot transcription |
| Relevant evidence | Ask for matching experience and inspect omissions | Candidate evidence selected before writing, with JD conditions and resume quotes available for review |
| Constraints and review | Define requirements, review responses, and ask for revisions | Per-draft checks and at most one rewrite; remaining issues stay visible |
| Use and continuity | Copy and organize drafts between applications | Compare, copy or fill in-page; completed drafts survive refresh and navigation |

A general model can perform many of these steps with suitable prompts and tools. The product benefit is that the steps are already arranged around the recruiting page.

**Choose JD Agent** when repeatedly reviewing jobs and wanting reusable inputs, visible evidence and retained drafts. **A direct model conversation is a good fit** for an occasional rewrite, career discussion, long resume revision, or when you do not want an API setup.

## Workflow

1. Upload a PDF, DOCX, TXT or Markdown resume; inspect the parsed text.
2. Read a visible job detail, paste its text, or transcribe a screenshot. Resolve ambiguous regions yourself.
3. Match job tasks and preferences to candidate source evidence, including project actions, papers and awards.
4. Generate one to three drafts and inspect the checks. A passed rule check is not full factual verification.
5. Copy or fill the draft into the conversation, edit it and send it yourself.

Project context, participation level, publication status and metric units matter. Related experience does not establish every target requirement. [Engineering evidence](docs/ENGINEERING_MATCHING.md) · [Preferred facts](docs/MATCHING.md)

## Evidence you can inspect

- **Actual usage:** screenshots from the installed extension and existing real drafts, including specific mistakes requiring human correction. [Case review](docs/REAL_USAGE.md)
- **Live model comparisons:** historical runs on public synthetic inputs, with original responses, requests, latency and failures. [Evaluation index](docs/EVALUATION.md)
- **Development regressions:** fictional fixtures and fixed replies for extraction, navigation and persistence. [Development demo](docs/DEVELOPMENT_DEMO.md)

These are different kinds of evidence. No independent user blind review or recruiter reply-rate study has been completed; screenshots do not establish superior model quality.

## Install

1. Download the extension ZIP from the [latest release](https://github.com/panjingyang7-cmd/jd-agent/releases/latest) and extract it to a stable folder.
2. Open `chrome://extensions` or `edge://extensions`, enable Developer mode, then load the folder directly containing `manifest.json`.
3. Refresh a BOSS Zhipin page and open JD. Select **试用示例** to try an example, or load your own resume and job description to check requirements locally.
4. To generate a greeting, configure your endpoint, API key and text model. New setups start with one draft.

Chrome / Edge 116+ required. Distribution currently uses Developer mode; the extension is not in browser stores. Screenshot transcription needs an image-capable model. [Full guide](docs/INSTALL.md) · [Extension manual](extension/README.md) · [DSH plugin](jd-agent/README.md)

## Data and cost

Resume parsing, page reading and draft storage are local. Generation sends selected resume context and the JD to your configured provider; screenshot transcription also sends the image. There is no author-operated backend or analytics. Local API-key storage is not an encrypted vault.

Model extraction, additional drafts and rewrites can add requests and provider charges. Start with one draft. The extension does not send recruiter messages or make job applications automatically. [Privacy](PRIVACY.md)

## Develop and contribute

```sh
npm run verify
npm run verify -- --browser
```

Node.js 22+, Python 3.10+, no npm dependencies. Real captures and development fixtures use separate asset directories. [Architecture](docs/ARCHITECTURE.md) · [Publishing](PUBLISHING.md) · [Contributing](CONTRIBUTING.md)

Near-term priorities are factual matching and writing accuracy, followed by measured cost reductions under the same quality requirements, then additional features. The [roadmap and acceptance criteria (Chinese)](docs/ROADMAP.md) describe planned work, not capabilities already shipped.

Use **Feedback and suggestions** in the browser extension or DSH plugin to share your experience, report a bug, or request a feature. Posts are public, so remove personal information and API keys before submitting. [Submit feedback](https://github.com/panjingyang7-cmd/jd-agent/issues/new/choose) · [Community discussions](https://github.com/panjingyang7-cmd/jd-agent/discussions)

[MIT](LICENSE); bundled PDF.js retains its Apache-2.0 license. Not affiliated with BOSS Zhipin.
