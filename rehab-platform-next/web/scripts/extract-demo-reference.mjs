// Development utility: starts no server; run against a local Vite dev server.
// Writes raw observations for review, never silently promotes them to clinical standards.
import { chromium } from 'playwright'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const base = process.env.REHAB_REFERENCE_URL ?? 'http://127.0.0.1:8083/'
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use a local Vite server')
const root = new URL('../../', import.meta.url)
const profiles = JSON.parse(await readFile(new URL('shared/demonstrations.json', root), 'utf8'))
const browser = await chromium.launch({ executablePath: process.env.REHAB_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' })
try {
  const page = await browser.newPage()
  await page.route('**/__reference-frame/**', async route => {
    const parts = new URL(route.request().url()).pathname.split('/')
    const code = parts.at(-2), file = parts.at(-1)
    if (!profiles[code] || !/^\d+\.jpg$/.test(file)) return route.fulfill({ status: 404 })
    await route.fulfill({ contentType: 'image/jpeg', body: await readFile(new URL('.runtime/video-review/reference-frames/' + code + '/' + file, root)) })
  })
  await page.goto(base)
  const observations = await page.evaluate(async () => {
    const { openPoseLandmarker } = await import('/src/pose.ts')
    const { measure } = await import('/src/motion.ts')
    const output = {}
    for (const [code, stop] of [['assisted_abduction', 23], ['supported_elbow', 13.2]]) {
      const detector = await openPoseLandmarker()
      try {
        const frames = []
        for (let k = 1; k <= Math.round(stop * 5); k++) {
          const response = await fetch('/__reference-frame/' + code + '/' + k + '.jpg')
          if (!response.ok) throw new Error('Prepare decoded reference JPEGs with OpenCV first')
          const bitmap = await createImageBitmap(await response.blob())
          const result = detector.detectForVideo(bitmap, k * 200)
          const frame = { time: k / 5, width: bitmap.width, height: bitmap.height,
            poses: result.landmarks.length, points: result.landmarks.length === 1 ? result.landmarks[0] : [] }
          frames.push({ time: frame.time, right: measure(frame, code, 'RIGHT').angle, left: measure(frame, code, 'LEFT').angle,
            poses: frame.poses, joints: frame.points.length ? [11,12,13,14,15,16,23,24].map(i => ({i, visibility:frame.points[i].visibility})) : [] })
          bitmap.close()
        }
        output[code] = frames
      } finally { detector.close() }
    }
    return output
  })
  const output = new URL('.runtime/video-review/', root)
  await mkdir(output, { recursive: true })
  await writeFile(new URL('reference-observations.json', output), JSON.stringify(observations, null, 2))
  for (const [code, rows] of Object.entries(observations)) {
    console.log(code, 'frames', rows.length, 'right valid', rows.filter(row => row.right !== null).length,
      'left valid', rows.filter(row => row.left !== null).length)
    console.log(rows.filter((_, index) => index % 5 === 0).map(row => [row.time, row.right, row.left]))
  }
  console.log('Saved', fileURLToPath(output))
} finally { await browser.close() }
