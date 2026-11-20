import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

export async function prepareDemonstrations(webRoot) {
  const profiles = JSON.parse(await readFile(new URL('../shared/demonstrations.json', webRoot), 'utf8'))
  await mkdir(new URL('public/training-videos/', webRoot), { recursive: true })
  for (const profile of Object.values(profiles)) {
    const destination = new URL('public' + profile.video, webRoot)
    const source = new URL('../mp4/' + profile.sourceFile, webRoot)
    const readOptional = file => readFile(file).catch(error => { if (error.code !== 'ENOENT') throw error })
    const bytes = await readOptional(source) ?? await readOptional(destination)
    if (!bytes) { console.warn('缺少示范素材：' + profile.sourceFile + '；请放入 rehab-platform-next/mp4/ 后重新构建。'); continue }
    if (createHash('sha256').update(bytes).digest('hex') !== profile.sha256) throw new Error('示范素材与版本摘要不一致：' + profile.sourceFile)
    await writeFile(destination, bytes)
  }
}
