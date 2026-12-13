import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

export const modelFiles = {
  'model_quantized.onnx': '16de7ea1146ca427e14938ec3e9abfdcaff0e6ac76434cd693ac35d761250bcb',
  'tokenizer.json': '249df0778f236f6ece390de0de746838ef25b9d6954b68c2ee71249e0a9d8fd4',
  'tokenizer_config.json': 'b87c8703482b0300d3da30e201519aa641f6a450f5eb5bf1e624afbf70c74d80',
}
export const runtimeVersions = { 'onnxruntime-web': '1.22.0', '@huggingface/tokenizers': '0.2.0' }
export const runtimeFiles = {
  'onnxruntime-web/dist/ort.wasm.min.mjs': '6ef726f355b791129f7ddf3f62e7877a16b9b777abe87004b8ab306e6b9cf265',
  'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs': '30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8',
  'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm': '71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4',
  '@huggingface/tokenizers/dist/tokenizers.min.mjs': '258e46332101335ce8d95aed7745b19ac3b46d37f3e159a89cf894c2ea9b1d3a',
}

export async function checkBgeAssets(modelDir, modules) {
  for (const [pkg, version] of Object.entries(runtimeVersions)) {
    const metadata = JSON.parse(await readFile(join(modules, pkg, 'package.json'), 'utf8'))
    assert.equal(metadata.version, version, `Unexpected runtime package ${pkg}`)
  }
  const entries = [
    ...Object.entries(modelFiles).map(([name, hash]) => [join(modelDir, name), hash]),
    ...Object.entries(runtimeFiles).map(([name, hash]) => [join(modules, name), hash]),
  ]
  for (const [path, expected] of entries) {
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    assert.equal(hash.digest('hex'), expected, `Unexpected BGE-M3 asset ${basename(path)}`)
  }
}
