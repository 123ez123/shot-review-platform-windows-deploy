import path from 'path'
import type { FastifyInstance } from 'fastify'
import { requireRole, requireUser } from '../services/authStore.js'
import {
  deleteGlobalAsset,
  importXkmAssets,
  listGlobalAssets,
  saveGlobalAsset,
  updateGlobalAsset,
} from '../services/globalAssetLibrary.js'
import { config } from '../config.js'
import { recordAuditEvent } from '../services/auditLog.js'

const uploadMaxMb = Math.floor(config.uploadMaxBytes / 1024 / 1024)
const allowedExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'])

export async function globalAssetsRoutes(fastify: FastifyInstance) {
  fastify.get<{ Querystring: { category?: string; q?: string } }>('/assets/library', async (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    return { assets: await listGlobalAssets({ category: request.query.category, q: request.query.q }) }
  })

  fastify.post('/assets/library/upload', async (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply

    const parts = request.parts()
    const fields: Record<string, string> = {}
    const files: Array<{ buffer: Buffer; filename: string }> = []

    for await (const part of parts) {
      if (part.type === 'file') {
        const chunks: Buffer[] = []
        for await (const chunk of part.file) chunks.push(chunk)
        if (part.file.truncated) {
          return reply.code(400).send({ error: 'FILE_TOO_LARGE', message: `文件太大，单个不能超过 ${uploadMaxMb}MB` })
        }
        files.push({ buffer: Buffer.concat(chunks), filename: part.filename || 'asset.bin' })
      } else {
        fields[part.fieldname] = String(part.value ?? '')
      }
    }

    if (!files.length) return reply.code(400).send({ error: 'NO_FILE', message: '没有找到上传文件' })

    try {
      for (const file of files) {
        const ext = path.extname(file.filename).toLowerCase()
        if (!allowedExts.has(ext)) {
          return reply.code(400).send({ error: 'INVALID_FILE', message: '只支持图片和声音文件' })
        }
        const isAudio = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'].includes(ext)
        if ((fields.category === 'audio' && !isAudio) || (fields.category && fields.category !== 'audio' && isAudio)) {
          return reply.code(400).send({ error: 'INVALID_FILE_CATEGORY', message: '分类和文件类型不匹配：声音请放入声音分类，图片请放入图片类分类' })
        }
      }
      const assets = []
      for (const file of files) {
        assets.push(await saveGlobalAsset({
          buffer: file.buffer,
          originalName: file.filename,
          category: fields.category,
          name: fields.name,
          description: fields.description,
          tags: fields.tags,
          user,
        }))
      }
      for (const asset of assets) {
        await recordAuditEvent({ user, action: 'upload', target_type: 'asset', target_id: asset.id, summary: `上传资产 ${asset.name}` })
      }
      return reply.code(201).send({ assets })
    } catch (err) {
      const message = err instanceof Error && err.message === 'INVALID_ASSET_FILE'
        ? '分类和文件类型不匹配：声音请放入声音分类，图片请放入图片类分类'
        : err instanceof Error ? err.message : '上传失败'
      return reply.code(400).send({ error: 'UPLOAD_ASSET_FAILED', message })
    }
  })

  fastify.patch<{
    Params: { id: string }
    Body: { category?: string; name?: string; description?: string; tags?: string | string[] }
  }>('/assets/library/:id', async (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    try {
      const asset = await updateGlobalAsset(request.params.id, request.body ?? {})
      if (!asset) return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: '资产不存在' })
      await recordAuditEvent({ user, action: 'update', target_type: 'asset', target_id: asset.id, summary: `更新资产 ${asset.name}` })
      return { asset }
    } catch {
      return reply.code(400).send({ error: 'UPDATE_ASSET_FAILED', message: '分类和文件类型不匹配' })
    }
  })

  fastify.delete<{ Params: { id: string } }>('/assets/library/:id', async (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    const deleted = await deleteGlobalAsset(request.params.id)
    if (!deleted) return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: '资产不存在' })
    await recordAuditEvent({ user, action: 'delete', target_type: 'asset', target_id: deleted.id, summary: `删除资产 ${deleted.name}` })
    return { ok: true }
  })

  fastify.post<{ Body: { root?: string } }>('/assets/library/import-xkm', async (request, reply) => {
    const user = requireRole(request, reply, ['admin'])
    if (!user) return reply
    const result = await importXkmAssets({ root: request.body?.root, user })
    return { result }
  })
}
