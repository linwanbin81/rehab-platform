import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { chromium } from 'playwright'

const base = new URL(process.env.REHAB_E2E_URL ?? 'http://127.0.0.1:8081/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local application URL')

const fixture = fileURLToPath(new URL('./.fixtures/pose.y4m', import.meta.url))
const browserPath = process.env.REHAB_CHROME ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync)
const timeout = 45_000
const visionModule = /\/(?:assets\/vision_bundle-[^/]+\.js|node_modules\/\.vite\/deps\/@mediapipe_tasks-vision\.js)(?:\?.*)?$/

async function openTestCamera(t, bypassPermission = true, cameraFixture = fixture) {
  assert.ok(existsSync(cameraFixture), 'Generate the mock camera video with python e2e/prepare-video.py (use --hand for the hand fixture)')
  const browser = await chromium.launch({
    executablePath: browserPath,
    args: [
      ...(bypassPermission ? ['--use-fake-ui-for-media-stream'] : []),
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${cameraFixture}`,
    ],
  })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(timeout)
  return page
}

async function openPlatform(page) {
  await page.goto(base.href)
  const start = page.getByRole('button', { name: /^Start/ })
  await start.or(page.locator('.rehab-workspace')).waitFor()
  if (await start.isVisible()) await start.click()
}


async function seekLivePreview(page) {
  await page.getByRole('button', { name: '开启摄像头', exact: true }).click()
  const video = page.getByTestId('camera-video')
  await video.waitFor({ state: 'visible' })
  await page.waitForFunction(() => {
    const video = document.querySelector('[data-testid="camera-video"]')
    return video?.videoWidth > 0 && !video.paused && video.currentTime > 0 &&
      video.srcObject?.getVideoTracks().some(track => track.readyState === 'live')
  })
  assert.equal(await page.getByTestId('camera-status').getAttribute('data-state'), 'streaming')
  return video
}

async function waitForPaintedPose(page) {
  await page.waitForFunction(() => {
    const status = document.querySelector('[data-testid="pose-status"]')
    if (status?.getAttribute('data-state') !== 'ready' || status.getAttribute('data-pose-count') !== '1') {
      return false
    }
    const canvas = document.querySelector('[data-testid="pose-overlay"]')
    if (!canvas?.width || !canvas.height) return false
    const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    for (let index = 3; index < rgba.length; index += 4) {
      if (rgba[index] > 0) return true
    }
    return false
  })
}

test('landscape intro opens login with the keyboard and respects narrow screens and reduced motion', { timeout: 30_000 }, async t => {
  const page = await openTestCamera(t)
  await page.goto(base.href)
  const start = page.getByRole('button', { name: /^Start/ })
  await start.waitFor({ timeout: 5000 })
  assert.equal(await page.getByLabel('用户名', { exact: true }).count(), 0)
  await page.waitForFunction(() => document.querySelector('.intro-photo')?.naturalWidth > 1000)
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/ui-landscape-opening-desktop.png', import.meta.url)), animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/ui-landscape-opening-mobile.png', import.meta.url)), animations: 'disabled' })
  await page.keyboard.press('Tab')
  assert.equal(await start.evaluate(button => document.activeElement === button), true)
  await page.keyboard.press('Enter')
  const username = page.getByLabel('用户名', { exact: true })
  await username.waitFor()
  assert.equal(await username.evaluate(input => document.activeElement === input), true)
  await page.reload()
  await username.waitFor()
  assert.equal(await start.count(), 0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: '返回开场', exact: true }).click()
  await start.waitFor()
  assert.equal(await page.locator('.intro-orbit').evaluate(orbit => getComputedStyle(orbit, '::after').animationName), 'none')
})

test('camera displays video, draws real MediaPipe landmarks, and releases the stream on close', { timeout: 70_000 }, async t => {
  const page = await openTestCamera(t)
  const successfulAssets = new Set()
  page.on('response', response => {
    if (response.ok()) successfulAssets.add(new URL(response.url()).pathname)
  })
  await assignedTest(page, t, 'elbow_flexion')
  const video = await seekLivePreview(page)
  await waitForPaintedPose(page)
  assert.ok(successfulAssets.has('/models/pose_landmarker_full.task'), 'The configured real model was fetched')
  assert.ok([...successfulAssets].some(path => /^\/wasm\/.+\.wasm$/.test(path)), 'The MediaPipe WASM was fetched')

  const track = await video.evaluateHandle(element => element.srcObject.getVideoTracks()[0])
  await page.getByRole('button', { name: '关闭摄像头', exact: true }).click()
  await page.waitForFunction(stoppedTrack => stoppedTrack.readyState === 'ended', track)
  await track.dispose()
})

test('camera preview starts while the pose model is pending and stays live after a 404', { timeout: 70_000 }, async t => {
  const page = await openTestCamera(t)
  const modelRequest = Promise.withResolvers()
  await page.route('**/models/pose_landmarker_full.task*', async route => {
    await modelRequest.promise
    await route.fulfill({ status: 404 })
  })
  let video
  try {
    await assignedTest(page, t, 'elbow_flexion')
    video = await seekLivePreview(page)
  } finally {
    modelRequest.resolve()
  }
  await page.locator('[data-testid="pose-status"][data-state="error"]').waitFor({ state: 'visible' })
  assert.equal(await page.getByTestId('camera-status').getAttribute('data-state'), 'streaming')
  assert.equal(await video.evaluate(element => element.srcObject.getVideoTracks()[0].readyState), 'live')
  const time = await video.evaluate(element => element.currentTime)
  await page.waitForFunction(initial => {
    return document.querySelector('[data-testid="camera-video"]').currentTime > initial + 0.1
  }, time)
})

test('browser permission refusal shows a retry path that works after camera permission is granted', { timeout: 70_000 }, async t => {
  const page = await openTestCamera(t, false)
  const session = await page.context().newCDPSession(page)
  const { targetInfo } = await session.send('Target.getTargetInfo')
  const setPermission = setting => session.send('Browser.setPermission', {
    permission: { name: 'camera' },
    setting,
    origin: base.origin,
    browserContextId: targetInfo.browserContextId,
  })

  await setPermission('denied')
  await assignedTest(page, t, 'elbow_flexion')
  await page.getByRole('button', { name: '开启摄像头', exact: true }).click()
  await page.locator('[data-testid="camera-status"][data-state="error"]').waitFor({ state: 'visible' })
  assert.match(await page.getByRole('alert').innerText(), /摄像头权限/)
  assert.equal(await page.getByTestId('camera-video').evaluate(video => video.srcObject), null)
  assert.equal(await page.getByTestId('pose-status').getAttribute('data-state'), 'idle')

  await setPermission('granted')
  await seekLivePreview(page)
})

async function startTestApi(t) {
  const server = new URL('../../server/', import.meta.url)
  const jar = process.env.REHAB_E2E_JAR ?? fileURLToPath(new URL('target/rehab-next-server-0.1.0.jar', server))
  assert.ok(existsSync(jar), 'Build the Java API before running the browser tests')
  const javaName = process.platform === 'win32' ? 'java.exe' : 'java'
  const localJava = fileURLToPath(new URL(`../../../.tools/jdk-17.0.18-lite/bin/${javaName}`, import.meta.url))
  const configuredJdk = process.env.REHAB_JAVA17_HOME ?? process.env.JAVA_HOME
  const java = process.env.REHAB_E2E_JAVA ?? (existsSync(localJava)
    ? localJava
    : configuredJdk ? `${configuredJdk}/bin/${javaName}` : javaName)
  const processHandle = spawn(java, ['-Dfile.encoding=UTF-8', '-jar', jar,
    '--server.address=127.0.0.1', '--server.port=0',
    '--spring.datasource.url=jdbc:h2:mem:browser_camera;DB_CLOSE_DELAY=-1'],
  { cwd: fileURLToPath(server), windowsHide: true })
  t.after(() => {
    if (processHandle.exitCode !== null || processHandle.signalCode !== null || !processHandle.pid) return
    return new Promise(resolve => {
      processHandle.once('exit', resolve)
      processHandle.kill()
    })
  })
  return new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => reject(new Error(`Isolated Java API startup timed out\n${output}`)), 30_000)
    const complete = callback => value => { clearTimeout(timer); callback(value) }
    processHandle.once('error', complete(reject))
    processHandle.once('exit', code => complete(reject)(new Error(`Isolated Java API exited ${code}\n${output}`)))
    const capture = chunk => {
      output += chunk.toString('utf8')
      const port = output.match(/Tomcat started on port (\d+) \(http\)/)?.[1]
      if (port) complete(resolve)(`http://127.0.0.1:${port}`)
    }
    processHandle.stdout.on('data', capture)
    processHandle.stderr.on('data', capture)
  })
}

