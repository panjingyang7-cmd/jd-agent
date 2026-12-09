/** Assemble an opt-in unpacked extension from verified local assets, without changing dist/ or the source tree. */
import { copyFile, cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkBgeAssets, modelFiles, runtimeFiles } from './bge-assets.mjs'

const [modelDir, modules] = process.argv.slice(2).map(path => resolve(path))
if (!modelDir || !modules) throw new Error('Usage: node scripts/stage-bge-extension.mjs MODEL_DIR NODE_MODULES_DIR')
await checkBgeAssets(modelDir, modules)

const root = fileURLToPath(new URL('..', import.meta.url))
const build = join(root, 'build')
await mkdir(build, { recursive: true })
const staged = await mkdtemp(join(build, 'bge-extension-'))
try {
  await cp(join(root, 'extension'), staged, { recursive: true })
  const target = join(staged, 'technical-model')
  await mkdir(target)
  await Promise.all([
    copyFile(join(root, 'LICENSE'), join(staged, 'LICENSE')),
    copyFile(join(modules, '@huggingface/tokenizers/LICENSE'), join(target, 'LICENSE-tokenizers')),
    ...Object.keys(modelFiles).map(name => copyFile(join(modelDir, name), join(target, name))),
    ...Object.keys(runtimeFiles).map(path => copyFile(join(modules, path), join(target, basename(path)))),
    writeFile(join(target, 'NOTICE.md'), [
      'BGE-M3 ONNX int8, based on BAAI/bge-m3 (MIT), conversion by gpahal.',
      'https://huggingface.co/gpahal/bge-m3-onnx-int8/tree/2b34e84df040034d4b9eabb62383a87c18955822',
      'https://huggingface.co/BAAI/bge-m3',
      'ONNX Runtime Web 1.22.0 (MIT) © Microsoft Corporation.',
      'https://github.com/microsoft/onnxruntime/blob/v1.22.0/LICENSE',
      'Hugging Face Tokenizers 0.2.0 (Apache 2.0).',
    ].join('\n') + '\n'),
  ])
} catch (error) {
  await rm(staged, { recursive: true, force: true })
  throw error
}
console.log(staged)
