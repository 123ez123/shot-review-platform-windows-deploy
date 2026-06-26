import type { FastifyInstance } from 'fastify'
import path from 'path'
import { requireRole } from '../services/authStore.js'
import { deleteShotVersion, readShot, saveShotVersion } from '../services/fileStore.js'
import { recordAuditEvent } from '../services/auditLog.js'
import { config } from '../config.js'

const allowedImageExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const uploadMaxMb = Math.floor(config.uploadMaxBytes / 1024 / 1024)

export async function uploadsRoutes(fastify: FastifyInstance) {
  fastify.post<{ Params: { id: string; shotId: string } }>('/projects/:id/shots/:shotId/upload', async (request, reply) => {
    const user = requireRole(request, reply, ['admin', 'artist', 'asset_artist'])
    if (!user) return reply
    const part = await request.file()
    if (!part) return reply.code(400).send({ error: 'NO_FILE', message: '没有找到上传图片' })
    if (part.file.truncated) {
      return reply.code(400).send({ error: 'FILE_TOO_LARGE', message: `图片太大，单张不能超过 ${uploadMaxMb}MB` })
    }
    if (!part.mimetype.startsWith('image/')) {
      return reply.code(400).send({ error: 'INVALID_FILE', message: '只能上传图片文件' })
    }
    const ext = path.extname(part.filename || '').toLowerCase()
    if (!allowedImageExts.has(ext)) {
      return reply.code(400).send({ error: 'INVALID_FILE', message: '只支持 png / jpg / jpeg / webp / gif 图片' })
    }
    try {
      const chunks: Buffer[] = []
      for await (const chunk of part.file) chunks.push(chunk)
      if (part.file.truncated) {
        return reply.code(400).send({ error: 'FILE_TOO_LARGE', message: `图片太大，单张不能超过 ${uploadMaxMb}MB` })
      }
      const shot = await saveShotVersion(request.params.id, request.params.shotId, {
        buffer: Buffer.concat(chunks),
        originalName: part.filename || 'upload.png',
        uploadedBy: user.name,
        uploadedById: user.id,
      })
      await recordAuditEvent({ user, project_id: request.params.id, action: 'upload', target_type: 'shot_version', target_id: request.params.shotId, summary: `上传 ${shot.shot_code} v${shot.versions[shot.versions.length - 1]?.version ?? ''}` })
      return shot
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      if (message.includes('request file too large')) {
        return reply.code(400).send({ error: 'FILE_TOO_LARGE', message: `图片太大，单张不能超过 ${uploadMaxMb}MB` })
      }
      return reply.code(404).send({ error: 'NOT_FOUND', message: '镜头不存在' })
    }
  })

  fastify.delete<{ Params: { id: string; shotId: string; version: string } }>(
    '/projects/:id/shots/:shotId/versions/:version',
    async (request, reply) => {
      const user = requireRole(request, reply, ['admin', 'director', 'artist', 'asset_artist'])
      if (!user) return reply
      const version = Number(request.params.version)
      if (!Number.isInteger(version) || version <= 0) {
        return reply.code(400).send({ error: 'INVALID_VERSION', message: '版本号不正确' })
      }
      try {
        const shot = await readShot(request.params.id, request.params.shotId)
        const target = shot.versions.find((item) => item.version === version)
        if (!target) return reply.code(404).send({ error: 'NOT_FOUND', message: '图片版本不存在' })

        // 制作人员只能删除自己上传的候选图，避免误删其他人的交付成果。
        if (user.role === 'artist' || user.role === 'asset_artist') {
          const ownUpload = target.uploaded_by_id ? target.uploaded_by_id === user.id : target.uploaded_by === user.name
          if (!ownUpload) {
            return reply.code(403).send({ error: 'FORBIDDEN', message: '制作人员只能删除自己上传的候选图' })
          }
        }
        const updated = await deleteShotVersion(request.params.id, request.params.shotId, version)
        await recordAuditEvent({ user, project_id: request.params.id, action: 'delete', target_type: 'shot_version', target_id: request.params.shotId, summary: `删除 ${updated.shot_code} v${version}` })
        return updated
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '图片版本不存在' })
      }
    }
  )
}
