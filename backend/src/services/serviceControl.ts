import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'
import { config } from '../config.js'

export interface LauncherStatus {
  launcher?: string
  running?: boolean
  backend_pid?: number | null
  frontend_pid?: number | null
  updated_at?: string
  last_restart_at?: string
  last_request_id?: string
}

export interface RestartRequest {
  request_id: string
  action: 'restart-backend'
  target: 'backend'
  status: 'pending' | 'running' | 'done' | 'failed'
  requested_at: string
  requested_by?: string
  message?: string
}

function systemDir() {
  return path.join(config.projectsDir, '.system')
}

function controlPath() {
  return path.join(systemDir(), 'service-control.json')
}

function launcherStatusPath() {
  return path.join(systemDir(), 'launcher-status.json')
}

function readJson<T>(filePath: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T
  } catch {
    return null
  }
}

function writeJson(filePath: string, value: unknown) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(value, null, 2), 'utf8')
  fs.renameSync(tmpPath, filePath)
}

export function readLauncherStatus() {
  const status = readJson<LauncherStatus>(launcherStatusPath())
  const updatedAt = status?.updated_at ? Date.parse(status.updated_at) : 0
  const online = Boolean(status?.running && updatedAt && Date.now() - updatedAt < 10_000)
  return { online, status }
}

export function readRestartRequest() {
  return readJson<RestartRequest>(controlPath())
}

export function requestBackendRestart(userId?: string) {
  const launcher = readLauncherStatus()
  if (!launcher.online) {
    return { ok: false as const, reason: 'LAUNCHER_OFFLINE', launcher }
  }

  const request: RestartRequest = {
    request_id: randomUUID(),
    action: 'restart-backend',
    target: 'backend',
    status: 'pending',
    requested_at: new Date().toISOString(),
    requested_by: userId,
    message: '管理员请求重启后端',
  }
  // 中文说明：后端只写请求文件，由外部启动器执行重启，避免服务自己退出后没人拉起。
  writeJson(controlPath(), request)
  return { ok: true as const, request, launcher }
}
