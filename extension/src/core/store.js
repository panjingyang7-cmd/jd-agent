/** 本地存储：API 配置、简历正文、上次使用的 JD，全部只存在浏览器本机。 */

const platform = window.JDPlatform
const SETTINGS_KEY = 'settings'
const RESUME_KEY = 'resume'
const JD_KEY = 'lastJd'

export const DEFAULT_SETTINGS = {
  baseURL: '',
  apiKey: '',
  model: '',
  visionModel: '',
  name: '',
  style: '亲和真诚',
  variants: 1,
  fastMode: true,
  jdAnchors: true,
}

/** 常见服务商预设：只填接口地址和常用模型名，Key 需要用户自己填。 */
export const PRESETS = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseURL: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    visionModel: '',
    note: '纯文本模型，JD 截图需另配视觉模型，或直接粘贴文字',
  },
  {
    id: 'qwen',
    label: '通义千问',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen3.7-flash',
    visionModel: 'qwen-vl-max-latest',
    note: '文本 + 截图识别都支持；想更强可换成 qwen3.7-plus',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-plus',
    visionModel: 'glm-4v-plus',
    note: '文本 + 截图识别都支持',
  },
  {
    id: 'moonshot',
    label: 'Kimi',
    baseURL: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
    visionModel: 'moonshot-v1-8k-vision-preview',
    note: '文本 + 截图识别都支持',
  },
  {
    id: 'siliconflow',
    label: '硅基流动',
    baseURL: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-72B-Instruct',
    visionModel: 'Qwen/Qwen2-VL-72B-Instruct',
    note: '文本 + 截图识别都支持',
  },
]

export async function loadSettings() {
  const raw = await platform.storageGet(SETTINGS_KEY)
  const value = raw && raw[SETTINGS_KEY]
  return { ...DEFAULT_SETTINGS, ...(value && typeof value === 'object' ? value : {}) }
}

export async function saveSettings(settings) {
  const payload = {
    baseURL: String(settings.baseURL ?? '').trim(),
    apiKey: String(settings.apiKey ?? '').trim(),
    model: String(settings.model ?? '').trim(),
    visionModel: String(settings.visionModel ?? '').trim(),
    name: String(settings.name ?? '').trim(),
    style: settings.style,
    variants: Number(settings.variants) || DEFAULT_SETTINGS.variants,
    fastMode: settings.fastMode !== false,
    jdAnchors: settings.jdAnchors !== false,
  }
  await platform.storageSet({ [SETTINGS_KEY]: payload })
  return payload
}

export async function loadResume() {
  const raw = await platform.storageGet(RESUME_KEY)
  const value = raw && raw[RESUME_KEY]
  if (!value || typeof value.text !== 'string' || !value.text.trim()) return null
  return {
    text: value.text,
    fileName: typeof value.fileName === 'string' ? value.fileName : '',
    updatedAt: Number(value.updatedAt) || 0,
  }
}

export function onResumeChange(callback) {
  if (globalThis.chrome?.runtime?.id && globalThis.chrome.storage?.onChanged) {
    globalThis.chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && Object.hasOwn(changes, RESUME_KEY)) callback()
    })
  } else {
    window.addEventListener('storage', event => {
      if (event.key === `jdagent:${RESUME_KEY}`) callback()
    })
  }
}

export async function saveResume(resume) {
  const payload = {
    text: String(resume.text ?? '').trim(),
    fileName: String(resume.fileName ?? '').trim(),
    updatedAt: Date.now(),
  }
  await platform.storageSet({ [RESUME_KEY]: payload })
  return payload
}

export async function clearResume() {
  await platform.storageRemove(RESUME_KEY)
}

export async function loadLastJd() {
  const raw = await platform.storageGet(JD_KEY)
  const value = raw && raw[JD_KEY]
  return typeof value === 'string' ? value : ''
}

export async function saveLastJd(jd) {
  const text = String(jd ?? '').slice(0, 20000)
  await platform.storageSet({ [JD_KEY]: text })
}

export async function clearAll() {
  await platform.storageRemove([SETTINGS_KEY, RESUME_KEY, JD_KEY])
}
