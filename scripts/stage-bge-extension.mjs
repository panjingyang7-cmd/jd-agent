/** Assemble an opt-in unpacked extension from verified local assets, without changing dist/ or the source tree. */
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, link, mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { checkBgeAssets, modelFiles, runtimeFiles } from './bge-assets.mjs'

const { values, positionals } = parseArgs({ options: { 'check-panel': { type: 'boolean' } }, allowPositionals: true })
if (positionals.length !== 2) throw new Error('Usage: node scripts/stage-bge-extension.mjs [--check-panel] MODEL_DIR NODE_MODULES_DIR')
const [modelDir, modules] = positionals.map(path => resolve(path))
const checkPanel = values['check-panel']
const root = fileURLToPath(new URL('..', import.meta.url))
const build = join(root, 'build')
if (checkPanel) await rm(join(build, 'panel-ui-hybrid-check.json'), { force: true })
const python = process.platform === 'win32' ? 'python' : 'python3'
const { stdout } = await promisify(execFile)(python, ['-B', join(root, 'scripts', 'pack-extension.py'), '--list-source'])
const sourceFiles = JSON.parse(stdout)
await checkBgeAssets(modelDir, modules)

async function linkOrCopy(source, destination) {
  const resolved = await realpath(source)
  // Windows cannot unlink some read-only files without changing their shared attributes.
  if (process.platform === 'win32' && !((await stat(resolved)).mode & 0o222)) {
    await copyFile(resolved, destination)
    return
  }
  try {
    await link(resolved, destination)
  } catch (error) {
    const unavailable = ['EXDEV', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EMLINK'].includes(error.code)
    // libuv maps Windows ERROR_INVALID_FUNCTION to EISDIR.
    if (!unavailable && !(process.platform === 'win32' && error.code === 'EISDIR')) throw error
    await copyFile(resolved, destination)
  }
}

await mkdir(build, { recursive: true })
const staged = await mkdtemp(join(build, checkPanel ? 'bge-panel-check-' : 'bge-extension-'))
const stageAsset = checkPanel ? linkOrCopy : copyFile
let keepBundle = false
try {
  for (const name of sourceFiles) {
    const destination = join(staged, name)
    await mkdir(dirname(destination), { recursive: true })
    await copyFile(join(root, 'extension', name), destination)
  }
  const target = join(staged, 'technical-model')
  await mkdir(target)
  await copyFile(join(root, 'LICENSE'), join(staged, 'LICENSE'))
  await copyFile(join(modules, '@huggingface/tokenizers/LICENSE'), join(target, 'LICENSE-tokenizers'))
  for (const name of Object.keys(modelFiles)) await stageAsset(join(modelDir, name), join(target, name))
  for (const path of Object.keys(runtimeFiles)) await stageAsset(join(modules, path), join(target, basename(path)))
  await writeFile(join(target, 'NOTICE.md'), [
    'BGE-M3 ONNX int8, based on BAAI/bge-m3 (MIT), conversion by gpahal.',
    'https://huggingface.co/gpahal/bge-m3-onnx-int8/tree/2b34e84df040034d4b9eabb62383a87c18955822',
    'https://huggingface.co/BAAI/bge-m3',
    'ONNX Runtime Web 1.22.0 (MIT) © Microsoft Corporation.',
    'https://github.com/microsoft/onnxruntime/blob/v1.22.0/LICENSE',
    'Hugging Face Tokenizers 0.2.0 (Apache 2.0).',
  ].join('\n') + '\n')
  if (checkPanel) {
    const child = spawn(process.execPath, ['scripts/check-panel-ui.mjs'], {
      cwd: root,
      env: { ...process.env, JD_DEMO_EXTENSION_ROOT: staged, JD_TEST_MATCH_MODEL: '1' },
      stdio: 'inherit',
    })
    const [code] = await once(child, 'exit')
    process.exitCode = code ?? 1
  } else {
    keepBundle = true
  }
} finally {
  if (!keepBundle) await rm(staged, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
if (keepBundle) console.log(staged)