async function openFlowerPage(page, api) {
  await page.route('**/api/v1/**', async route => {
    const { pathname, search } = new URL(route.request().url())
    await route.fulfill({ response: await route.fetch({ url: `${api}${pathname}${search}` }) })
  })
  await openPlatform(page)
  await page.getByLabel('用户名', { exact: true }).fill('trainee')
  await page.getByLabel('密码', { exact: true }).fill('Demo123!')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByRole('button', { name: '手势花园', exact: true }).click()
}

test('flower camera runs the real hand model, draws landmarks and releases its track when finished', { timeout: 90_000 }, async t => {
  const api = await startTestApi(t)
  const handFixture = fileURLToPath(new URL('./.fixtures/hand.y4m', import.meta.url))
  const page = await openTestCamera(t, true, handFixture)
  await openFlowerPage(page, api)
  const model = page.waitForResponse(r => new URL(r.url()).pathname === '/models/hand_landmarker.task' && r.ok())
  await page.getByRole('button', { name: '开启摄像头', exact: true }).click()
  await model
  const video = page.getByLabel('手势摄像头')
  const overlay = page.locator('.flower-view canvas')
  await overlay.waitFor()
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.flower-view canvas')
    return canvas?.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some(
      (channel, index) => index % 4 === 3 && channel > 0,
    )
  })
  assert.equal(await page.getByTestId('flower-cycles').textContent(), '0 次')
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/flower-desktop.png', import.meta.url)), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/flower-mobile.png', import.meta.url)), fullPage: true })
  const track = await video.evaluateHandle(element => element.srcObject.getVideoTracks()[0])
  await page.getByRole('button', { name: '结束互动', exact: true }).click()
  assert.equal(await track.evaluate(item => item.readyState), 'ended')
  await track.dispose()
})

