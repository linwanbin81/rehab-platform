import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { availableParallelism, cpus } from 'node:os'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const defaultJar = fileURLToPath(new URL('../server/target/rehab-next-secure-login.jar', import.meta.url))
const jar = resolve(process.argv[2] ?? defaultJar)
const javaBinary = process.platform === 'win32' ? 'java.exe' : 'java'
const bundledJava = fileURLToPath(new URL(`../../.tools/jdk-17.0.18-lite/bin/${javaBinary}`, import.meta.url))
const javaHome = process.env.REHAB_JAVA17_HOME
const java = javaHome ? resolve(javaHome, 'bin', javaBinary) : existsSync(bundledJava) ? bundledJava : javaBinary
const concurrencyLevels = [1, 2, 4, 8, 16, 32]
const rounds = 3
const loginBody = JSON.stringify({ username: 'trainee', password: 'Demo123!' })

if (!existsSync(jar)) throw new Error('Build the secure-login JAR before running this experiment.')

// Always launch a fresh loopback server and an in-memory demo database.
const child = spawn(java, [
  '-Xms128m', '-Xmx512m', '-jar', jar,
  '--server.address=127.0.0.1', '--server.port=0',
  '--spring.profiles.active=default',
  '--spring.datasource.url=jdbc:h2:mem:login_capacity;DB_CLOSE_DELAY=-1',
  '--spring.datasource.driver-class-name=org.h2.Driver',
  '--spring.datasource.username=sa', '--spring.datasource.password=',
  '--spring.flyway.locations=classpath:db/migration', '--rehab.mongo-uri=',
  '--server.tomcat.threads.max=24', '--server.tomcat.threads.min-spare=4',
  '--spring.datasource.hikari.maximum-pool-size=8', '--rehab.login.max-concurrent=4',
], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })

function readPort() {
  return new Promise((resolvePort, reject) => {
    let output = ''
    const deadline = setTimeout(() => reject(new Error(`API startup timed out.\n${output}`)), 45_000)
    child.on('error', error => {
      clearTimeout(deadline)
      reject(error)
    })
    child.on('exit', code => {
      clearTimeout(deadline)
      reject(new Error(`API exited with code ${code}.\n${output}`))
    })
    const read = chunk => {
      output = (output + chunk.toString()).slice(-4500)
      const port = /Tomcat started on port (\d+)/.exec(output)?.[1]
      if (port) {
        clearTimeout(deadline)
        resolvePort(port)
      }
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
  })
}

async function request(base, path, options) {
  const started = performance.now()
  try {
    const response = await fetch(`${base}${path}`, {
      ...options, redirect: 'error', signal: AbortSignal.timeout(5_000),
    })
    const body = await response.json().catch(() => null)
    return {
      status: response.status, body, retryAfter: response.headers.has('Retry-After'),
      ms: performance.now() - started,
    }
  } catch {
    return { status: 0, ms: performance.now() - started }
  }
}

const login = base => request(base, '/workspace/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: loginBody,
})
const session = (base, token) => request(base, '/workspace/me', { headers: { Authorization: `Bearer ${token}` } })
const loggedIn = reply => reply.status === 200 && typeof reply.body?.token === 'string'
const authenticated = reply => reply.status === 200 && reply.body?.username === 'trainee'

function p95(times) {
  if (times.length === 0) return null
  times.sort((a, b) => a - b)
  return Math.round(times[Math.ceil(.95 * times.length) - 1] * 10) / 10
}

async function runStage(base, token, concurrency) {
  const replies = []
  const probes = []
  const started = performance.now()
  for (let round = 0; round < rounds; round++) {
    const batch = Array.from({ length: concurrency }, () => login(base))
    const probe = session(base, token)
    replies.push(...await Promise.all(batch))
    probes.push(await probe)
  }
  const duration = (performance.now() - started) / 1000
  const accepted = replies.filter(loggedIn)
  const cooldown = replies.filter(reply => reply.status === 429 && reply.retryAfter).length
  const busy = replies.filter(reply => reply.status === 503 && reply.retryAfter).length
  const unexpected = replies.length - accepted.length - cooldown - busy
  return {
    concurrency, requests: replies.length, accepted: accepted.length, cooldown, busy, unexpected,
    loginP95ms: p95(accepted.map(reply => reply.ms)),
    acceptedPerSecond: Math.round(accepted.length / duration * 10) / 10,
    probeOk: probes.filter(authenticated).length, sessionP95ms: p95(probes.filter(authenticated).map(reply => reply.ms)),
    healthyAfter: (await request(base, '/health')).body?.status === 'ok',
  }
}

const stop = () => child.kill()
process.once('exit', stop)
process.once('SIGINT', () => process.exit(130))
try {
  const port = await readPort()
  const base = `http://127.0.0.1:${port}/api/v1`
  let ready = false
  for (let attempt = 0; attempt < 30 && !ready; attempt++) {
    ready = (await request(base, '/health')).body?.status === 'ok'
    if (!ready) await delay(300)
  }
  if (!ready) throw new Error('The isolated API did not pass its health check.')
  const warmup = await login(base)
  if (!loggedIn(warmup) || !loggedIn(await login(base))) throw new Error('Warm-up login failed.')

  console.log(JSON.stringify({
    node: process.version, platform: process.platform, cpu: cpus()[0]?.model,
    logicalProcessors: availableParallelism(), rounds, database: 'H2 in-memory',
    tomcatThreadsMax: 24, hikariPoolMax: 8, loginConcurrencyMax: 4,
  }))
  const results = []
  for (const concurrency of concurrencyLevels) {
    const result = await runStage(base, warmup.body.token, concurrency)
    results.push(result)
    if (result.unexpected || result.probeOk !== rounds || !result.healthyAfter) {
      process.exitCode = 1
      break
    }
  }
  console.table(results)
  console.log(JSON.stringify(results))
} finally {
  stop()
}
