import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { prepareDemonstrations } from './prepare-demonstrations.mjs'

const root = new URL('../', import.meta.url)
await prepareDemonstrations(root)
const packageWasm = new URL('node_modules/@mediapipe/tasks-vision/wasm/', root)
const publicWasm = new URL('public/wasm/', root)

await mkdir(publicWasm, { recursive: true })
await Promise.all((await readdir(packageWasm)).map(name => copyFile(new URL(name, packageWasm), new URL(name, publicWasm))))

async function prepareModel(manifestName) {
  const manifest = JSON.parse(await readFile(new URL(`public/models/${manifestName}`, root), 'utf8'))
  const model = new URL(`public/models/${manifest.file}`, root)
  const localReference = new URL(`../../rehab-platform/web/public/models/${manifest.file}`, root)
  const readOptional = path => readFile(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  const installedModel = await readOptional(model)
  let bytes = installedModel ?? await readOptional(localReference)
  if (!bytes) {
    const response = await fetch(manifest.source, { signal: AbortSignal.timeout(60_000) })
    if (!response.ok) throw new Error(`${manifest.file} 下载失败（HTTP ${response.status}）`)
    bytes = Buffer.from(await response.arrayBuffer())
  }
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (bytes.length !== manifest.bytes || digest !== manifest.sha256) throw new Error(`${manifest.file} 完整性校验失败`)
  if (!installedModel) await writeFile(model, bytes)
}

await Promise.all(['manifest.json', 'hand-manifest.json'].map(prepareModel))
