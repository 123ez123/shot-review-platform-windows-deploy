import type { FastifyInstance } from 'fastify'
import { analyzeScriptPipeline } from '../services/scriptAnalyzer.js'
import { requireRole, requireUser } from '../services/authStore.js'
import {
  createProject,
  deleteProject,
  listBackups,
  listDeletedProjects,
  listProjects,
  readProject,
  readProjectDetail,
  regenerateDirtyPrompts,
  replaceShots,
  restoreBackup,
  restoreDeletedProject,
  writeProject,
} from '../services/fileStore.js'
import { buildPromptGrids, findPromptGridSource, polishPromptGrid } from '../services/promptGridBuilder.js'
import { listAuditEvents, recordAuditEvent } from '../services/auditLog.js'

export async function projectsRoutes(fastify: FastifyInstance) {
  fastify.get('/projects', async (request, reply) => {
    if (!requireUser(request, reply)) return reply
    return listProjects()
  })

  fastify.post<{ Body: { title?: string } }>('/projects', async (request, reply) => {
    if (!requireRole(request, reply, ['admin'])) return reply
    const title = request.body.title?.trim()
    if (!title) return reply.code(400).send({ error: 'INVALID_INPUT', message: '项目名称不能为空' })
    return reply.code(201).send(await createProject(title))
  })

  fastify.get('/projects/trash', async (request, reply) => {
    if (!requireRole(request, reply, ['admin'])) return reply
    return listDeletedProjects()
  })

  fastify.post<{ Params: { trashId: string } }>('/projects/trash/:trashId/restore', async (request, reply) => {
    if (!requireRole(request, reply, ['admin'])) return reply
    try {
      return await restoreDeletedProject(request.params.trashId)
    } catch (err) {
      const message = err instanceof Error && err.message === 'PROJECT_ALREADY_EXISTS'
        ? '同 ID 项目已经存在，无法恢复'
        : '回收站项目不存在'
      return reply.code(404).send({ error: 'RESTORE_DELETED_PROJECT_FAILED', message })
    }
  })

  fastify.get<{ Params: { id: string } }>('/projects/:id', async (request, reply) => {
    if (!requireUser(request, reply)) return reply
    try {
      return await readProjectDetail(request.params.id)
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  fastify.get<{ Params: { id: string }; Querystring: { limit?: string } }>('/projects/:id/activity', async (request, reply) => {
    if (!requireUser(request, reply)) return reply
    const limit = Number(request.query.limit)
    return { events: await listAuditEvents({ project_id: request.params.id, limit: Number.isFinite(limit) ? limit : 20 }) }
  })

  fastify.get<{ Params: { id: string } }>('/projects/:id/prompt-grids', async (request, reply) => {
    if (!requireUser(request, reply)) return reply
    try {
      const detail = await readProjectDetail(request.params.id)
      return buildPromptGrids(detail.shots, detail.worldview, detail.prompt_grid_prompts)
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  fastify.post<{ Params: { id: string; gridId: string } }>(
    '/projects/:id/prompt-grids/:gridId/polish',
    async (request, reply) => {
      if (!requireRole(request, reply, ['admin', 'director'])) return reply
      try {
        const detail = await readProjectDetail(request.params.id)
        const source = findPromptGridSource(detail.shots, request.params.gridId, detail.worldview)
        if (!source) return reply.code(404).send({ error: 'NOT_FOUND', message: '多宫格不存在' })
        const prompt = await polishPromptGrid({ ...source, worldview: detail.worldview })
        const project = await readProject(request.params.id)
        const timestamp = new Date().toISOString()
        project.prompt_grid_prompts = {
          ...(project.prompt_grid_prompts ?? {}),
          [source.grid.grid_id]: { prompt, updated_at: timestamp },
        }
        project.updated_at = timestamp
        await writeProject(project)
        return { prompt }
      } catch (err) {
        const message = err instanceof Error ? err.message : '润色失败'
        return reply.code(500).send({ error: 'POLISH_FAILED', message })
      }
    }
  )

  fastify.post<{ Params: { id: string } }>(
    '/projects/:id/prompts/regenerate-dirty',
    async (request, reply) => {
      if (!requireRole(request, reply, ['admin', 'director', 'artist', 'asset_artist'])) return reply
      try {
        return await regenerateDirtyPrompts(request.params.id)
      } catch (err) {
        const message = err instanceof Error ? err.message : '更新提示词失败'
        return reply.code(500).send({ error: 'PROMPT_REGENERATE_FAILED', message })
      }
    }
  )

  fastify.get<{ Params: { id: string } }>('/projects/:id/backups', async (request, reply) => {
    if (!requireRole(request, reply, ['admin'])) return reply
    try {
      return await listBackups(request.params.id)
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  fastify.post<{ Params: { id: string; backupId: string } }>(
    '/projects/:id/backups/:backupId/restore',
    async (request, reply) => {
      const user = requireRole(request, reply, ['admin'])
      if (!user) return reply
      try {
        const detail = await restoreBackup(request.params.id, request.params.backupId)
        await recordAuditEvent({ user, project_id: request.params.id, action: 'restore', target_type: 'backup', target_id: request.params.backupId, summary: '恢复项目备份' })
        return detail
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '备份不存在或已损坏' })
      }
    }
  )

  fastify.delete<{ Params: { id: string } }>('/projects/:id', async (request, reply) => {
    if (!requireRole(request, reply, ['admin'])) return reply
    try {
      await deleteProject(request.params.id)
      return reply.code(204).send()
    } catch {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
    }
  })

  fastify.patch<{ Params: { id: string }; Body: { script?: string; title?: string; worldview?: string } }>(
    '/projects/:id/script',
    async (request, reply) => {
      const user = requireRole(request, reply, ['admin'])
      if (!user) return reply
      try {
        const project = await readProject(request.params.id)
        if (request.body.title !== undefined) project.title = request.body.title.trim() || project.title
        if (request.body.script !== undefined) project.script = request.body.script
        if (request.body.worldview !== undefined) project.worldview = request.body.worldview
        project.updated_at = new Date().toISOString()
        await writeProject(project)
        await recordAuditEvent({ user, project_id: request.params.id, action: 'update', target_type: 'script', target_id: request.params.id, summary: '保存剧本/世界观' })
        return await readProjectDetail(request.params.id)
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
      }
    }
  )

  fastify.patch<{ Params: { id: string }; Body: { custom_columns?: Array<{ id: string; title: string; after_column: string; created_at: string }> } }>(
    '/projects/:id/custom-columns',
    async (request, reply) => {
      if (!requireRole(request, reply, ['admin', 'director'])) return reply
      if (!Array.isArray(request.body.custom_columns)) {
        return reply.code(400).send({ error: 'INVALID_INPUT', message: 'custom_columns 必须是数组' })
      }
      try {
        const project = await readProject(request.params.id)
        project.custom_columns = request.body.custom_columns
          .map((column) => ({
            id: String(column.id || '').trim(),
            title: String(column.title || '').trim(),
            after_column: String(column.after_column || '').trim(),
            created_at: String(column.created_at || new Date().toISOString()),
          }))
          .filter((column) => /^[A-Za-z0-9_-]+$/.test(column.id) && column.title)
        project.updated_at = new Date().toISOString()
        await writeProject(project)
        return await readProjectDetail(request.params.id)
      } catch {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '项目不存在' })
      }
    }
  )

  // 四阶段流水线接口（返回 review + beats 元数据）
  fastify.post<{ Params: { id: string }; Body: { script?: string; worldview?: string } }>(
    '/projects/:id/analyze-script',
    async (request, reply) => {
      const user = requireRole(request, reply, ['admin'])
      if (!user) return reply
      const script = request.body.script?.trim()
      if (!script) return reply.code(400).send({ error: 'INVALID_INPUT', message: '剧本不能为空' })
      try {
        const project = await readProject(request.params.id)
        project.script = script
        if (request.body.worldview !== undefined) {
          project.worldview = request.body.worldview
        }
        project.updated_at = new Date().toISOString()
        await writeProject(project)

        const { shots, review, beats } = await analyzeScriptPipeline(script, project.worldview)

        await replaceShots(
          request.params.id,
          shots.map((shot) => ({
            shot_code: shot.shot_code,
            scene: shot.scene,
            script_text: shot.script_text,
            description: shot.description,
            prompt: shot.prompt,
            asset_mentions: shot.asset_mentions,
            shot_type: shot.shot_type,
            camera_angle: shot.camera_angle,
            emotion_tag: shot.emotion_tag,
            comedy_amplify: shot.comedy_amplify,
            beat_id: shot.beat_id,
            tier: shot.tier,
          }))
        )

        const detail = await readProjectDetail(request.params.id)
        await recordAuditEvent({ user, project_id: request.params.id, action: 'analyze', target_type: 'script', target_id: request.params.id, summary: `拆分剧本生成 ${detail.shots.length} 个镜头` })
        return {
          ...detail,
          review_result: review ?? undefined,
          beats: beats?.beats ?? undefined,
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '拆分失败'
        return reply.code(500).send({ error: 'ANALYZE_FAILED', message })
      }
    }
  )

  // SSE 流式进度端点：POST /projects/:id/analyze-script-stream
  fastify.post<{ Params: { id: string }; Body: { script?: string; worldview?: string } }>(
    '/projects/:id/analyze-script-stream',
    async (request, reply) => {
      const user = requireRole(request, reply, ['admin'])
      if (!user) return reply

      const script = request.body.script?.trim()
      if (!script) return reply.code(400).send({ error: 'INVALID_INPUT', message: '剧本不能为空' })

      // 切换到 SSE 模式
      const raw = reply.raw
      raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      raw.flushHeaders?.()
      raw.socket?.setTimeout(0)

      let aborted = false
      const ABORT_ERROR = Symbol('SSE_ABORT')

      const onClose = () => { aborted = true }
      raw.on('close', onClose)

      const send = (type: string, data: unknown) => {
        if (aborted) return
        raw.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`)
      }
      // 长剧本拆分会连续等待模型几十秒。心跳不展示业务进度，只负责告诉浏览器“服务还活着”。
      const heartbeatTimer = setInterval(() => {
        send('heartbeat', { message: '仍在处理，请保持页面打开。' })
      }, 15_000)

      try {
        const project = await readProject(request.params.id)
        project.script = script
        // 如果用户传了世界观，同时保存到项目中
        if (request.body.worldview !== undefined) {
          project.worldview = request.body.worldview
        }
        project.updated_at = new Date().toISOString()
        await writeProject(project)

        const { shots, review, beats } = await analyzeScriptPipeline(script, project.worldview, (phase, detail) => {
          if (aborted) throw ABORT_ERROR as unknown as Error
          send('progress', { phase, detail })
        })

        await replaceShots(
          request.params.id,
          shots.map((shot) => ({
            shot_code: shot.shot_code,
            scene: shot.scene,
            script_text: shot.script_text,
            description: shot.description,
            prompt: shot.prompt,
            asset_mentions: shot.asset_mentions,
            shot_type: shot.shot_type,
            camera_angle: shot.camera_angle,
            emotion_tag: shot.emotion_tag,
            comedy_amplify: shot.comedy_amplify,
            beat_id: shot.beat_id,
            tier: shot.tier,
          }))
        )

        const detailResult = await readProjectDetail(request.params.id)
        await recordAuditEvent({ user, project_id: request.params.id, action: 'analyze', target_type: 'script', target_id: request.params.id, summary: `拆分剧本生成 ${detailResult.shots.length} 个镜头` })
        send('done', {
          ...detailResult,
          review_result: review ?? undefined,
          beats: beats?.beats ?? undefined,
        })
      } catch (err) {
        if ((err as unknown) === ABORT_ERROR) return
        const message = err instanceof Error ? err.message : '拆分失败'
        send('error', { message })
      } finally {
        clearInterval(heartbeatTimer)
        raw.off('close', onClose)
        raw.end()
      }
    }
  )
}
