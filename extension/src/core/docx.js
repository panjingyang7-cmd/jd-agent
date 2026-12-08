/**
 * 轻量 DOCX 解析：DOCX 本质是一个 ZIP + WordprocessingML。
 * 这里用浏览器内置的 DecompressionStream 解压，再用 DOMParser 取段落文字，
 * 不依赖第三方库，避免 mammoth 在扩展环境里的兼容问题。
 */

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

function readUint16(view, offset) {
  return view.getUint16(offset, true)
}

function readUint32(view, offset) {
  return view.getUint32(offset, true)
}

function decodeName(bytes) {
  try {
    return new TextDecoder('utf-8').decode(bytes)
  } catch (error) {
    return ''
  }
}

/** 扫描 ZIP 的中央目录，返回 { name -> { method, compressed, offset } }。 */
function readZipEntries(buffer) {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  if (bytes.length < 22) throw new Error('Word 文件太小或已损坏')

  let eocd = -1
  const min = Math.max(0, bytes.length - 22 - 65535)
  for (let index = bytes.length - 22; index >= min; index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) {
      eocd = index
      break
    }
  }
  if (eocd < 0) throw new Error('Word 文件不是有效的 docx（找不到 ZIP 目录）')

  const total = readUint16(view, eocd + 10)
  const cdOffset = readUint32(view, eocd + 16)
  if (total === 0xffff || cdOffset === 0xffffffff) {
    throw new Error('这个 Word 文件使用了 ZIP64 格式，请另存为 PDF 或粘贴文字')
  }

  const entries = new Map()
  let cursor = cdOffset
  for (let index = 0; index < total; index += 1) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) break
    const method = readUint16(view, cursor + 10)
    const compressed = readUint32(view, cursor + 20)
    const nameLength = readUint16(view, cursor + 28)
    const extraLength = readUint16(view, cursor + 30)
    const commentLength = readUint16(view, cursor + 32)
    const localOffset = readUint32(view, cursor + 42)
    const name = decodeName(bytes.subarray(cursor + 46, cursor + 46 + nameLength))
    if (name) entries.set(name, { method, compressed, localOffset })
    cursor += 46 + nameLength + extraLength + commentLength
  }
  return { bytes, view, entries }
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持解压 DOCX，请升级 Chrome，或改用 PDF / TXT 简历')
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const buffer = await new Response(stream).arrayBuffer()
  return new Uint8Array(buffer)
}

async function readEntry(zip, name) {
  const entry = zip.entries.get(name)
  if (!entry) return null
  const { bytes, view } = zip
  const local = entry.localOffset
  if (view.getUint32(local, true) !== 0x04034b50) throw new Error('Word 文件已损坏（ZIP 头不正确）')
  const nameLength = readUint16(view, local + 26)
  const extraLength = readUint16(view, local + 28)
  const start = local + 30 + nameLength + extraLength
  const end = start + entry.compressed
  if (end > bytes.length) throw new Error('Word 文件已损坏（内容不完整）')
  const raw = bytes.subarray(start, end)
  if (entry.method === 0) return raw
  if (entry.method === 8) return inflateRaw(raw)
  throw new Error(`不支持的 DOCX 压缩方式（${entry.method}）`)
}

function paragraphText(paragraph) {
  let out = ''
  const walk = (node) => {
    if (!node) return
    if (node.nodeType === 3) {
      out += node.nodeValue
      return
    }
    if (node.nodeType !== 1) return
    const local = node.localName
    if (local === 't') {
      out += node.textContent || ''
      return
    }
    if (local === 'tab') {
      out += '\t'
      return
    }
    if (local === 'br' || local === 'cr') {
      out += '\n'
      return
    }
    if (local === 'delText') return
    for (const child of node.childNodes) walk(child)
  }
  walk(paragraph)
  return out
}

/** @param {ArrayBuffer} buffer @returns {Promise<string>} */
export async function extractDocxText(buffer) {
  const zip = readZipEntries(buffer)
  const documentEntry = zip.entries.has('word/document.xml')
    ? 'word/document.xml'
    : [...zip.entries.keys()].find((name) => /^word\/document\d*\.xml$/.test(name))
  if (!documentEntry) throw new Error('这个文件不是有效的 Word 文档（缺少正文）')

  const xmlBytes = await readEntry(zip, documentEntry)
  if (!xmlBytes) throw new Error('读取 Word 正文失败')
  const xml = new TextDecoder('utf-8').decode(xmlBytes)
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Word 正文解析失败，文件可能已损坏')
  }

  const paragraphs = doc.getElementsByTagNameNS(WORD_NS, 'p')
  const lines = []
  for (let index = 0; index < paragraphs.length; index += 1) {
    const text = paragraphText(paragraphs[index]).replace(/\u00a0/g, ' ')
    lines.push(text)
  }

  // 页眉页脚里偶尔会有姓名/联系方式，追加在末尾。
  const extras = []
  for (const name of ['word/header1.xml', 'word/header2.xml', 'word/footer1.xml', 'word/footer2.xml']) {
    if (!zip.entries.has(name)) continue
    try {
      const bytes = await readEntry(zip, name)
      if (!bytes) continue
      const extraDoc = new DOMParser().parseFromString(new TextDecoder('utf-8').decode(bytes), 'application/xml')
      const nodes = extraDoc.getElementsByTagNameNS(WORD_NS, 'p')
      const parts = []
      for (let index = 0; index < nodes.length; index += 1) parts.push(paragraphText(nodes[index]))
      const text = parts.join('\n').trim()
      if (text) extras.push(text)
    } catch (error) {
      /* 页眉页脚解析失败不影响正文 */
    }
  }

  return [...lines, ...extras].join('\n')
}