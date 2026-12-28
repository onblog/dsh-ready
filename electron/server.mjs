import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createConnection } from 'node:net'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import http from 'node:http'
import { dshLauncher, resolveDsh } from './dsh.mjs'
import { ensureRuntime, runtimeEnv } from './runtime.mjs'
import { readSettings, parseDshArgs } from './paths.mjs'
import { push } from './logger.mjs'
import { ensureShellEnv } from './shellenv.mjs'
import { listeningPidsOnPort } from './external.mjs'

const PORT_PATTERN = /http:\/\/127\.0\.0\.1:(\d+)\//

/**
 * macOS only: `caffeinate -i` holds a "prevent idle system sleep" assertion for as long as
 * the command it wraps lives. The absolute path is used because a packaged app's PATH need
 * not contain /usr/bin first.
 */
const CAFFEINATE = '/usr/bin/caffeinate'

export function sleepInhibitor() {
  if (process.platform !== 'darwin') return null
  return existsSync(CAFFEINATE) ? CAFFEINATE : null
}

let child = null
let url = null
let openUrl = null
let port = null
let stopping = false

/**
 * Child-process marker. Plugins that restart DSH (`dsh-pocket`, `dshmarket`, ...)
 * start a detached replacement with the old process's environment, so this token
 * comes along. It proves the replacement is a descendant of the instance we
 * started, instead of an unrelated `dsh web` someone opened in a terminal.
 */
export const OWNER_ENV = 'DSH_READY_OWNER'
const OWNER_TOKEN = randomUUID()
export function ownerToken() {
  return OWNER_TOKEN
}

const accessUrlListeners = new Set()
const serverExitListeners = new Set()

/** Fires whenever the token URL appears or disappears; the app window uses it to reload. */
export function onAccessUrl(listener) {
  accessUrlListeners.add(listener)
}

/** Fires after every exit of the process we started; `unexpected` excludes our own stops. */
export function onServerExit(listener) {
  serverExitListeners.add(listener)
}

function notifyAccessUrl() {
  for (const listener of accessUrlListeners) {
    try {
      listener()
    } catch {
      // A listener must never break the server lifecycle.
    }
  }
}

function notifyServerExit(info) {
  for (const listener of serverExitListeners) {
    try {
      listener(info)
    } catch {
      // A listener must never break the server lifecycle.
    }
  }
}

export function currentState() {
  return {
    running: Boolean(child),
    pid: child?.pid ?? null,
    port,
    url,
    openUrl,
  }
}

/** After dsh starts it prints the real token-bearing URL to the log; that is the address to open in the browser. */
function captureAccessUrl(line) {
  if (!port) return
  const match = new RegExp(`(http://127\\.0\\.0\\.1:${port}/\\?token=[\\w-]+)`).exec(line)
  if (!match || match[1] === openUrl) return
  openUrl = match[1]
  notifyAccessUrl()
}

