/**
 * JD Agent 的浏览器页面：左侧贴 JD，右侧出候选版本，可一键复制。
 * 通过 Host 已鉴权的 /api 通道直接生成，不依赖对话。
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-jd-agent',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useMemo, useRef, useState } = React

    const DICT = {
      zh: {
        title: 'JD Agent',
        subtitle: '贴 JD，出可直接发送的 BOSS 直聘打招呼',
        feedback: '反馈与建议',
        jdLabel: '招聘 JD',
        jdPlaceholder: '把招聘软件上的 JD 全文粘贴到这里…',
        styleLabel: '风格',
        variantsLabel: '候选版本',
        modelLabel: '模型',
        generate: '生成打招呼',
        generating: '生成中…',
        copy: '复制',
        copied: '已复制',
        empty: '左侧贴入 JD 后点「生成打招呼」，这里会出现候选版本。',
        needJd: '请先粘贴 JD。',
        chars: '字',
        angle: '侧重点',
        notPassed: '未通过自检',
        close: '返回对话',
        recognize: '识别截图',
        recognizing: '识别中…',
        recognized: '已识别截图，核对文字后再点生成',
        visionTag: '图片',
        imageOnly: '请选择 PNG / JPEG / WebP / GIF 图片',
        imageTooBig: '图片超过 8MB，请先压缩或裁剪',
        progress: '生成中',
        seconds: '秒',
        cancel: '取消',
        cancelled: '已取消',
        pending: '等待中…',
        running: '生成中…',
        retrying: '未通过自检，正在重写',
        modelFailed: '模型调用失败，已换下一个',
        retry: '重试',
        stalled: '比预期久，模型可能较慢，可以继续等或取消',
      },
      en: {
        title: 'JD Agent',
        subtitle: 'Paste a JD, get a ready-to-send BOSS Zhipin greeting',
        feedback: 'Feedback and suggestions',
        jdLabel: 'Job description',
        jdPlaceholder: 'Paste the full JD here…',
        styleLabel: 'Style',
        variantsLabel: 'Variants',
        modelLabel: 'Model',
        generate: 'Generate',
        generating: 'Generating…',
        copy: 'Copy',
        copied: 'Copied',
        empty: 'Paste a JD on the left, then press Generate.',
        needJd: 'Paste a JD first.',
        chars: 'chars',
        angle: 'Focus',
        notPassed: 'Needs review',
        close: 'Back to chat',
        recognize: 'Read screenshot',
        recognizing: 'Reading…',
        recognized: 'Screenshot read; check the text before generating',
        visionTag: 'image',
        imageOnly: 'Choose a PNG / JPEG / WebP / GIF image',
        imageTooBig: 'Image is larger than 8MB; compress or crop it first',
        progress: 'Generating',
        seconds: 's',
        cancel: 'Cancel',
        cancelled: 'Cancelled',
        pending: 'Queued…',
        running: 'Generating…',
        retrying: 'Failed the check, rewriting',
        modelFailed: 'Model call failed; tried the next one',
        retry: 'Retry',
        stalled: 'Taking longer than usual; you can keep waiting or cancel',
      },
    }
    const STYLES = [
      { id: '亲和真诚', label: '亲和真诚' },
      { id: '专业干练', label: '专业干练' },
      { id: '简洁高效', label: '简洁高效' },
    ]

    const c = {
      bg: 'var(--dsw-alias-bg-base)',
      layer: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      border: 'var(--dsw-alias-border-l1)',
      border2: 'var(--dsw-alias-border-l2)',
      text: 'var(--dsw-alias-label-primary)',
      sub: 'var(--dsw-alias-label-secondary)',
      brand: 'var(--dsw-alias-brand-primary)',
      error: 'var(--dsw-alias-state-error-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      ok: 'var(--dsw-alias-state-success-primary)',
    }

    const inputStyle = {
      width: '100%',
      boxSizing: 'border-box',
      background: c.layer2,
      color: c.text,
      border: `1px solid ${c.border}`,
      borderRadius: 8,
      padding: '7px 10px',
      font: 'inherit',
      outline: 'none',
    }

    /** 复制文本：优先剪贴板 API，退回隐藏 textarea。 */
    async function copyText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch {
        // 继续走退回方案。
      }
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(area)
        return ok
      } catch {
        return false
      }
    }

    async function requestJson(path, init) {
      const response = await fetch(path, init)
      let data = null
      try {
        data = await response.json()
      } catch {
        throw new Error(`HTTP ${response.status}`)
      }
      if (!response.ok) throw new Error(data && data.error ? data.error : `HTTP ${response.status}`)
      return data
    }

    function CopyButton({ text, t }) {
      const [copied, setCopied] = useState(false)
      const timer = useRef(null)
      useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current) }, [])
      return h('button', {
        type: 'button',
        onClick: async () => {
          const ok = await copyText(text)
          if (!ok) return
          setCopied(true)
          if (timer.current !== null) clearTimeout(timer.current)
          timer.current = setTimeout(() => setCopied(false), 1600)
        },
        style: {
          border: `1px solid ${copied ? c.ok : c.border2}`,
          background: 'transparent',
          color: copied ? c.ok : c.text,
          borderRadius: 7,
          padding: '5px 14px',
          cursor: 'pointer',
          font: 'inherit',
          flex: 'none',
        },
      }, copied ? t('copied') : t('copy'))
    }

    function readFileAsDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error('读取图片失败'))
        reader.readAsDataURL(file)
      })
    }

    /**
     * 错误边界：渲染异常时显示可读信息，避免整块面板白屏。
     * 必须用组件方式消费，才能把异常限制在页面内部。
     */
    class Boundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error) {
        // 宿主控制台仍会记录一次，方便排查。
        if (typeof console !== 'undefined' && console.error) console.error('[jd-agent] render failed', error)
      }

      render() {
        if (this.state.error) {
          return h('div', {
            style: {
              padding: 24,
              fontSize: 13,
              lineHeight: 1.7,
              color: 'var(--dsw-alias-state-error-primary)',
              background: 'var(--dsw-alias-bg-base)',
              height: '100%',
              boxSizing: 'border-box',
              whiteSpace: 'pre-wrap',
            },
          }, `JD Agent 页面渲染出错：${String(this.state.error && this.state.error.message ? this.state.error.message : this.state.error)}`)
        }
        return this.props.children
      }
    }

    /** 页面局部样式：只放关键帧，颜色仍然走主题 token。 */
    function Styles() {
      return h('style', null,
        '@keyframes jd-agent-spin{to{transform:rotate(360deg)}}'
        + '@keyframes jd-agent-sheen{0%{background-position:0% 0}100%{background-position:-200% 0}}')
    }

    function Spinner({ size = 12 }) {
      return h('span', {
        'aria-hidden': true,
        style: {
          width: size,
          height: size,
          flex: 'none',
          display: 'inline-block',
          borderRadius: '50%',
          border: `2px solid ${c.border2}`,
          borderTopColor: c.brand,
          animation: 'jd-agent-spin 0.9s linear infinite',
        },
      })
    }

    function Page({ t }) {
      const [jd, setJd] = useState('')
      const [style, setStyle] = useState(STYLES[0].id)
      const [count, setCount] = useState(3)
      const [providers, setProviders] = useState([])
      const [provider, setProvider] = useState('')
      const [models, setModels] = useState([])
      const [model, setModel] = useState('')
      const [loading, setLoading] = useState(false)
      const [recognizing, setRecognizing] = useState(false)
      const [note, setNote] = useState('')
      const [error, setError] = useState('')
      /** 生成进度：每个版本一张卡片，边生成边更新。 */
      const [progress, setProgress] = useState(null)
      const [elapsed, setElapsed] = useState(0)
      const [failures, setFailures] = useState([])
      const fileInput = useRef(null)
      const abortRef = useRef(null)

      // 生成期间每秒刷新计时，让用户看到它在动。
      useEffect(() => {
        if (!loading) return undefined
        const startedAt = Date.now()
        setElapsed(0)
        const timer = setInterval(() => setElapsed(Math.round((Date.now() - startedAt) / 1000)), 1000)
        return () => clearInterval(timer)
      }, [loading])

      useEffect(() => {
        let alive = true
        requestJson('/api/jd-agent/providers')
          .then(data => {
            if (!alive) return
            const list = Array.isArray(data.providers) ? data.providers : []
            setProviders(list)
            const preferred = data.fallback && data.fallback.provider
            const fallbackId = list.some(item => item.id === preferred) ? preferred : (list[0] ? list[0].id : '')
            setProvider(prev => prev || fallbackId)
          })
          .catch(err => { if (alive) setError(err.message) })
        return () => { alive = false }
      }, [])

      useEffect(() => {
        if (!provider) return undefined
        let alive = true
        requestJson(`/api/jd-agent/models?provider=${encodeURIComponent(provider)}`)
          .then(data => {
            if (!alive) return
            const list = Array.isArray(data.models) ? data.models : []
            setModels(list)
            setModel(list[0] ? list[0].id : '')
          })
          .catch(err => { if (alive) { setModels([]); setError(err.message) } })
        return () => { alive = false }
      }, [provider])

      const hanzi = useMemo(() => (jd.match(/[\u4e00-\u9fff]/g) ?? []).length, [jd])

      /** 截图 → 文字：识别结果填进左栏，由用户核对后再生成。 */
      const recognize = async (file) => {
        if (!file) return
        if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type || '')) { setError(t('imageOnly')); return }
        if (file.size > 8 * 1024 * 1024) { setError(t('imageTooBig')); return }
        setRecognizing(true)
        setError('')
        setNote('')
        try {
          const image = await readFileAsDataUrl(file)
          const data = await requestJson('/api/jd-agent/recognize', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ image, provider: provider || undefined, model: model || undefined }),
          })
          setJd(data.text || '')
          setNote(`${t('recognized')} · ${data.model || ''}`)
        } catch (err) {
          setError(err.message)
        } finally {
          setRecognizing(false)
          if (fileInput.current) fileInput.current.value = ''
        }
      }

      /** 把一条流式事件合并进进度状态。 */
      const applyEvent = (event) => {
        if (!event || typeof event.type !== 'string') return
        if (event.type === 'start') {
          const angles = Array.isArray(event.angles) ? event.angles : []
          setProgress({
            cards: angles.map(angle => ({ angle, state: 'pending', greeting: '', checksPassed: true, issues: [] })),
            model: '',
          })
          return
        }
        if (event.type === 'model') {
          setProgress(prev => (prev ? { ...prev, model: `${event.provider}/${event.model}` } : prev))
          return
        }
        if (event.type === 'model-failed') {
          setFailures(prev => [...prev, `${event.provider}/${event.model}: ${event.message}`])
          return
        }
        if (event.type === 'variant-start' || event.type === 'variant-retry') {
          setProgress(prev => {
            if (!prev) return prev
            const cards = prev.cards.map(card => (card.angle === event.angle
              ? { ...card, state: event.type === 'variant-retry' ? 'retry' : 'running' }
              : card))
            return { ...prev, cards }
          })
          return
        }
        if (event.type === 'variant-done') {
          const variant = event.variant ?? {}
          setProgress(prev => {
            if (!prev) return prev
            const exists = prev.cards.some(card => card.angle === variant.angle)
            const next = variant.angle === undefined ? null : {
              angle: variant.angle,
              state: 'done',
              greeting: variant.greeting ?? '',
              checksPassed: variant.checksPassed !== false,
              issues: Array.isArray(variant.issues) ? variant.issues : [],
            }
            const cards = exists
              ? prev.cards.map(card => (card.angle === variant.angle ? next ?? card : card))
              : [...prev.cards, next].filter(Boolean)
            return { ...prev, cards }
          })
          return
        }
        if (event.type === 'done') {
          const list = event.result && Array.isArray(event.result.variants) ? event.result.variants : []
          if (list.length > 0) {
            // 以最终结果为准补齐卡片，避免漏掉某个事件时留下空洞。
            setProgress(prev => ({
              model: prev?.model ?? '',
              cards: list.map(variant => ({
                angle: variant.angle,
                state: 'done',
                greeting: variant.greeting ?? '',
                checksPassed: variant.checksPassed !== false,
                issues: Array.isArray(variant.issues) ? variant.issues : [],
              })),
            }))
          }
          return
        }
        if (event.type === 'error') {
          setError(event.aborted ? t('cancelled') : event.message)
        }
      }

      const submit = async () => {
        if (jd.trim().length === 0) { setError(t('needJd')); return }
        const controller = new AbortController()
        abortRef.current = controller
        setLoading(true)
        setError('')
        setNote('')
        setFailures([])
        setProgress({ cards: [], model: '' })
        try {
          const response = await fetch('/api/jd-agent/stream', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              jd,
              style,
              variants: count,
              provider: provider || undefined,
              model: model || undefined,
            }),
            signal: controller.signal,
          })
          if (!response.ok || response.body === null) {
            throw new Error(`HTTP ${response.status}`)
          }
          const reader = response.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          while (true) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            let index = buffer.indexOf('\n\n')
            while (index >= 0) {
              const chunk = buffer.slice(0, index)
              buffer = buffer.slice(index + 2)
              for (const line of chunk.split('\n')) {
                if (!line.startsWith('data: ')) continue
                try {
                  applyEvent(JSON.parse(line.slice(6)))
                } catch {
                  // 单个事件解析失败不影响后续。
                }
              }
              index = buffer.indexOf('\n\n')
            }
          }
        } catch (err) {
          if (err && err.name === 'AbortError') setError(t('cancelled'))
          else setError(err instanceof Error ? err.message : String(err))
        } finally {
          setLoading(false)
          abortRef.current = null
        }
      }

      const cancel = () => {
        if (abortRef.current) abortRef.current.abort()
      }

      const cards = progress && Array.isArray(progress.cards) ? progress.cards : []
      const doneCount = cards.filter(card => card.state === 'done').length

      const label = key => h('div', {
        style: { fontSize: 12, color: c.sub, marginBottom: 6 },
      }, t(key))

      const left = h('div', {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          minWidth: 0,
          padding: '18px 18px 18px 22px',
          borderRight: `1px solid ${c.border}`,
          overflow: 'hidden',
        },
      }, [
        h('div', { key: 'head' }, [
          h('div', { key: 'title', style: { fontSize: 15, fontWeight: 600 } }, t('title')),
          h('div', {
            key: 'sub',
            style: { display: 'flex', flexWrap: 'wrap', columnGap: 12, fontSize: 12, color: c.sub, marginTop: 4 },
          }, [
            h('span', { key: 'subtitle' }, t('subtitle')),
            h('a', {
              key: 'feedback',
              href: 'https://github.com/panjingyang7-cmd/jd-agent/issues/new/choose',
              target: '_blank',
              rel: 'noopener noreferrer',
              style: { color: c.text, textDecoration: 'underline' },
            }, t('feedback')),
          ]),
        ]),
        h('div', {
          key: 'jd',
          style: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 },
        }, [
          h('div', {
            key: 'label-row',
            style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 },
          }, [
            h('span', { key: 'l', style: { fontSize: 12, color: c.sub } }, t('jdLabel')),
            h('span', { key: 'grow', style: { flex: '1 1 auto' } }),
            h('input', {
              key: 'file',
              ref: fileInput,
              type: 'file',
              accept: 'image/png,image/jpeg,image/webp,image/gif',
              style: { display: 'none' },
              onChange: event => {
                const file = event.target.files && event.target.files[0]
                if (file) recognize(file)
              },
            }),
            h('button', {
              key: 'pick',
              type: 'button',
              disabled: recognizing,
              onClick: () => { if (fileInput.current) fileInput.current.click() },
              style: {
                border: `1px solid ${c.border2}`,
                background: 'transparent',
                color: c.sub,
                borderRadius: 7,
                padding: '3px 10px',
                font: 'inherit',
                fontSize: 12,
                cursor: recognizing ? 'progress' : 'pointer',
              },
            }, recognizing ? t('recognizing') : t('recognize')),
          ]),
          h('textarea', {
            key: 'area',
            value: jd,
            placeholder: t('jdPlaceholder'),
            onChange: event => { setJd(event.target.value); setNote('') },
            onPaste: event => {
              const items = event.clipboardData && event.clipboardData.files
              const file = items && items[0]
              if (file && /^image\//.test(file.type || '')) {
                event.preventDefault()
                recognize(file)
              }
            },
            style: {
              ...inputStyle,
              flex: '1 1 auto',
              minHeight: 180,
              resize: 'none',
              lineHeight: 1.6,
              padding: '10px 12px',
            },
          }),
          h('div', { key: 'count', style: { fontSize: 11, color: c.sub, marginTop: 4 } }, `${hanzi} ${t('chars')}`),
          recognizing
            ? h('div', { key: 'rec', style: { fontSize: 11, color: c.sub, marginTop: 4 } }, t('recognizing'))
            : null,
          note
            ? h('div', { key: 'note', style: { fontSize: 11, color: c.ok, marginTop: 4 } }, note)
            : null,
        ]),
        h('div', {
          key: 'controls',
          style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
        }, [
          h('div', { key: 'style' }, [
            label('styleLabel'),
            h('select', {
              key: 's',
              value: style,
              onChange: event => setStyle(event.target.value),
              style: inputStyle,
            }, STYLES.map(item => h('option', { key: item.id, value: item.id }, item.label))),
          ]),
          h('div', { key: 'variants' }, [
            label('variantsLabel'),
            h('select', {
              key: 'v',
              value: count,
              onChange: event => setCount(Number(event.target.value)),
              style: inputStyle,
            }, [1, 2, 3].map(n => h('option', { key: n, value: n }, `${n}`))),
          ]),
          h('div', { key: 'provider' }, [
            label('modelLabel'),
            h('select', {
              key: 'p',
              value: provider,
              onChange: event => setProvider(event.target.value),
              style: inputStyle,
            }, providers.map(item => h('option', { key: item.id, value: item.id }, item.name || item.id))),
          ]),
          h('div', { key: 'model' }, [
            h('div', { style: { fontSize: 12, color: c.sub, marginBottom: 6 } }, '\u00a0'),
            h('select', {
              key: 'm',
              value: model,
              onChange: event => setModel(event.target.value),
              style: inputStyle,
            }, models.map(item => h('option', { key: item.id, value: item.id },
              item.vision ? `${item.name || item.id} · ${t('visionTag')}` : (item.name || item.id)))),
          ]),
        ]),
        h('div', {
          key: 'actions',
          style: { display: 'flex', gap: 8 },
        }, [
          h('button', {
            key: 'go',
            type: 'button',
            disabled: loading,
            onClick: submit,
            style: {
              flex: '1 1 auto',
              border: 'none',
              borderRadius: 8,
              padding: '10px 16px',
              background: c.brand,
              color: '#fff',
              font: 'inherit',
              fontWeight: 600,
              cursor: loading ? 'progress' : 'pointer',
              opacity: loading ? 0.75 : 1,
            },
          }, loading ? `${t('generating')} ${elapsed}${t('seconds')}` : t('generate')),
          loading
            ? h('button', {
              key: 'cancel',
              type: 'button',
              onClick: cancel,
              style: {
                flex: 'none',
                border: `1px solid ${c.border2}`,
                background: 'transparent',
                color: c.text,
                borderRadius: 8,
                padding: '10px 16px',
                font: 'inherit',
                cursor: 'pointer',
              },
            }, t('cancel'))
            : null,
        ]),
        error
          ? h('div', {
            key: 'err',
            role: 'alert',
            style: { fontSize: 12, color: c.error, lineHeight: 1.5, whiteSpace: 'pre-wrap' },
          }, error)
          : null,
      ])

      const right = h('div', {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          minWidth: 0,
          padding: '18px 22px 18px 18px',
          overflowY: 'auto',
        },
      }, (cards.length === 0 && failures.length === 0)
        ? [h('div', {
          key: 'empty',
          style: { color: c.sub, fontSize: 13, lineHeight: 1.7, marginTop: 8 },
        }, t('empty'))]
        : [
          loading
            ? h('div', {
              key: 'progress',
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 12,
                color: c.sub,
                background: c.layer,
                border: `1px solid ${c.border}`,
                borderRadius: 8,
                padding: '8px 12px',
              },
            }, [
              h(Spinner, { key: 'spin' }),
              h('span', { key: 'text' }, `${t('progress')} ${doneCount}/${cards.length || count} · ${elapsed}${t('seconds')}`),
              h('span', { key: 'grow', style: { flex: '1 1 auto' } }),
              elapsed >= 60
                ? h('span', { key: 'slow', style: { color: c.warn, fontSize: 11 } }, t('stalled'))
                : null,
            ])
            : null,
          ...failures.map((message, index) => h('div', {
            key: `fail-${index}`,
            style: { fontSize: 11.5, color: c.warn, lineHeight: 1.5 },
          }, `${t('modelFailed')}：${message}`)),
          ...cards.map((item, index) => h('div', {
            key: `${item.angle}-${index}`,
            style: {
              background: c.layer,
              border: `1px solid ${item.state === 'done' ? c.border : c.border2}`,
              borderRadius: 10,
              padding: '12px 14px',
            },
          }, [
            h('div', {
              key: 'head',
              style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 },
            }, [
              h('span', {
                key: 'angle',
                style: {
                  fontSize: 12,
                  color: c.brand,
                  background: c.layer2,
                  borderRadius: 999,
                  padding: '2px 10px',
                  flex: 'none',
                },
              }, `${t('angle')}：${item.angle}`),
              item.state !== 'done'
                ? h('span', {
                  key: 'state',
                  style: { fontSize: 11, color: c.sub, display: 'flex', alignItems: 'center', gap: 6 },
                }, [
                  h(Spinner, { key: 's', size: 11 }),
                  h('span', { key: 'x' }, item.state === 'retry' ? t('retrying') : item.state === 'running' ? t('running') : t('pending')),
                ])
                : null,
              h('span', { key: 'grow', style: { flex: '1 1 auto' } }),
              item.state === 'done'
                ? h(CopyButton, { key: 'copy', text: item.greeting || '', t })
                : null,
            ]),
            item.state === 'done'
              ? h('div', {
                key: 'body',
                style: { fontSize: 13.5, lineHeight: 1.75, whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
              }, item.greeting || '')
              : h('div', {
                key: 'skeleton',
                'aria-hidden': true,
                style: {
                  height: 44,
                  borderRadius: 6,
                  background: `linear-gradient(90deg, ${c.layer2}, ${c.border}, ${c.layer2})`,
                  backgroundSize: '200% 100%',
                  animation: 'jd-agent-sheen 1.4s ease-in-out infinite',
                  opacity: 0.7,
                },
              }),
            item.state === 'done' && item.checksPassed === false
              ? h('div', {
                key: 'issues',
                style: { marginTop: 8, fontSize: 11.5, color: c.warn, lineHeight: 1.5 },
              }, [
                h('div', { key: 'label', style: { fontWeight: 600 } }, t('notPassed')),
                ...(Array.isArray(item.issues) ? item.issues : []).map((issue, i) =>
                  h('div', { key: `i${i}` }, `· ${issue}`)),
              ])
              : null,
          ])),
        ])

      return h('div', {
        style: {
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 0.9fr) minmax(0, 1.1fr)',
          height: '100%',
          minHeight: 420,
          minWidth: 0,
          background: c.bg,
          color: c.text,
          fontFamily: 'inherit',
        },
      }, [h(Styles, { key: 'styles' }), left, right])
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        let t = key => (DICT.zh[key] !== undefined ? DICT.zh[key] : key)
        try {
          ctx.locale.register('jd-agent', 'zh', DICT.zh)
          ctx.locale.register('jd-agent', 'en', DICT.en)
          const bound = ctx.locale.bind('jd-agent')
          t = key => {
            try {
              const value = bound(key)
              return value === undefined || value === null ? (DICT.zh[key] ?? key) : value
            } catch {
              return DICT.zh[key] ?? key
            }
          }
        } catch {
          // 词典不可用时退回中文文本。
        }

        function JdAgentPage() {
          return h(Boundary, null, h(Page, { t }))
        }

        /** 侧边栏面板与 main 面板共用的身份。 */
        const PANEL_ID = 'jd-agent'

        /** 侧边栏面板列表里的图标入口；点击派发由 shell 负责。 */
        function JdAgentPanelIcon(props) {
          const size = props && Number.isFinite(props.size) ? props.size : 18
          return h('svg', {
            width: size,
            height: size,
            viewBox: '0 0 36 36',
            'aria-hidden': true,
            style: { display: 'block' },
          }, [
            h('path', {
              key: 'doc',
              d: 'M11 5.5h10.2L26 10.3v17.2a2.5 2.5 0 0 1-2.5 2.5h-12.5A2.5 2.5 0 0 1 8.5 27.5V8a2.5 2.5 0 0 1 2.5-2.5z',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 2,
            }),
            h('path', {
              key: 'lines',
              d: 'M12.5 13h8M12.5 17h5',
              stroke: 'currentColor',
              strokeWidth: 1.8,
              strokeLinecap: 'round',
            }),
            h('path', {
              key: 'bubble',
              d: 'M18 20h9a3 3 0 0 1 3 3v3a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-3a3 3 0 0 1 3-3z',
              fill: 'currentColor',
              opacity: 0.9,
            }),
          ])
        }

        function JdAgentEntry() {
          return h('button', {
            type: 'button',
            title: t('title'),
            'aria-label': t('title'),
            onClick: () => {
              // selectPanel 对未注册的面板会抛错，包一层避免点击变成静默失败。
              try {
                const layout = ctx.layout
                if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(PANEL_ID)
              } catch (error) {
                if (typeof console !== 'undefined' && console.error) console.error('[jd-agent] open panel failed', error)
              }
            },
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              border: 'none',
              background: 'transparent',
              color: c.sub,
              font: 'inherit',
              fontSize: 12,
              padding: '4px 8px',
              borderRadius: 6,
              cursor: 'pointer',
            },
          }, [
            h('span', { key: 'icon', style: { display: 'flex' } }, h(JdAgentPanelIcon, { key: 'i' })),
            h('span', { key: 'text' }, 'JD'),
          ])
        }

        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, JdAgentPage))
        // 侧边栏面板列表的正式入口：与 main 面板同 id，点击由 shell 自己派发。
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 10,
          label: () => t('title'),
          locale: 'jd-agent',
        }, JdAgentPanelIcon))
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: PANEL_ID,
          order: 20,
          label: t('title'),
        }, JdAgentEntry))
      },
    }
  },
})
