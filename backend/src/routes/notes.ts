import type { FastifyInstance } from 'fastify'
import { requireRole, requireUser } from '../services/authStore.js'
import { createNote, getNote, listNotes, saveNoteImage, softDeleteNote, updateNote } from '../services/noteLibrary.js'
import { recordAuditEvent } from '../services/auditLog.js'

export async function notesRoutes(fastify: FastifyInstance) {
  fastify.get<{ Querystring: { category?: string; q?: string } }>('/notes', async (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    return { notes: await listNotes({ category: request.query.category, q: request.query.q }) }
  })

  fastify.get<{ Params: { id: string } }>('/notes/:id', async (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    const note = await getNote(request.params.id)
    if (!note) return reply.code(404).send({ error: 'NOTE_NOT_FOUND', message: '资料不存在' })
    return { note }
  })

  fastify.post<{ Body: { title?: string; category?: string; tags?: string | string[]; blocks?: unknown } }>('/notes', async (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    if (request.body.category === 'learning' && user.role !== 'admin') {
      return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员可以编辑学习资料' })
    }
    const note = await createNote({ ...request.body, user })
    await recordAuditEvent({ user, action: 'create', target_type: 'note', target_id: note.id, summary: `新增资料 ${note.title}` })
    return reply.code(201).send({ note })
  })

  fastify.patch<{
    Params: { id: string }
    Body: { title?: string; category?: string; tags?: string | string[]; blocks?: unknown }
  }>('/notes/:id', async (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    const current = await getNote(request.params.id)
    if (!current) return reply.code(404).send({ error: 'NOTE_NOT_FOUND', message: '资料不存在' })
    if ((current.category === 'learning' || request.body.category === 'learning') && user.role !== 'admin') {
      return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员可以编辑学习资料' })
    }
    const note = await updateNote(request.params.id, { ...request.body, user })
    if (!note) return reply.code(404).send({ error: 'NOTE_NOT_FOUND', message: '资料不存在' })
    await recordAuditEvent({ user, action: 'update', target_type: 'note', target_id: note.id, summary: `更新资料 ${note.title}` })
    return { note }
  })

  fastify.delete<{ Params: { id: string } }>('/notes/:id', async (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    const current = await getNote(request.params.id)
    if (!current) return reply.code(404).send({ error: 'NOTE_NOT_FOUND', message: '资料不存在' })
    if (current.category === 'learning' && user.role !== 'admin') {
      return reply.code(403).send({ error: 'FORBIDDEN', message: '只有管理员可以删除学习资料' })
    }
    const note = await softDeleteNote(request.params.id, user)
    if (!note) return reply.code(404).send({ error: 'NOTE_NOT_FOUND', message: '资料不存在' })
    await recordAuditEvent({ user, action: 'delete', target_type: 'note', target_id: note.id, summary: `删除资料 ${note.title}` })
    return { ok: true }
  })

  fastify.post('/notes/images', async (request, reply) => {
    const user = requireUser(request, reply)
    if (!user) return reply
    const parts = request.parts()
    for await (const part of parts) {
      if (part.type !== 'file') continue
      const chunks: Buffer[] = []
      for await (const chunk of part.file) chunks.push(chunk)
      if (part.file.truncated) {
        return reply.code(400).send({ error: 'FILE_TOO_LARGE', message: '图片太大' })
      }
      try {
        const image = await saveNoteImage({ buffer: Buffer.concat(chunks), originalName: part.filename || 'note-image.png' })
        return reply.code(201).send({ image })
      } catch {
        return reply.code(400).send({ error: 'INVALID_NOTE_IMAGE', message: '只支持 png、jpg、webp、gif 图片' })
      }
    }
    return reply.code(400).send({ error: 'NO_FILE', message: '没有找到图片文件' })
  })
}