function probe(target) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${target}/`, { timeout: 2000 }, (res) => {
      res.resume()
      resolve(true)
    })
    req.on('timeout', () => { req.destroy(); resolve(false) })
    req.on('error', () => resolve(false))
  })
}

function isPortFree(target) {
  return new Promise((resolve) => {
    const socket = createConnection({ port: target, host: '127.0.0.1' })
    socket.setTimeout(800)
    socket.once('connect', () => {
      socket.destroy()
      resolve(false)
    })
    socket.once('timeout', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(true))
  })
}

async function waitReady(timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!child) return false
    if (port && (await probe(port))) {
      // The port answering is not proof our child got it: a restarted DSH's
      // recovery page (or another leftover listener) can answer the probe while
      // our own child is still booting and about to fail on EADDRINUSE.
      const owners = await listeningPidsOnPort(port)
      if (child && owners.includes(child.pid)) return true
    }
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  return false
}

export async function start(targetPort) {
  if (child) return url
  const desired = Number(targetPort)
  if (!Number.isInteger(desired) || desired < 1 || desired > 65535) {
    throw new Error('端口无效，请设置在 1–65535 之间')
  }
  await ensureShellEnv()
  const runtime = await ensureRuntime()
  const target = resolveDsh()
  if (!target) throw new Error('尚未安装 DSH，请先安装')
  if (!existsSync(target.path)) throw new Error(`未找到 dsh 可执行文件：${target.path}`)
  push(`使用用户环境 DSH ${target.version}（${target.path}）`)

  if (!(await isPortFree(desired))) {
    throw new Error(`端口 ${desired} 已被占用，请先停止占用它的程序，或点击界面上的端口改成其它值`)
  }
  port = desired
  // runtimeEnv() already puts node's bin dir first on PATH and adds the configured proxy.
  const env = { ...runtimeEnv(runtime), [OWNER_ENV]: OWNER_TOKEN }
  const settings = readSettings()
  const extra = parseDshArgs(settings.dshArgs)
  if (extra.dropped.length) push(`已忽略不可用的启动参数：${extra.dropped.join(' ')}`)

  const args = ['web']
  // DSH Ready owns opening now: the tray/button decides between the app window and the
  // browser. Always pass --no-open so DSH never opens a second surface behind our back.
  args.push('--no-open')
  args.push('--port', String(desired), ...extra.args)

  push(`启动 DSH（端口 ${desired}${extra.args.length ? `，附加参数 ${extra.args.join(' ')}` : ''}）`)
  const launcher = dshLauncher(target, runtime)
  // The setting only takes effect at launch time. macOS caffeinate re-execs the tool into
  // its own pid and forks a small assertion holder alongside; both stay in the process group
  // we kill, and the holder drops the assertion the moment DSH exits.
  const inhibitor = settings.preventSleep ? sleepInhibitor() : null
  if (settings.preventSleep && !inhibitor) push('未能启用「阻止空闲休眠」：未找到 /usr/bin/caffeinate')
  const command = inhibitor ?? launcher.cmd
  const commandArgs = inhibitor ? ['-i', launcher.cmd, ...launcher.prefix, ...args] : [...launcher.prefix, ...args]
  if (inhibitor) push('已启用「阻止空闲休眠」：caffeinate -i 启动 DSH')
  child = spawn(command, commandArgs, {
    cwd: homedir(),
    env,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const flush = (chunk) => {
    for (const line of String(chunk).split('\n')) {
      if (!line.trim()) continue
      const portMatch = PORT_PATTERN.exec(line)
      if (portMatch && Number(portMatch[1]) !== port) {
        push(`注意：dsh 实际监听 ${portMatch[1]}，与设置的 ${port} 不一致`)
        port = Number(portMatch[1])
      }
      captureAccessUrl(line)
      push(line.trimEnd())
    }
  }
  child.stdout?.on('data', flush)
  child.stderr?.on('data', flush)

  child.on('error', (error) => {
    push(`DSH 启动失败：${error.message}`)
    child = null
    port = null
    url = null
    openUrl = null
    notifyAccessUrl()
  })

  child.on('exit', (code, signal) => {
    const requested = stopping
    const exitedPort = port
    const exitedPid = child?.pid ?? null
    const reason = signal ? `信号 ${signal}` : `退出码 ${code}`
    push(stopping ? `DSH 已停止（${reason}）` : `DSH 进程已退出（${reason}）`)
    child = null
    port = null
    url = null
    openUrl = null
    stopping = false
    notifyAccessUrl()
    notifyServerExit({ pid: exitedPid, port: exitedPort, unexpected: !requested })
  })

  push('等待 DSH 就绪…')
  const ready = await waitReady()
  if (!ready) {
    push('等待超时，DSH 可能启动失败，日志见上方')
    await stop()
    throw new Error('DSH 启动超时，请查看日志')
  }

  url = `http://127.0.0.1:${port}`
  push(`DSH 已就绪：${url}`)
  return url
}

function killGroup(pid, signal) {
  if (process.platform === 'win32') {
    // Windows has no process group signals, so kill the whole process tree with taskkill.
    try {
      spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      // The process may already have exited.
    }
    return
  }
  try {
    process.kill(-pid, signal)
  } catch {
    try {
      process.kill(pid, signal)
    } catch {
      // The process may already have exited.
    }
  }
}

export async function stop() {
  if (!child) return
  stopping = true
  const pid = child.pid
  push('正在停止 DSH…')
  killGroup(pid, 'SIGTERM')
  const exited = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 5000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve(true)
    })
  })
  if (!exited) {
    push('进程未在 5 秒内退出，强制结束')
    killGroup(pid, 'SIGKILL')
    child = null
    port = null
    url = null
    openUrl = null
    stopping = false
  }
}
