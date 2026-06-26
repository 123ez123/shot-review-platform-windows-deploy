import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const systemDir = path.join(rootDir, 'projects', '.system')
const controlPath = path.join(systemDir, 'service-control.json')
const statusPath = path.join(systemDir, 'launcher-status.json')

fs.mkdirSync(systemDir, { recursive: true })

let backend = null
let frontend = null
let lastHandledRequestId = ''
let shuttingDown = false

function nowIso() {
  return new Date().toISOString()
}

function log(message) {
  console.log(`[launcher] ${message}`)
}

function run(command, args, cwd, name, opts = {}) {
  const { captureStdout = false } = opts
  const child = spawn(command, args, {
    cwd,
    shell: process.platform === 'win32',
    stdio: captureStdout ? ['inherit', 'pipe', 'inherit'] : 'inherit',
    env: {
      ...process.env,
      SERVICE_LAUNCHER_ENABLED: 'true',
    },
  })
  if (captureStdout) {
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => process.stdout.write(chunk))
  }
  child.on('exit', (code, signal) => {
    if (!shuttingDown) log(`${name} 已退出 code=${code ?? 'null'} signal=${signal ?? 'null'}`)
  })
  log(`${name} 已启动 pid=${child.pid}`)
  return child
}

function startBackend() {
  backend = run('npm', ['run', 'dev'], path.join(rootDir, 'backend'), '后端')
}

function startFrontend() {
  frontend = run('npm', ['run', 'dev'], path.join(rootDir, 'frontend'), '前端', { captureStdout: true })
  let opened = false
  // Vite 把 URL 拆在多组 ANSI 颜色码之间(例如 `[36mhttp://localhost:[1m5177[22m/`),
  // 先剥离 ANSI 控制序列再匹配,避免把 5177 截断。
  const stripAnsi = (input) => input.replace(/\[[0-9;]*m/g, '')
  frontend.stdout.on('data', (chunk) => {
    if (opened) return
    if (/Local:\s*http:\/\/localhost:5177/.test(stripAnsi(chunk))) {
      opened = true
      log(`检测到前端 ready,自动打开浏览器`)
      openBrowser('http://localhost:5177')
    }
  })
}

// 双击 start.bat 后,等前端 ready 自动弹出默认浏览器,避免用户手动找地址。
function openBrowser(url) {
  log(`自动打开浏览器 ${url}`)
  const [command, ...args] = process.platform === 'win32'
    ? ['cmd', '/c', 'start', '""', url]
    : process.platform === 'darwin'
      ? ['open', url]
      : ['xdg-open', url]
  const child = spawn(command, args, { detached: true, stdio: 'ignore' })
  child.on('error', (error) => log(`打开浏览器失败: ${error.message}`))
  child.unref()
}

function killTree(child, name) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve()
    log(`正在停止${name} pid=${child.pid}`)
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      killer.on('exit', () => resolve())
      return
    }
    child.once('exit', () => resolve())
    child.kill('SIGTERM')
    setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL')
      resolve()
    }, 5000)
  })
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8')
}

function writeStatus(extra = {}) {
  writeJson(statusPath, {
    launcher: 'shot-review-dev-launcher',
    running: true,
    backend_pid: backend?.pid ?? null,
    frontend_pid: frontend?.pid ?? null,
    updated_at: nowIso(),
    ...extra,
  })
}

async function restartBackend(request) {
  log(`收到后端重启请求 request_id=${request.request_id}`)
  writeJson(controlPath, {
    ...request,
    status: 'running',
    handled_at: nowIso(),
    message: '启动器正在重启后端',
  })
  await killTree(backend, '后端')
  startBackend()
  writeJson(controlPath, {
    ...request,
    status: 'done',
    handled_at: nowIso(),
    finished_at: nowIso(),
    message: '后端已由启动器重启',
  })
  writeStatus({ last_restart_at: nowIso(), last_request_id: request.request_id })
}

async function pollControl() {
  if (shuttingDown) return
  writeStatus()
  const request = readJson(controlPath)
  if (
    request?.action === 'restart-backend'
    && request.status === 'pending'
    && request.request_id
    && request.request_id !== lastHandledRequestId
  ) {
    lastHandledRequestId = request.request_id
    await restartBackend(request)
  }
}

async function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  log('正在关闭前后端服务')
  await killTree(frontend, '前端')
  await killTree(backend, '后端')
  writeStatus({ running: false, stopped_at: nowIso() })
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

log('星卡梦分镜台启动器启动')
startBackend()
startFrontend()
writeStatus()
setInterval(() => {
  pollControl().catch((error) => {
    console.error('[launcher] 处理控制请求失败', error)
  })
}, 1000)
