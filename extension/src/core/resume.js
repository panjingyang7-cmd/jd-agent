/** 简历解析：PDF（pdf.js）、DOCX（内置 ZIP + WordprocessingML 解析）、TXT / Markdown，全部在浏览器本地完成。 */

import { extractDocxText } from './docx.js'

const platform = window.JDPlatform
const MAX_FILE_BYTES = 12 * 1024 * 1024

function normalizeText(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, '').replace(/^[ \t]+/g, ''))
    .join('\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
}

/** 把一行里的多个文本片段拼起来：中文字符直接相连，英文/数字之间按间距补空格。 */
function joinLine(parts) {
  parts.sort((a, b) => a.x - b.x)
  let out = ''
  let prev = null
  for (const part of parts) {
    const text = part.str
    if (!text) continue
    if (prev) {
      const gap = part.x - (prev.x + (prev.width || 0))
      const asciiBoundary = /[A-Za-z0-9)\]]$/.test(prev.str) && /^[A-Za-z0-9([]/.test(text)
      if (gap > 1.2 && (asciiBoundary || gap > 14)) out += ' '
    }
    out += text
    prev = { ...part, str: text }
  }
  return out.replace(/\s+/g, ' ').trim()
}

function itemsToText(items) {
  const lines = []
  for (const item of items) {
    if (!item || typeof item.str !== 'string' || item.str.length === 0) continue
    const transform = item.transform || [1, 0, 0, 1, 0, 0]
    const x = Number(transform[4]) || 0
    const y = Number(transform[5]) || 0
    const tolerance = Math.max(2, (Number(item.height) || 10) * 0.3)
    let line = null
    for (let i = lines.length - 1; i >= 0 && i >= lines.length - 8; i -= 1) {
      if (Math.abs(lines[i].y - y) <= tolerance) {
        line = lines[i]
        break
      }
    }
    if (!line) {
      line = { y, parts: [] }
      lines.push(line)
    }
    line.parts.push({ x, str: item.str, width: Number(item.width) || 0 })
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) => joinLine(line.parts))
    .filter((line) => line.length > 0)
    .join('\n')
}

async function parsePdf(file) {
  const pdfjsLib = window.pdfjsLib
  if (!pdfjsLib) throw new Error('PDF 解析组件没有加载成功，请刷新页面后重试')
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = platform.assetUrl('vendor/pdf.worker.min.js')
  }
  const buffer = await file.arrayBuffer()
  let doc
  try {
    doc = await pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      isEvalSupported: false,
      useSystemFonts: true,
      disableFontFace: true,
      cMapUrl: platform.assetUrl('vendor/cmaps/'),
      cMapPacked: true,
    }).promise
  } catch (error) {
    throw new Error(`PDF 打不开：${error && error.message ? error.message : '文件可能已损坏或加密'}`)
  }

  const pages = []
  try {
    for (let index = 1; index <= doc.numPages; index += 1) {
      const page = await doc.getPage(index)
      const content = await page.getTextContent()
      pages.push(itemsToText(content.items))
      page.cleanup()
    }
  } finally {
    try {
      await doc.destroy()
    } catch (error) {
      /* ignore */
    }
  }

  const text = normalizeText(pages.join('\n\n'))
  if ((text.match(/[\u4e00-\u9fffA-Za-z]/g) || []).length < 30) {
    throw new Error('这份 PDF 几乎没有可提取的文字，可能是扫描件或图片导出的。请把简历文字粘贴到输入框，或上传 Word / 文本版 PDF。')
  }
  return text
}

async function parseDocx(file) {
  let text = ''
  try {
    const arrayBuffer = await file.arrayBuffer()
    text = normalizeText(await extractDocxText(arrayBuffer))
  } catch (error) {
    throw new Error(`Word 解析失败：${error && error.message ? error.message : '文件可能已损坏'}`)
  }
  if (!text) throw new Error('这个 Word 文档里没有读到文字，换一个文件或直接粘贴简历文本')
  return text
}

async function readPlainText(file) {
  const buffer = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch (error) {
    // 旧版 Word 导出的 txt 常见 GBK 编码。
    try {
      return new TextDecoder('gbk').decode(buffer)
    } catch (fallbackError) {
      return new TextDecoder('utf-8').decode(buffer)
    }
  }
}

export function fileKind(name) {
  const ext = String(name || '').split('.').pop().toLowerCase()
  if (ext === 'pdf') return 'pdf'
  if (ext === 'docx') return 'docx'
  if (ext === 'doc') return 'doc'
  if (['txt', 'md', 'markdown', 'text', 'json'].includes(ext)) return 'text'
  return ''
}

/**
 * 解析用户上传的简历文件。
 * @param {File} file
 * @returns {Promise<{text: string, fileName: string, kind: string}>}
 */
export async function parseResumeFile(file) {
  if (!file) throw new Error('没有选择文件')
  if (file.size > MAX_FILE_BYTES) throw new Error('文件超过 12MB，请压缩或导出文字版后再上传')
  const kind = fileKind(file.name)
  let text = ''
  if (kind === 'pdf') text = await parsePdf(file)
  else if (kind === 'docx') text = await parseDocx(file)
  else if (kind === 'doc') throw new Error('不支持旧版 .doc，请用 Word 另存为 .docx 或 PDF 后再上传')
  else if (kind === 'text') text = normalizeText(await readPlainText(file))
  else {
    // 未知扩展名：按文本尝试一次，失败给出明确提示。
    text = normalizeText(await readPlainText(file))
    if ((text.match(/[\u4e00-\u9fffA-Za-z]/g) || []).length < 20) {
      throw new Error('只支持 PDF / DOCX / TXT / Markdown 简历，或把简历文字直接粘贴进来')
    }
  }
  text = normalizeText(text)
  if (!text) throw new Error('没有从文件里读到文字')
  return { text, fileName: file.name, kind }
}

/** 从简历文本里猜一个姓名：取前几行里 2–4 个汉字的独立行。 */
export function guessName(text) {
  const inline = String(text || '').match(/(?:姓名|名字)\s*[:：]\s*([\u4e00-\u9fff]{2,4})(?=\s|[，,|｜]|$)/m)
  if (inline) return inline[1]
  const headings = new Set(['个人简历', '求职简历', '我的简历', '基本信息', '教育经历', '工作经历', '项目经历', '专业技能', '技能', '简历', '求职意向', '自我评价'])
  const lines = String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8)
  for (const line of lines) {
    const cleaned = line.replace(/^#{1,6}\s+/, '').trim()
    if (/^[\u4e00-\u9fff]{2,4}$/.test(cleaned) && !headings.has(cleaned)) return cleaned
  }
  return ''
}
