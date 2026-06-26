import type { FastifyInstance } from 'fastify'
import { createShot, deleteShot, readProjectDetail, reorderShots, updateShot } from '../services/fileStore.js'
import { requireRole } from '../services/authStore.js'
import { recordAuditEvent } from '../services/auditLog.js'
import type { AssetMention, ReviewStatus } from '../types.js'

interface ShotPatchBody {
  shot_code?: string
  scene?: string
  script_text?: string
  description?: string
  prompt?: string
  asset_mentions?: AssetMention[]
  director_note?: string
  review_status?: ReviewStatus
  approved_versions?: number[]
  tier?: 'S' | 'A' | 'B' | 'C'
  marker_color?: string
  custom_cells?: Record<string, string>
  expected_updated_at?: string
}

export async function shotsRoutes(fastify: FastifyInstance) {
  fastify.post<{ Params: { id: string }; Body: ShotPatchBody & { after_shot_id?: string | null } }>(
    '/projects/:id/shots',
    async (request, reply) => {
      const user = requireRole(request, reply, ['admin', 'director'])
      if (!user) return reply
      try {
        const shot = await createShot(request.params.id, request.body, request.body.after_shot_id)
        await recordAuditEvent({ user, project_id: request.params.id, action: 'create', target_type: 'shot', target_id: shot.id, summary: `新增镜头 ${shot.shot_code}` })
        return reply.code(201).send(shot)
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
      }
    }
  )

  fastify.patch<{ Params: { id: string; shotId: string }; Body: ShotPatchBody }>(
    '/projects/:id/shots/:shotId',
    async (request, reply) => {
      const user = requireRole(request, reply, ['admin', 'director', 'artist', 'asset_artist'])
      if (!user) return reply
      if (user.role === 'artist' || user.role === 'asset_artist') {
        const keys = Object.keys(request.body)
        if (keys.some((key) => key !== 'custom_cells' && key !== 'expected_updated_at')) {
          return reply.code(403).send({ error: 'FORBIDDEN', message: '制作人员只能填写自定义反馈列' })
        }
      }
      try {
        const { expected_updated_at, ...patch } = request.body
        const shot = await updateShot(request.params.id, request.params.shotId, patch, expected_updated_at)
        await recordAuditEvent({ user, project_id: request.params.id, action: 'update', target_type: 'shot', target_id: shot.id, summary: `更新镜头 ${shot.shot_code}` })
        return shot
      } catch (err) {
        if (err instanceof Error && err.message === 'SHOT_CONFLICT') {
          return reply.code(409).send({ error: 'SHOT_CONFLICT', message: '这个镜头刚被别人更新，请刷新后再修改' })
        }
        return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
      }
    }
  )

  fastify.delete<{ Params: { id: string; shotId: string } }>('/projects/:id/shots/:shotId', async (request, reply) => {
    const user = requireRole(request, reply, ['admin', 'director'])
    if (!user) return reply
    try {
      await deleteShot(request.params.id, request.params.shotId)
      await recordAuditEvent({ user, project_id: request.params.id, action: 'delete', target_type: 'shot', target_id: request.params.shotId, summary: '删除镜头' })
      return reply.code(204).send()
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
    }
  })

  fastify.patch<{ Params: { id: string }; Body: { shot_order?: string[] } }>('/projects/:id/reorder', async (request, reply) => {
    const user = requireRole(request, reply, ['admin', 'director'])
    if (!user) return reply
    if (!Array.isArray(request.body.shot_order)) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: 'shot_order 必须是数组' })
    }
    try {
      await reorderShots(request.params.id, request.body.shot_order)
      await recordAuditEvent({ user, project_id: request.params.id, action: 'reorder', target_type: 'shot', summary: '调整镜头顺序' })
      return await readProjectDetail(request.params.id)
    } catch {
      return reply.code(400).send({ error: 'REORDER_FAILED', message: '镜头顺序不正确' })
    }
  })

  fastify.patch<{ Params: { id: string; shotId: string; version: string } }>(
    '/projects/:id/shots/:shotId/approve/:version',
    async (request, reply) => {
      const user = requireRole(request, reply, ['admin', 'director'])
      if (!user) return reply
      const version = Number(request.params.version)
      if (!Number.isInteger(version) || version <= 0) {
        return reply.code(400).send({ error: 'INVALID_VERSION', message: '版本号不正确' })
      }
      try {
        const detail = await readProjectDetail(request.params.id)
        const current = detail.shots.find((shot) => shot.id === request.params.shotId)
        if (!current || !current.versions.some((item) => item.version === version)) {
          return reply.code(404).send({ error: 'NOT_FOUND', message: '图片版本不存在' })
        }
        const approved_versions = Array.from(new Set([...(current.approved_versions ?? []), version])).sort((a, b) => a - b)
        const shot = await updateShot(request.params.id, request.params.shotId, {
          approved_versions,
          approved_version: approved_versions[0],
          review_status: 'approved',
        })
        await recordAuditEvent({ user, project_id: request.params.id, action: 'approve', target_type: 'shot_version', target_id: request.params.shotId, summary: `确认 ${shot.shot_code} v${version}` })
        return shot
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
      }
    }
  )

  fastify.delete<{ Params: { id: string; shotId: string; version: string } }>(
    '/projects/:id/shots/:shotId/approve/:version',
    async (request, reply) => {
      const user = requireRole(request, reply, ['admin', 'director'])
      if (!user) return reply
      const version = Number(request.params.version)
      if (!Number.isInteger(version) || version <= 0) {
        return reply.code(400).send({ error: 'INVALID_VERSION', message: '版本号不正确' })
      }
      try {
        const detail = await readProjectDetail(request.params.id)
        const current = detail.shots.find((shot) => shot.id === request.params.shotId)
        if (!current) return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
        const approved_versions = (current.approved_versions ?? []).filter((item) => item !== version)
        const shot = await updateShot(request.params.id, request.params.shotId, {
          approved_versions,
          approved_version: approved_versions[0],
          review_status: approved_versions.length ? 'approved' : current.versions.length ? 'submitted' : 'todo',
        })
        await recordAuditEvent({ user, project_id: request.params.id, action: 'unapprove', target_type: 'shot_version', target_id: request.params.shotId, summary: `取消确认 ${shot.shot_code} v${version}` })
        return shot
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
      }
    }
  )
}
