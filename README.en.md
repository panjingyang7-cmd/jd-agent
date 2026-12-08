# JD Agent

Turn your resume and a job description into editable, fact-grounded recruiter greetings in Chinese.

[中文说明](README.md) · [Privacy](PRIVACY.md) · [Contributing](CONTRIBUTING.md)

A Chrome / Edge extension for BOSS Zhipin, with an additional DeepSeek Harness (DSH) plugin. Bring your own OpenAI-compatible model endpoint. No backend deployment required.

## Features

- Parse PDF, DOCX, TXT and Markdown resumes locally.
- Paste a JD, transcribe a screenshot with a vision model, or read the current job page.
- Generate one to three drafts from different angles.
- Check resume evidence, template phrases, length and other writing constraints. Review all AI output before use.
- Copy or insert a draft into the chat input; you send it yourself.

## Install

1. Download and extract the repository source ZIP.
2. Open `chrome://extensions` or `edge://extensions` and enable Developer mode.
3. Choose **Load unpacked** and select the `extension/` folder.
4. Refresh a BOSS Zhipin page and click **JD** in the bottom right.
5. Configure your endpoint, API key and model ID. Add your resume and a job description.

Chrome / Edge 116+ required. Screenshot transcription requires a vision model. Model API fees may apply. The extension is currently distributed as an unpacked extension, not through browser stores.

## Develop

Node.js 22+, no npm dependencies:

```sh
node dev/serve.mjs
# Open http://127.0.0.1:8080/dev/mock-zhipin.html
npm test
npm run check
npm run pack:extension
```

The mock endpoint returns fixed sample text, not a live model response. For the DSH plugin, copy `jd-agent/resume.example.md` to `jd-agent/resume.md` and replace the fictional example with your own resume. Never commit that file.

## Privacy and scope

Resume parsing is local. Generation sends your resume and JD to your chosen model provider; screenshot transcription sends the screenshot. Settings and API keys are stored in your local browser profile, not an encrypted vault. There is no author-operated backend or analytics. See [Privacy](PRIVACY.md).

Not affiliated with BOSS Zhipin. No automatic sending or job applications. No promises about reply rates or job outcomes.

## Contribute

Issues and pull requests are welcome. Remove personal data and API keys from reports. If this helps you, consider giving the project a star.

MIT license; bundled PDF.js retains its Apache-2.0 license.
