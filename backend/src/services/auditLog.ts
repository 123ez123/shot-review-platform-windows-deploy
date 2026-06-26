import fs from 'fs/promises'
import path from 'path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import type { User } from '../types.js'

export interface AuditEvent {
  id: string
  project_id?: string
  actor_id?: string
  actor_name: string
  action: string
  target_type: string
  target_id?: string
  summary: string
  created_at: string
}

function auditRoot() {
  return path.join(config.projectsDir, '.audit')
}

function auditFile() {
  return path.join(auditRoot(), 'events.json')
}

async function readEvents(): Promise<AuditEvent[]> {
  try {
    const raw = JSON.parse(await fs.readFile(auditFile(), 'utf8')) as { events?: AuditEvent[] }
    return Array.isArray(raw.events) ? raw.events : []
  } catch {
    return []
  }
}

async function writeEvents(events: AuditEvent[]) {
  await fs.mkdir(auditRoot(), { recursive: true })
  await fs.writeFile(auditFile(), `${JSON.stringify({ events: events.slice(0, 1000) }, null, 2)}\n`, 'utf8')
}

export async function recordAuditEvent(input: {
  user?: User
  project_id?: string
  action: string
  target_type: string
  target_id?: string
  summary: string
}) {
  const events = await readEvents()
  const event: AuditEvent = {
    id: `evt_${nanoid(12)}`,
    project_id: input.project_id,
    actor_id: input.user?.id,
    actor_name: input.user?.name ?? '系统',
    action: input.action,
    target_type: input.target_type,
    target_id: input.target_id,
    summary: input.summary,
    created_at: new Date().toISOString(),
  }
  events.unshift(event)
  await writeEvents(events)
  return event
}

export async function listAuditEvents(input: { project_id?: string; limit?: number } = {}) {
  const events = await readEvents()
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 80)
  return events
    .filter((event) => !input.project_id || event.project_id === input.project_id)
    .slice(0, limit)
}
