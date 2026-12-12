import { dot } from './technicalRetrieval.js'

function requireModel(condition, message) {
  if (!condition) throw new Error(message)
}

export async function loadBgeModel(directory) {
  const url = name => new URL(name, directory).href
  const localAsset = async name => {
    const response = await fetch(url(name), { redirect: 'error' })
    requireModel(response.ok, 'Local BGE-M3 asset unavailable')
    return response
  }

  // Check a small asset before importing dependencies. The standard extension has no model pack.
  const config = await (await localAsset('tokenizer_config.json')).json()
  const [ort, { Tokenizer }, tokenizerJson, model] = await Promise.all([
    import(url('ort.wasm.min.mjs')),
    import(url('tokenizers.min.mjs')),
    localAsset('tokenizer.json').then(response => response.json()),
    localAsset('model_quantized.onnx').then(response => response.arrayBuffer()),
  ])
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  ort.env.wasm.wasmPaths = { mjs: url('ort-wasm-simd-threaded.mjs'), wasm: url('ort-wasm-simd-threaded.wasm') }
  const tokenizer = new Tokenizer(tokenizerJson, config)
  const special = new Set(['cls_token', 'eos_token', 'pad_token', 'unk_token'].map(key => tokenizer.token_to_id(config[key])))
  requireModel(special.size === 4 && !special.has(undefined), 'Missing BGE-M3 special tokens')
  const started = performance.now()
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] })
  const sessionLoadMs = performance.now() - started
  const heads = ['dense_vecs', 'sparse_vecs']
  if (!heads.every(name => session.outputNames.includes(name))) {
    await session.release()
    throw new Error('BGE-M3 sparse and dense outputs are required')
  }

  return {
    sessionLoadMs,
    async encode(text) {
      const { ids, attention_mask: mask } = tokenizer.encode(text, { add_special_tokens: true })
      if (ids.length <= 2 || ids.length > 256) return null
      requireModel(ids[0] === 0 && ids.at(-1) === 2, 'Invalid BGE-M3 tokenization')
      const tensor = values => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length])
      const outputs = await session.run({ input_ids: tensor(ids), attention_mask: tensor(mask) }, heads)
      const dense = outputs.dense_vecs.data
      const sparse = outputs.sparse_vecs.data
      requireModel(dense.length === 1024 && Math.abs(dot(dense, dense) - 1) < 0.01 && sparse.length === ids.length, 'Invalid BGE-M3 vector shape')
      const weights = new Map()
      ids.forEach((id, index) => {
        const weight = sparse[index]
        requireModel(Number.isFinite(weight) && weight >= 0, 'Invalid BGE-M3 lexical weight')
        if (!special.has(id) && weight > (weights.get(id) ?? 0)) weights.set(id, weight)
      })
      return weights.size ? { dense, sparse: weights, tokens: ids.length } : null
    },
    release: () => session.release(),
  }
}