test('flower controls count a full gesture and preserve it across a failed save and page reload', { timeout: 90_000 }, async t => {
  const api = await startTestApi(t)
  const page = await openTestCamera(t)
  await page.route(visionModule, route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      export const FilesetResolver = { forVisionTasks: async () => ({}) };
      export const HandLandmarker = {
        HAND_CONNECTIONS: [{ start: 5, end: 17 }],
        createFromOptions: async () => ({
        close() {},
        detectForVideo() {
          if (window.flowerGesture === 'missing') return { landmarks: [], handedness: [] };
          const points = Array.from({ length: 21 }, () => ({ x: .4, y: .4 }));
          points[17] = { x: .5, y: .4 };
          points[8] = { x: window.flowerGesture === 'closed' ? .42 : .49, y: .4 };
          return { landmarks: [points], handedness: [[{ categoryName: 'Right' }]] };
        },
        }),
      };`,
  }))
  await openFlowerPage(page, api)
  await page.getByRole('button', { name: '开启摄像头', exact: true }).click()
  await page.getByText('花朵已打开，请捏合拇指和食指', { exact: true }).waitFor()
  await page.evaluate(() => { window.flowerGesture = 'closed' })
  await page.getByText('已捏合，松开手指让花朵打开', { exact: true }).waitFor()
  await page.evaluate(() => { window.flowerGesture = 'missing' })
  await page.getByText('请将一只手的手掌和指尖完整放在画面中', { exact: true }).waitFor()
  await page.evaluate(() => { window.flowerGesture = 'open' })
  await page.getByText('花朵已打开，请捏合拇指和食指', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('flower-cycles').textContent(), '0 次')

  await page.evaluate(() => { window.flowerGesture = 'closed' })
  await page.getByText('已捏合，松开手指让花朵打开', { exact: true }).waitFor()
  await page.evaluate(() => { window.flowerGesture = 'open' })
  await page.waitForFunction(() => document.querySelector('[data-testid="flower-cycles"]')?.textContent === '1 次')
  await page.getByRole('button', { name: '训练计划', exact: true }).click()
  await page.getByText('请先结束并保存本次互动，或放弃记录后再切换。', { exact: true }).waitFor()
  await page.getByRole('button', { name: '结束互动', exact: true }).click()

  const write = '**/api/v1/flower-sessions/*'
  await page.route(write, route => route.fulfill({ status: 503, json: { message: '临时保存失败' } }))
  const save = page.getByRole('button', { name: '保存本次互动', exact: true })
  await save.click()
  await page.getByText('临时保存失败', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('flower-cycles').textContent(), '1 次')
  await page.unroute(write)
  await save.click()
  await page.getByText('本次互动已保存', { exact: true }).waitFor()
  await page.reload()
  await page.getByRole('button', { name: '手势花园', exact: true }).click()
  await page.locator('.flower-history').getByText('1 次', { exact: true }).waitFor()
  assert.equal(await page.locator('.flower-history li').count(), 1)
  await page.getByRole('button', { name: '开启摄像头', exact: true }).click()
  await page.getByRole('button', { name: '结束互动', exact: true }).waitFor()
  const track = await page.getByLabel('手势摄像头').evaluateHandle(element => element.srcObject.getVideoTracks()[0])
  await page.getByRole('button', { name: '训练计划', exact: true }).click()
  assert.equal(await track.evaluate(item => item.readyState), 'ended')
  await track.dispose()
})

test('browser capture saves a server-recomputed observation in an isolated database', { timeout: 90_000 }, async t => {
  const api = await startTestApi(t)
  const page = await openTestCamera(t)
  await assignedTest(page, t, 'elbow_flexion', api)
  const video = await seekLivePreview(page)
  await waitForPaintedPose(page)
  await page.getByRole('button', { name: '开始跟练', exact: true }).click()
  const start = await video.evaluate(element => element.currentTime)
  await page.waitForFunction(initial => {
    return document.querySelector('[data-testid="camera-video"]').currentTime > initial + 1.0
  }, start)

  const create = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/v1/observations' && response.request().method() === 'POST')
  await page.getByRole('button', { name: '结束本组', exact: true }).click()
  const saved = await create
  assertCaptureTimeline(saved.request().postDataJSON().frames)
  assert.equal(saved.status(), 201, await saved.text())
  const report = await saved.json()
  assert.ok(Number.isInteger(report.id) && report.id > 0)
  assert.ok(report.totalFrames >= 2, 'Several runtime model frames were saved')
  assert.ok(report.validFrames > 0, 'The Java analyzer accepted observable pose frames')
  assert.equal(report.repetitions.length, 0, 'A static camera subject did not count as movement')
  await page.getByText(`已保存到数据库 · 记录 #${report.id}`, { exact: true }).waitFor({ state: 'visible' })

  const token = await page.evaluate(() => sessionStorage.getItem('rehab.workspace.token'))
  const restored = await fetch(`${api}/api/v1/observations/${report.id}`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(restored.status, 200)
  assert.deepEqual(await restored.json(), report)
})

test('guided video failure pauses capture and retry preserves the assigned report', { timeout: 100_000 }, async t => {
  const page = await openTestCamera(t)
  await page.route('**/training-videos/assisted-abduction.mp4', route => route.fulfill({ status: 404 }))
  await assignedTest(page, t)
  await page.getByText(/示范视频暂时无法播放/).waitFor()
  await seekLivePreview(page)
  await waitForPaintedPose(page)
  await page.getByRole('checkbox', { name: '我已按要求摆放摄像头，并确认训练侧' }).check()
  const start = page.getByRole('button', { name: '开始跟练', exact: true })
  assert.equal(await start.isDisabled(), true)
  await page.unroute('**/training-videos/assisted-abduction.mp4')
  await page.getByRole('button', { name: '重试示范视频', exact: true }).click()
  await start.click()
  await page.waitForFunction(() => document.querySelector('main[data-stage]')?.dataset.stage === 'recording')
  const demo = page.getByTestId('demonstration-video')
  await demo.evaluate(video => video.dispatchEvent(new Event('waiting')))
  await page.getByRole('button', { name: '继续跟练', exact: true }).waitFor()
  assert.equal(await demo.evaluate(v => v.paused), true)
  await page.getByRole('button', { name: '继续跟练', exact: true }).click()
  await page.getByRole('button', { name: '暂停跟练', exact: true }).waitFor()
  await page.route('**/training-videos/**', route => route.fulfill({ status: 404 }))
  await demo.evaluate(video => { video.src += '?offline-during-training=1' })
  await page.getByText(/示范视频暂时无法播放/).waitFor()
  assert.equal(await page.locator('main[data-stage]').getAttribute('data-stage'), 'paused')
  assert.equal(await page.getByRole('button', { name: '继续跟练', exact: true }).isDisabled(), true)
  const frames = await page.locator('main[data-captured-frames]').getAttribute('data-captured-frames')
  await page.unroute('**/training-videos/**')
  await page.getByRole('button', { name: '重试示范视频', exact: true }).click()
  await page.getByRole('button', { name: '继续跟练', exact: true }).click()
  await page.waitForFunction(before => Number(document.querySelector('main[data-captured-frames]').dataset.capturedFrames) > Number(before), frames)
  // A failed save must not expose the next-set action or lose the captured frames.
  await page.route('**/api/v1/observations', route => route.fulfill({ status: 503, json: { message: '验收模拟保存失败' } }))
  await page.getByRole('button', { name: '结束本组', exact: true }).click()
  await page.getByText(/保存失败，采集数据仍保留/).waitFor()
  assert.equal(await page.getByRole('button', { name: '进入下一组', exact: true }).count(), 0)
  await page.unroute('**/api/v1/observations')
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/observations' && r.request().method() === 'POST')
  await page.getByRole('button', { name: '重试保存', exact: true }).click()
  const saved = await response
  assert.equal(saved.status(), 201, await saved.text())
  assert.equal((await saved.json()).exercise, 'assisted_abduction')
  await page.getByRole('button', { name: '进入下一组', exact: true }).waitFor()
})

test('trainee opens an assigned set in the camera and the assigned guide can finalize its saved report', { timeout: 90_000 }, async t => {
  const api = await startTestApi(t)
  const page = await openTestCamera(t)
  await page.route('**/api/v1/**', async route => {
    const requestUrl = new URL(route.request().url())
    const response = await route.fetch({ url: `${api}${requestUrl.pathname}${requestUrl.search}` })
    await route.fulfill({ response })
  })
  await openPlatform(page)

  async function apiRequest(path, token, settings = {}) {
    return fetch(`${api}/api/v1${path}`, {
      ...settings,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(settings.body ? { 'Content-Type': 'application/json' } : {}) },
    })
  }
  async function login(username) {
    const response = await apiRequest('/workspace/login', null, { method: 'POST', body: JSON.stringify({ username, password: 'Demo123!' }) })
    assert.equal(response.status, 200, await response.clone().text())
    return response.json()
  }
  const guide = await login('teacher')
  const outsider = await login('teacher2')
  const trainee = await login('trainee')
  const plan = {
    title: '联调计划 · 肘屈伸', traineeId: trainee.actor.id, scheduledDate: '2026-11-20',
    items: [{ exercise: 'elbow_flexion', side: 'RIGHT', mode: 'observe', sets: 2, reps: 3, target: null }],
  }
  const published = await apiRequest('/plans', guide.token, { method: 'POST', body: JSON.stringify(plan) })
  assert.equal(published.status, 201, await published.clone().text())
  const createdPlan = await published.json()
  assert.ok(createdPlan.items[0].id)

  await page.getByLabel('用户名', { exact: true }).fill('trainee')
  await page.getByLabel('密码', { exact: true }).fill('Demo123!')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByRole('button', { name: '训练计划', exact: true }).click()
  await page.getByRole('button', { name: '全部计划', exact: true }).click()
  const item = page.locator(`[data-plan-id="${createdPlan.id}"] [data-plan-item-id="${createdPlan.items[0].id}"]`)
  await item.getByLabel('选择训练组').selectOption('1')
  await item.getByRole('button', { name: '开始跟练', exact: true }).click()
  await page.getByText(/第 1 \/ 2 组/).waitFor()
  await page.getByRole('heading', { name: '肘屈伸', exact: true }).waitFor()

  const video = await seekLivePreview(page)
  await waitForPaintedPose(page)
  await page.getByRole('button', { name: '开始跟练', exact: true }).click()
  const start = await video.evaluate(element => element.currentTime)
  await page.waitForFunction(initial => document.querySelector('video').currentTime > initial + 1, start)

  const browserToken = await page.evaluate(() => sessionStorage.getItem('rehab.workspace.token'))
  const revoked = await apiRequest('/workspace/logout', browserToken, { method: 'POST' })
  assert.equal(revoked.status, 204)
  const create = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/observations' && response.request().method() === 'POST')
  await page.getByRole('button', { name: '结束本组', exact: true }).click()
  const expired = await create
  assert.equal(expired.status(), 401)
  const reauthenticate = page.getByRole('form', { name: '恢复训练登录' })
  await reauthenticate.getByLabel('用户名', { exact: true }).fill('trainee')
  await reauthenticate.getByLabel('密码', { exact: true }).fill('Demo123!')
  const retry = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/observations' && response.request().method() === 'POST')
  await reauthenticate.getByRole('button', { name: '登录并重试保存', exact: true }).click()
  const saved = await retry
  assert.equal(saved.status(), 201, await saved.text())
  const report = await saved.json()
  assert.equal(report.planItemId, createdPlan.items[0].id)
  assert.equal(report.setNumber, 1)
  assert.ok(report.totalFrames > 0)

  await page.getByRole('button', { name: '进入下一组', exact: true }).click()
  await page.getByText(/第 2 \/ 2 组/).waitFor()
  await seekLivePreview(page)
  await waitForPaintedPose(page)
  await page.getByRole('button', { name: '开始跟练', exact: true }).click()
  const secondStart = await page.getByTestId('camera-video').evaluate(element => element.currentTime)
  await page.waitForFunction(initial => document.querySelector('[data-testid="camera-video"]').currentTime > initial + 1, secondStart)
  const secondSave = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/observations' && response.request().method() === 'POST')
  await page.getByRole('button', { name: '结束本组', exact: true }).click()
  const secondSaved = await secondSave
  assert.equal(secondSaved.status(), 201, 'The next set must use the renewed session without another login')
  assert.equal((await secondSaved.json()).setNumber, 2)

  await page.getByRole('button', { name: '训练工作台', exact: true }).click()
  await page.getByRole('heading', { name: '训练报告详情', exact: true }).waitFor()
  const reportPath = `/observations/${report.id}`
  const guideReport = await apiRequest(reportPath, guide.token)
  assert.equal(guideReport.status, 200)
  assert.equal((await guideReport.json()).planItemId, createdPlan.items[0].id)
  assert.ok([403, 404].includes((await apiRequest(reportPath, outsider.token)).status))
  assert.ok([401, 404].includes((await apiRequest(reportPath)).status))

  const reviewed = await apiRequest(`${reportPath}/review`, guide.token, {
    method: 'POST', body: JSON.stringify({ note: '已核对本组画面与采集信息。', finalize: true }),
  })
  assert.equal(reviewed.status, 200, await reviewed.clone().text())
  assert.equal((await reviewed.json()).status, 'FINALIZED')
  const refreshedTrainee = await login('trainee')
  const seenByTrainee = await apiRequest(`${reportPath}/review`, refreshedTrainee.token)
  assert.equal(seenByTrainee.status, 200)
  assert.equal((await seenByTrainee.json()).status, 'FINALIZED')
})

test('guide publishes a personal plan and reviews target deviations through the workspace UI', { timeout: 90_000 }, async t => {
  const api = await startTestApi(t)
  const page = await openTestCamera(t)
  await page.route('**/api/v1/**', async route => {
    const requestUrl = new URL(route.request().url())
    const response = await route.fetch({ url: `${api}${requestUrl.pathname}${requestUrl.search}` })
    await route.fulfill({ response })
  })
  await openPlatform(page)
  await page.getByLabel('用户名', { exact: true }).fill('teacher')
  await page.getByLabel('密码', { exact: true }).fill('Demo123!')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByRole('heading', { name: '指导者工作台', exact: true }).waitFor()
  await page.getByRole('button', { name: '训练者', exact: true }).click()
  await page.getByLabel('训练侧').selectOption('RIGHT')
  await page.getByLabel('基线备注', { exact: true }).fill('浏览器流程验证：右侧，侧面机位。')
  const baselineSaved = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/baseline') && response.request().method() === 'PUT')
  await page.getByRole('button', { name: '保存基线', exact: true }).click()
  assert.equal((await baselineSaved).status(), 204)

  await page.getByRole('button', { name: '训练计划', exact: true }).click()
  await page.getByLabel('计划名称', { exact: true }).fill('浏览器流程验证计划')
  await page.getByLabel('训练者').selectOption({ index: 1 })
  await page.getByLabel('计划日期', { exact: true }).fill('2026-11-20')
  await page.locator('.ws-plan-editor').getByLabel('动作', { exact: false }).selectOption('assisted_abduction')
  await page.getByLabel('训练侧').selectOption('RIGHT')
  await page.getByLabel('组数', { exact: true }).fill('1')
  await page.getByLabel('每组次数', { exact: true }).fill('1')
  await page.getByLabel('记录方式').selectOption('target')
  for (const [label, value] of [['最小幅度（°）', '130'], ['最大幅度（°）', '150'],
    ['最短循环（秒）', '1'], ['最长循环（秒）', '12'], ['最低连续保持（秒）', '0.1']]) {
    await page.getByLabel(label, { exact: true }).fill(value)
  }
  await page.getByRole('checkbox', { name: '配置肩部姿态容差（由指导者填写）' }).check()
  for (const [label,value] of [['最小肘屈曲（°）','20'],['最大肘屈曲（°）','45'],['最大躯干偏移（°）','8'],['最大髋位移／躯干长度','.1']]) {
    await page.getByLabel(label,{exact:true}).fill(value)
  }
  const published = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/plans' && response.request().method() === 'POST')
  await page.getByRole('button', { name: '发布计划', exact: true }).click()
  const publishedResponse = await published
  assert.equal(publishedResponse.status(), 201, await publishedResponse.text())
  const plan = await publishedResponse.json()
  await page.locator(`[data-plan-id="${plan.id}"]`).waitFor()

  // Synthetic geometry isolates the review workflow from recognition accuracy.
  const login = await fetch(`${api}/api/v1/workspace/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'trainee', password: 'Demo123!' }) })
  const trainee = await login.json()
  const frames = Array.from({ length: 51 }, (_, index) => {
    const angle = index < 12 ? 0 : index < 21 ? (index - 12) * 10 : index < 30 ? 90 : index < 39 ? (39 - index) * 10 : 0
    const rotation = angle * Math.PI / 180
    const point = (x, y) => ({ x: x / 640, y: y / 480, visibility: 1 })
    const points = Array.from({ length: 33 }, () => point(320, 240))
    points[12] = point(320, 150)
    points[11] = point(180, 150)
    points[24] = point(320, 330)
    points[14] = point(320 + 70 * Math.sin(rotation), 150 + 70 * Math.cos(rotation))
    points[16] = point(320 + 140 * Math.sin(rotation), 150 + 140 * Math.cos(rotation))
    return { time: index / 10, width: 640, height: 480, poses: 1, points }
  })
  const saved = await fetch(`${api}/api/v1/observations`, { method: 'POST',
    headers: { Authorization: `Bearer ${trainee.token}`, 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({ planItemId: plan.items[0].id, setNumber: 1, frames, setup: {view:'front',confirmed:true} }) })
  assert.equal(saved.status, 201, await saved.clone().text())
  const report = await saved.json()
  assert.equal(report.repetitions.length, 1)
  assert.equal(report.repetitions[0].checks.amplitude, false)
  assert.equal(report.shoulder.repetitions[0].checks.elbow, false)
  const { createObserver } = await import('../src/motion.ts')
  const replay = createObserver('assisted_abduction','RIGHT',plan.items[0].target,{view:'front',confirmed:true})
  for(const frame of frames)replay.push(frame)
  assert.equal(replay.repetitions.length,report.repetitions.length)
  assert.deepEqual(replay.shoulderEvidence.repetitions[0].checks,report.shoulder.repetitions[0].checks)
  for(const metric of ['elbowMin','elbowMax','trunkMax','shiftMax']) {
    assert.ok(Math.abs(replay.shoulderEvidence.repetitions[0][metric]-report.shoulder.repetitions[0][metric])<.0001)
  }

  await page.getByRole('button', { name: '训练报告', exact: true }).click()
  await page.getByRole('button', { name: '刷新报告', exact: true }).click()
  await page.locator(`tr[data-report-id="${report.id}"]`).getByRole('button', { name: '查看报告', exact: true }).click()
  await page.getByRole('heading', { name: '训练报告详情', exact: true }).waitFor()
  await page.getByText('本次存在目标偏差', { exact: true }).waitFor()
  await page.locator('.report-metric-list [data-tone="caution"]').first().waitFor()
  const repetition = page.locator('.repetition-list').getByRole('button', { name: /第 1 次/ })
  await repetition.click()
  assert.equal(await repetition.getAttribute('aria-pressed'), 'true')
  await page.waitForFunction(() => {
    const canvas = document.querySelector('#repetition-evidence canvas')
    return canvas && canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0)
  })
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/ui-review-desktop.png', import.meta.url)), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false)
  assert.equal(await page.locator('.posture-table tbody tr').first().evaluate(row => getComputedStyle(row).display), 'grid')
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/ui-review-mobile.png', import.meta.url)), fullPage: true })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.getByLabel('总体意见', { exact: true }).fill('流程测试，参数仅用于验证分项复核。')
  const finalize = page.getByRole('button', { name: '完成复核', exact: true })
  assert.equal(await finalize.isDisabled(), true, 'Unreviewed events prevent finalization')
  const events = page.locator('.ws-review-item')
  assert.ok(await events.count() > 0)
  for (const event of await events.all()) {
    await event.getByLabel('复核结论').selectOption('CONFIRMED')
    await event.getByLabel('分项备注', { exact: true }).fill('已核对分项数值。')
    const reviewSaved = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/event-reviews') && response.request().method() === 'POST')
    await event.getByRole('button', { name: '保存分项复核', exact: true }).click()
    assert.equal((await reviewSaved).status(), 200)
  }
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(button => button.textContent === '完成复核')?.disabled)
  const first = events.first()
  await first.getByLabel('分项备注', { exact: true }).fill('修改后尚未保存的备注。')
  assert.equal(await finalize.isDisabled(), true, 'Unsaved draft edits prevent finalization')
  const resaved = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/event-reviews') && response.request().method() === 'POST')
  await first.getByRole('button', { name: '保存分项复核', exact: true }).click()
  assert.equal((await resaved).status(), 200)
  const finalized = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/review') && response.request().method() === 'POST')
  await finalize.click()
  const result = await finalized
  assert.equal(result.status(), 200, await result.text())
  assert.equal((await result.json()).status, 'FINALIZED')
  await page.getByText('已完成复核。', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('总体意见', { exact: true }).count(), 0)
})

test('logged-in trainee sees three video tasks and saves a simultaneous assigned camera set with an explicit evaluation mode', { timeout: 100_000 }, async t => {
  const api = await startTestApi(t)
  const page = await openTestCamera(t)
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    await route.fulfill({ response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }) })
  })
  await openPlatform(page)
  await page.getByLabel('用户名', { exact: true }).fill('trainee')
  await page.getByLabel('密码', { exact: true }).fill('Demo123!')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByRole('button', { name: '全部计划', exact: true }).click()
  const plan = page.locator('.ws-plan-card').filter({ has: page.getByRole('heading', { name: '视频引导练习（演示·仅观察）', exact: true }) })
  await plan.waitFor()
  assert.equal(await plan.locator('.ws-plan-item').count(), 3)
  assert.equal(await plan.getByText(/有视频示范$/).count(), 3)
  const rows = plan.locator('.ws-plan-item')
  for (const [index, title] of [[2, '肘关节力量训练'], [1, '牵引辅助前屈']]) {
    await rows.nth(index).getByRole('button', { name: '开始跟练', exact: true }).click()
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    await page.waitForFunction(() => document.querySelector('[data-testid="demonstration-video"]')?.readyState >= 2)
    await page.getByRole('button', { name: '训练工作台', exact: true }).click()
    await page.getByRole('button', { name: '全部计划', exact: true }).click()
    await plan.waitFor()
  }
  await rows.first().getByRole('button', { name: '开始跟练', exact: true }).click()
  await page.getByRole('heading', { name: '立位辅助外展', exact: true }).waitFor()
  assert.equal(await page.getByLabel('本次评价依据').getAttribute('data-assessment'), 'observation')
  await seekLivePreview(page)
  await waitForPaintedPose(page)
  assert.equal(await page.getByRole('button', { name: '开始跟练', exact: true }).isDisabled(), true)
  await page.getByRole('checkbox', { name: '我已按要求摆放摄像头，并确认训练侧' }).check()
  await page.getByRole('button', { name: '开始跟练', exact: true }).click()
  const at = await page.getByTestId('camera-video').evaluate(video => video.currentTime)
  await page.waitForFunction(time => document.querySelector('[data-testid="camera-video"]').currentTime > time + 1, at)
  const create = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/observations' && response.request().method() === 'POST')
  await page.getByRole('button', { name: '结束本组', exact: true }).click()
  const saved = await create
  assertCaptureTimeline(saved.request().postDataJSON().frames)
  assert.equal(saved.status(), 201, await saved.text())
  const report = await saved.json()
  assert.ok(report.planItemId > 0)
  assert.equal(report.exercise, 'assisted_abduction')
  assert.equal(report.mode, 'observe')
  assert.equal(report.demonstration.id, 'assisted_abduction-demo-1')
  assert.equal(report.shoulder.expectedView, 'front')
  assert.equal(report.shoulder.setup.confirmed, true)
  const exported = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出本组验收数据', exact: true }).click()
  const capture = JSON.parse(await readFile(await (await exported).path(), 'utf8'))
  assert.ok(capture.frames.length > 0)
  assert.equal(capture.setup.view, 'front')
  assert.equal(capture.source, 'camera')
  await page.getByRole('button', { name: '训练工作台', exact: true }).click()
  await page.getByRole('heading', { name: '训练报告详情', exact: true }).waitFor()
  await page.getByText('本组是仅观察记录，没有个人达标目标；不能据此宣称动作达标。', { exact: true }).waitFor()
})

test('a delayed logout from a closed workspace cannot erase a newer login', { timeout: 90_000 }, async t => {
  const api = await startTestApi(t)
  const page = await openTestCamera(t)
  const logoutReceived = Promise.withResolvers()
  const releaseLogout = Promise.withResolvers()
  await page.route('**/api/v1/**', async route => {
    const requestUrl = new URL(route.request().url())
    const response = await route.fetch({ url: `${api}${requestUrl.pathname}${requestUrl.search}` })
    if (requestUrl.pathname === '/api/v1/workspace/logout') {
      logoutReceived.resolve()
      await releaseLogout.promise
    }
    await route.fulfill({ response })
  })
  async function login(username) {
    await page.getByLabel('用户名', { exact: true }).fill(username)
    await page.getByLabel('密码', { exact: true }).fill('Demo123!')
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.getByRole('heading', { name: '指导者工作台', exact: true }).waitFor()
  }
  try {
    await openPlatform(page)
    await login('teacher')
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await logoutReceived.promise
    await page.reload()
    await login('teacher2')
    const token = await page.evaluate(() => sessionStorage.getItem('rehab.workspace.token'))
    releaseLogout.resolve()
    await page.reload()
    await page.getByRole('heading', { name: '指导者工作台', exact: true }).waitFor()
    assert.equal(await page.evaluate(() => sessionStorage.getItem('rehab.workspace.token')), token)
    await page.locator('.ws-identity').getByText('teacher2', { exact: true }).waitFor()
  } finally {
    releaseLogout.resolve()
  }
})


async function assignedTest(page, t, exercise = 'assisted_abduction', existingApi, settings = {}) {
  const api = existingApi ?? await startTestApi(t)
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    await route.fulfill({ response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }) })
  })
  const login = async username => (await fetch(`${api}/api/v1/workspace/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'Demo123!' }),
  })).json()
  const guide = await login('teacher'), trainee = await login('trainee')
  const now = new Date(), two = n => String(n).padStart(2, '0')
  const scheduledDate = `${now.getFullYear()}-${two(now.getMonth()+1)}-${two(now.getDate())}`
  const response = await fetch(`${api}/api/v1/plans`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guide.token}` },
    body: JSON.stringify({ title: '同屏跟练验收', traineeId: trainee.actor.id, scheduledDate,
      items: [{ exercise, side: 'RIGHT', mode: settings.target ? 'target' : 'observe', sets: 2, reps: 3, target: settings.target ?? null }] }) })
  assert.equal(response.status, 201, await response.clone().text())
  const plan = await response.json()
  await openPlatform(page)
  await page.getByLabel('用户名', { exact: true }).fill('trainee')
  await page.getByLabel('密码', { exact: true }).fill('Demo123!')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  if (settings.startFromFocus) {
    const focus = page.getByRole('region', { name: '今日训练进度' })
    await focus.getByText(plan.title, { exact: true }).waitFor()
    await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/ui-workspace-desktop.png', import.meta.url)), fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false)
    await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/ui-workspace-mobile.png', import.meta.url)), fullPage: true })
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.getByRole('link', { name: '查看训练计划', exact: true }).click()
    assert.equal(new URL(page.url()).hash, '#published-plans')
    await page.getByRole('button', { name: '开始今日训练', exact: true }).click()
  } else {
    await page.locator(`[data-plan-id="${plan.id}"]`).getByRole('button', { name: '开始跟练', exact: true }).click()
  }
  return { api, plan }
}

test('login-first follow-along synchronizes video pause, preview, capture and saved next set', { timeout: 100_000 }, async t => {
  const page = await openTestCamera(t)
  await openPlatform(page)
  assert.equal(await page.getByRole('button', { name: '摄像头试练', exact: true }).count(), 0)
  await page.getByRole('button', { name: '登录', exact: true }).waitFor()
  assert.equal(await page.getByTestId('camera-video').count(), 0)
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/ui-login-desktop.png', import.meta.url)), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false)
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/ui-login-mobile.png', import.meta.url)), fullPage: true })
  await page.setViewportSize({ width: 1280, height: 720 })
  const { plan } = await assignedTest(page, t, 'assisted_abduction', undefined, { startFromFocus: true })
  await page.getByRole('heading', { name: '立位辅助外展', exact: true }).waitFor()
  assert.equal(await page.getByRole('checkbox', { name: '我已了解动作、机位与本次训练要求' }).count(), 0)
  const start = page.getByRole('button', { name: '开始跟练', exact: true })
  assert.equal(await start.isDisabled(), true)
  await seekLivePreview(page)
  await waitForPaintedPose(page)
  await page.getByRole('checkbox', { name: '我已按要求摆放摄像头，并确认训练侧' }).check()
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(b => b.textContent === '开始跟练')?.disabled)
  const demo = page.getByTestId('demonstration-video')
  assert.equal(await demo.evaluate(v => v.paused), true, 'No mandatory watching before the first start')
  const a = await demo.boundingBox(), b = await page.getByTestId('camera-video').boundingBox()
  assert.ok(Math.abs(a.y-b.y) < 80 && a.x < b.x && b.width > a.width, 'Camera is the larger view in the shared desktop row')
  await start.click()
  await page.waitForFunction(() => document.querySelector('main[data-stage]')?.dataset.stage === 'recording')
  assert.equal(await demo.evaluate(v => v.paused), false)
  assert.equal(await demo.evaluate(v => v.loop), true)
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/follow-along-training.png', import.meta.url)), fullPage: true })
  await demo.evaluate(v => v.pause())
  await page.getByRole('button', { name: '继续跟练', exact: true }).waitFor()
  const count = await page.locator('main[data-captured-frames]').getAttribute('data-captured-frames')
  const clock = await page.getByTestId('camera-video').evaluate(v => v.currentTime)
  await page.waitForFunction(time => document.querySelector('[data-testid="camera-video"]').currentTime > time + .6, clock)
  assert.equal(await page.locator('main[data-captured-frames]').getAttribute('data-captured-frames'), count)
  await page.getByRole('button', { name: '继续跟练', exact: true }).click()
  await page.getByRole('button', { name: '暂停跟练', exact: true }).waitFor()
  await page.getByRole('button', { name: '暂停跟练', exact: true }).click()
  assert.equal(await demo.evaluate(v => v.paused), true)
  await page.getByRole('button', { name: '继续跟练', exact: true }).click()
  await page.getByRole('button', { name: '暂停跟练', exact: true }).waitFor()
  const create = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/observations' && r.request().method() === 'POST')
  await page.getByRole('button', { name: '结束本组', exact: true }).click()
  const saved = await create
  assertCaptureTimeline(saved.request().postDataJSON().frames)
  assert.equal(saved.status(), 201, await saved.text())
  const report = await saved.json()
  assert.equal(report.planItemId, plan.items[0].id)
  assert.ok(report.validFrames > 0)
  assert.equal(report.repetitions.length, 0)
  assert.equal(await demo.evaluate(v => v.paused), true)
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/follow-along-desktop.png', import.meta.url)), fullPage: true })
  await page.getByRole('button', { name: '进入下一组', exact: true }).click()
  await page.getByText(/第 2 \/ 2 组/).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(() => document.querySelector('[data-testid="demonstration-video"]')?.readyState >= 2)
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/follow-along-mobile.png', import.meta.url)), fullPage: true })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false)
  const smallDemo = await page.getByTestId('demonstration-video').boundingBox()
  const smallCamera = await page.getByTestId('camera-video').boundingBox()
  assert.ok(smallCamera.y < smallDemo.y, 'Camera comes before the reference video on a narrow screen')
  await seekLivePreview(page)
  await waitForPaintedPose(page)
  await page.getByRole('checkbox', { name: '我已按要求摆放摄像头，并确认训练侧' }).check()
  await page.getByRole('button', { name: '开始跟练', exact: true }).click()
  await page.getByRole('button', { name: '暂停跟练', exact: true }).waitFor()
  await page.waitForFunction(() => {
    const video = document.querySelector('[data-testid="camera-video"]').getBoundingClientRect()
    const controls = document.querySelector('.follow-controls').getBoundingClientRect()
    const coach = document.querySelector('.live-coach').getBoundingClientRect()
    return video.top >= coach.bottom && video.bottom <= controls.top
  })
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/ui-training-mobile-live.png', import.meta.url)) })
  await page.getByRole('button', { name: '暂停跟练', exact: true }).click()
  await page.getByRole('button', { name: '取消本组', exact: true }).click()
  await page.getByRole('button', { name: '训练工作台', exact: true }).click()
  await page.getByRole('heading', { name: '训练报告详情', exact: true }).waitFor()
  await page.getByRole('heading', { name: '指导意见', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false)
  await page.screenshot({ path: fileURLToPath(new URL('../../.runtime/ui-report-mobile.png', import.meta.url)), fullPage: true })
  await page.getByRole('button', { name: '训练计划', exact: true }).click()
  const progress = page.getByLabel('今日已保存的训练组数', { exact: true })
  assert.equal(await progress.getAttribute('value'), '1')
})

function assertCaptureTimeline(frames) {
  for (let i = 0; i < frames.length; i++) assert.ok(frames[i].time >= 0 && (i === 0 || frames[i].time > frames[i-1].time),
    `Frame ${i}: ${frames[i-1]?.time} -> ${frames[i].time}; times=${frames.map(f=>f.time).join(',')}`)
}


test('background preparation and delayed media playback cannot start stale capture', { timeout: 100_000 }, async t => {
  const page = await openTestCamera(t)
  const { plan } = await assignedTest(page, t)
  await seekLivePreview(page)
  await waitForPaintedPose(page)
  await page.getByRole('checkbox', { name: '我已按要求摆放摄像头，并确认训练侧' }).check()
  const ready = () => page.waitForFunction(() => ![...document.querySelectorAll('button')].find(b => b.textContent === '开始跟练')?.disabled)
  await ready()
  const disabledAfterBackground = await page.evaluate(async () => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
    const disabled = [...document.querySelectorAll('button')].find(b => b.textContent === '开始跟练')?.disabled
    delete document.hidden
    return disabled
  })
  assert.equal(disabledAfterBackground, true, 'Leaving a prepared page must invalidate the old calibration')
  await ready()
  const demo = page.getByTestId('demonstration-video')
  await demo.evaluate(video => {
    video.play = () => new Promise(resolve => { window.resolveDelayedPlay = resolve })
  })
  await page.getByRole('button', { name: '开始跟练', exact: true }).click()
  await page.getByRole('button', { name: '暂停跟练', exact: true }).click()
  await page.evaluate(() => window.resolveDelayedPlay())
  assert.equal(await page.locator('main[data-stage]').getAttribute('data-stage'), 'idle')
  assert.equal(await page.locator('main[data-captured-frames]').getAttribute('data-captured-frames'), '0')
  await ready()
  await page.getByRole('button', { name: '开始跟练', exact: true }).click()
  await page.getByRole('button', { name: '训练工作台', exact: true }).click()
  await page.locator('#training-home-heading').waitFor()
  await page.evaluate(() => window.resolveDelayedPlay())
  assert.equal(await page.getByTestId('camera-video').count(), 0)
  await page.locator(`[data-plan-id="${plan.id}"]`).getByRole('button', { name: '开始跟练', exact: true }).click()
  await seekLivePreview(page)
  await waitForPaintedPose(page)
  await page.getByRole('checkbox', { name: '我已按要求摆放摄像头，并确认训练侧' }).check()
  await ready()
  await page.getByTestId('demonstration-video').evaluate(video => { video.play = () => Promise.reject(new Error('验收模拟播放被拒绝')) })
  await page.getByRole('button', { name: '开始跟练', exact: true }).click()
  await page.getByText('验收模拟播放被拒绝', { exact: true }).waitFor()
  assert.equal(await page.locator('main[data-captured-frames]').getAttribute('data-captured-frames'), '0')
  await page.getByTestId('demonstration-video').evaluate(video => { delete video.play })
  await ready()
  await page.getByRole('button', { name: '开始跟练', exact: true }).click()
  await page.getByRole('button', { name: '暂停跟练', exact: true }).waitFor()
  await page.getByRole('button', { name: '关闭摄像头', exact: true }).click()
  assert.equal(await page.locator('main[data-stage]').getAttribute('data-stage'), 'paused')
  assert.equal(await page.getByTestId('demonstration-video').evaluate(v => v.paused), true)
})


test('historical plans and recorded sets require an explicit choice, including during report loading', { timeout: 90_000 }, async t => {
  const api = await startTestApi(t), page = await openTestCamera(t)
  const reportsRequested = Promise.withResolvers(), releaseReports = Promise.withResolvers()
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/training-progress' && route.request().method() === 'GET') {
      reportsRequested.resolve(); await releaseReports.promise
    }
    await route.fulfill({ response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }) })
  })
  const request = (path, token, body) => fetch(`${api}/api/v1${path}`, { method: body ? 'POST' : 'GET',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) })
  const login = async username => (await request('/workspace/login', null, { username, password: 'Demo123!' })).json()
  const guide = await login('teacher2'), trainee = await login('trainee2')
  const created = await request('/plans', guide.token, { title: '历史训练计划', traineeId: trainee.actor.id, scheduledDate: '2000-01-01',
    items: [{ exercise: 'elbow_flexion', side: 'RIGHT', mode: 'observe', sets: 2, reps: 3, target: null }] })
  assert.equal(created.status, 201)
  const plan = await created.json()
  const mark = async number => {
    const saved = await request('/observations', trainee.token, { planItemId: plan.items[0].id, setNumber: number,
      frames: [{ time: 0, width: 640, height: 480, poses: 0, points: [] }] })
    assert.equal(saved.status, 201, await saved.clone().text())
  }
  await mark(1); await mark(2)
  try {
    await openPlatform(page)
    await page.getByLabel('用户名', { exact: true }).fill('trainee2')
    await page.getByLabel('密码', { exact: true }).fill('Demo123!')
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await reportsRequested.promise
    await page.getByRole('heading', { name: '今天暂无训练安排', exact: true }).waitFor()
    assert.equal(await page.locator(`[data-plan-id="${plan.id}"]`).count(), 0)
    await page.getByRole('button', { name: '全部计划', exact: true }).click()
    const row = page.locator(`[data-plan-id="${plan.id}"]`)
    assert.equal(await row.getByRole('button', { name: '开始跟练', exact: true }).isDisabled(), true)
    releaseReports.resolve()
    await row.getByText('已保存 2 / 2 组', { exact: true }).waitFor()
    assert.equal(await row.getByLabel('选择训练组').inputValue(), '0')
    assert.equal(await row.getByRole('button', { name: '开始跟练', exact: true }).isDisabled(), true)
    await row.getByLabel('选择训练组').selectOption('1')
    await row.getByRole('button', { name: '重练本组', exact: true }).click()
    await page.getByRole('heading', { name: '肘屈伸', exact: true }).waitFor()
  } finally { releaseReports.resolve() }
})


// Controlled geometry exercises feedback UI through the actual capture path.
// It is an explicit recognizer replacement, not human-accuracy evidence.
function feedbackPose(angle = 0, elbow = 0, tilt = 0) {
  const point=(x,y)=>({x:x/640,y:y/480,visibility:1,presence:1})
  const a=angle*Math.PI/180,b=(angle+elbow)*Math.PI/180,t=tilt*Math.PI/180
  const sx=320+Math.sin(t)*200,sy=340-Math.cos(t)*200
  const points=Array.from({length:33},()=>point(320,240))
  points[12]=point(sx,sy);points[24]=point(320,340);points[11]=point(sx-140,sy)
  points[14]=point(sx+70*Math.sin(a),sy+70*Math.cos(a))
  points[16]=point(sx+70*Math.sin(a)+70*Math.sin(b),sy+70*Math.cos(a)+70*Math.cos(b))
  return points
}

test('the report workspace pages results, shows SQL totals and loads protected evidence', { timeout: 90_000 }, async t => {
  const api = await startTestApi(t), page = await openTestCamera(t)
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    await route.fulfill({ response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }) })
  })
  const send = (path, token, payload) => fetch(api + '/api/v1' + path, {
    method: payload ? 'POST' : 'GET',
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(payload ? { 'Content-Type': 'application/json' } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
  })
  const trainee = await (await send('/workspace/login', null, { username: 'trainee', password: 'Demo123!' })).json()
  const plans = await (await send('/plans', trainee.token)).json()
  const item = plans.flatMap(plan => plan.items).find(item => item.exercise === 'elbow_flexion')
  const frames = [{ time: 0, width: 640, height: 480, poses: 1, points: feedbackPose() }]
  for (let i = 0; i < 11; i++) {
    const saved = await send('/observations', trainee.token, { planItemId: item.id, setNumber: 1, frames })
    assert.equal(saved.status, 201, await saved.clone().text())
  }
  await openPlatform(page)
  await page.getByLabel('用户名', { exact: true }).fill('teacher')
  await page.getByLabel('密码', { exact: true }).fill('Demo123!')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByRole('button', { name: '训练报告', exact: true }).click()
  await page.getByText('第 1 / 2 页，共 11 份报告', { exact: true }).waitFor()
  assert.equal(await page.locator('tr[data-report-id]').count(), 10)
  await page.getByRole('button', { name: '下一页', exact: true }).click()
  await page.getByText('第 2 / 2 页，共 11 份报告', { exact: true }).waitFor()
  assert.equal(await page.locator('tr[data-report-id]').count(), 1)
  await page.getByText('训练汇总与交叉分析', { exact: true }).click()
  await page.getByText(/报告 11 份 · 完整动作 0 次/).waitFor()
  await page.getByRole('button', { name: '查看报告', exact: true }).click()
  await page.getByText('训练采集证据', { exact: true }).click()
  await page.getByRole('button', { name: '查看骨架缩略图', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('img[alt="由训练关键点绘制的骨架缩略图"]')?.naturalWidth === 480)
  await page.getByRole('button', { name: '查看关键点存档', exact: true }).click()
  await page.getByText(/读取来源 关系数据库 · 全部 1 帧/).waitFor()
})

test('live coach shows localized deviations, speaks once, distinguishes occlusion and summarizes a completed action', { timeout: 100_000 }, async t => {
  const page=await openTestCamera(t)
  await page.addInitScript(points=>{
    window.controlledPose=points;window.coachSpoken=[];window.coachCancelled=0
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
      getVoices:()=>[],speak:utterance=>{window.coachSpoken.push(utterance.text)},cancel:()=>{window.coachCancelled++},
    }})
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class { constructor(text){this.text=text} }})
  },feedbackPose())
  await page.route(visionModule,route=>route.fulfill({contentType:'application/javascript',body:`
    export const FilesetResolver={forVisionTasks:async()=>({})};
    export const PoseLandmarker={createFromOptions:async()=>({close(){},detectForVideo(){return {landmarks:window.controlledPose?[window.controlledPose]:[]}}})};
  `}))
  await assignedTest(page,t,'assisted_abduction',undefined,{target:{angleMin:100,angleMax:140,cycleMin:.6,cycleMax:20,hold:0,
    posture:{elbowMin:0,elbowMax:30,trunkMax:8,shiftMax:.1}}})
  const panel=page.getByLabel('训练即时提示',{exact:true})
  await panel.waitFor({state:'visible',timeout:5000})
  await seekLivePreview(page);await waitForPaintedPose(page)
  await page.getByRole('checkbox',{name:'我已按要求摆放摄像头，并确认训练侧'}).check()
  await page.getByRole('button',{name:'开始跟练',exact:true}).click()
  await page.evaluate(points=>{window.controlledPose=points},feedbackPose(80,65))
  await panel.getByText('肘姿态超出本组设置',{exact:true}).waitFor()
  await page.waitForFunction(()=>window.coachSpoken.some(text=>text.includes('肘姿态')))
  assert.equal(await panel.getAttribute('data-feedback-kind'),'deviation')
  const orange=()=>page.getByTestId('pose-overlay').evaluate(canvas=>{
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
    let count=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]===255&&pixels[i+1]===180&&pixels[i+2]===84&&pixels[i+3]>0)count++
    return count
  })
  assert.ok(await orange()>10,'The indicated arm is highlighted in the real canvas')
  assert.doesNotMatch(await panel.innerText(),/幅度未达到/,'A raise in progress is not failed for insufficient amplitude')
  const cameraBounds = await page.getByTestId('camera-video').boundingBox()
  const controlsBounds = await page.getByLabel('训练操作',{exact:true}).boundingBox()
  const promptBounds = await panel.boundingBox()
  assert.ok(cameraBounds.y >= promptBounds.y + promptBounds.height,
    'The sticky prompt leaves the camera view unobscured')
  assert.ok(cameraBounds.y + cameraBounds.height <= controlsBounds.y,
    'Starting should bring the whole camera view above the fixed controls')
  await page.screenshot({path:fileURLToPath(new URL('../../.runtime/live-coach-controlled.png',import.meta.url)),fullPage:true})
  await page.getByRole('checkbox',{name:'语音提醒',exact:true}).uncheck()
  const spoken=await page.evaluate(()=>window.coachSpoken.length)
  await page.evaluate(points=>{window.controlledPose=points},feedbackPose(60,0,18))
  await panel.getByText('躯干偏移超出本组设置',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>window.coachSpoken.length),spoken)
  await page.evaluate(()=>{window.speechSynthesis.speak=()=>{throw new Error('Controlled speech failure')}})
  // Failure intentionally switches it back off; check() requires it to stay on.
  await page.getByRole('checkbox',{name:'语音提醒',exact:true}).click()
  await panel.getByText('当前设备语音暂不可用，请使用文字提醒或重新开启语音。',{exact:true}).waitFor()
  assert.equal(await page.getByRole('checkbox',{name:'语音提醒',exact:true}).isChecked(),false)
  const occluded=feedbackPose(70);occluded[16].visibility=.1
  await page.evaluate(points=>{window.controlledPose=points},occluded)
  await panel.getByText('肘姿态暂无法判断',{exact:true}).waitFor()
  assert.equal(await panel.getAttribute('data-feedback-kind'),'unavailable')
  assert.equal(await orange(),0,'Occlusion is not painted as a movement error')
  await page.evaluate(points=>{window.controlledPose=points},feedbackPose())
  await page.waitForFunction(()=>document.querySelector('[aria-label="训练即时提示"]')?.dataset.feedbackKey==='rep:1')
  assert.match(await panel.innerText(),/幅度未达到本次目标/)
  assert.equal(await orange(),0,'A completed repetition does not paint its past error on the current body')
  await page.getByRole('button',{name:'暂停跟练',exact:true}).click()
  await panel.getByText('已暂停，可以休息或调整姿势',{exact:true}).waitFor()
  assert.ok(await page.evaluate(()=>window.coachCancelled)>0)
  const saved=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/observations'&&r.request().method()==='POST')
  await page.getByRole('button',{name:'结束本组',exact:true}).click()
  const response=await saved
  assert.equal(response.status(),201,await response.text())
  assert.equal((await response.json()).repetitions.length,1)
})
