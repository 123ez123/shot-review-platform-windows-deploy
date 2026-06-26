import { createReadStream } from 'fs'
import fs from 'fs/promises'
import path from 'path'
import type { FastifyInstance } from 'fastify'
import { resolveVersionPath } from '../services/fileStore.js'
import { getUserByToken } from '../services/authStore.js'
import { resolveGlobalAssetPath, resolveGlobalAssetThumbnailPath } from '../services/globalAssetLibrary.js'
import { resolveNoteImagePath } from '../services/noteLibrary.js'

function mimeFromExt(filename: string) {
  const ext = path.extname(filename).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.gif') return 'image/gif'
  if (ext === '.svg') return 'image/svg+xml'
  if (ext === '.mp3') return 'audio/mpeg'
  if (ext === '.wav') return 'audio/wav'
  if (ext === '.m4a') return 'audio/mp4'
  if (ext === '.aac') return 'audio/aac'
  if (ext === '.ogg') return 'audio/ogg'
  if (ext === '.flac') return 'audio/flac'
  return 'image/png'
}

export async function mediaRoutes(fastify: FastifyInstance) {
  fastify.get<{ Params: { id: string; shotId: string; filename: string }; Querystring: { token?: string } }>(
    '/media/projects/:id/shots/:shotId/:filename',
    async (request, reply) => {
      const header = request.headers.authorization
      const bearer = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined
      if (!getUserByToken(bearer || request.query.token)) {
        return reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
      }
      try {
        const filePath = resolveVersionPath(request.params.id, request.params.shotId, request.params.filename)
        await fs.access(filePath)
        return reply
          .type(mimeFromExt(filePath))
          // 响应头只能安全放 ASCII。中文原文件名如果直接写进 filename 会触发 ERR_INVALID_CHAR，导致图片变成破图。
          .header('Content-Disposition', `inline; filename="shot-image${path.extname(filePath).toLowerCase() || '.png'}"`)
          .send(createReadStream(filePath))
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '图片不存在' })
      }
    }
  )

  fastify.get<{ Params: { id: string; filename: string }; Querystring: { token?: string } }>(
    '/media/assets/library/:id/:filename',
    async (request, reply) => {
      const header = request.headers.authorization
      const bearer = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined
      if (!getUserByToken(bearer || request.query.token)) {
        return reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
      }
      try {
        const { item, filePath } = await resolveGlobalAssetPath(request.params.id, request.params.filename)
        return reply
          .type(item.mime_type || mimeFromExt(filePath))
          .header('Content-Disposition', `inline; filename="asset${path.extname(filePath).toLowerCase() || '.bin'}"`)
          .send(createReadStream(filePath))
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '资产文件不存在' })
      }
    }
  )

  fastify.get<{ Params: { id: string; filename: string }; Querystring: { token?: string } }>(
    '/media/assets/library/:id/thumb/:filename',
    async (request, reply) => {
      const header = request.headers.authorization
      const bearer = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined
      if (!getUserByToken(bearer || request.query.token)) {
        return reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
      }
      try {
        const { filePath } = await resolveGlobalAssetThumbnailPath(request.params.id, request.params.filename)
        return reply
          .type(mimeFromExt(filePath))
          .header('Cache-Control', 'private, max-age=86400')
          .header('Content-Disposition', 'inline; filename="asset-thumb.jpg"')
          .send(createReadStream(filePath))
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '缩略图不存在' })
      }
    }
  )

  fastify.get<{ Params: { imageId: string; filename: string }; Querystring: { token?: string } }>(
    '/media/notes/:imageId/:filename',
    async (request, reply) => {
      const header = request.headers.authorization
      const bearer = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined
      if (!getUserByToken(bearer || request.query.token)) {
        return reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
      }
      try {
        const { filePath, mime_type } = await resolveNoteImagePath(request.params.imageId, request.params.filename)
        return reply
          .type(mime_type || mimeFromExt(filePath))
          .header('Content-Disposition', `inline; filename="note-image${path.extname(filePath).toLowerCase() || '.png'}"`)
          .send(createReadStream(filePath))
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '资料库图片不存在' })
      }
    }
  )
}
