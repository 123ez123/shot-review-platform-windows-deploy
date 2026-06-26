import type { FastifyInstance } from 'fastify'
import { requireRole } from '../services/authStore.js'
import { readLauncherStatus, readRestartRequest, requestBackendRestart } from '../services/serviceControl.js'

export async function adminSystemRoutes(fastify: FastifyInstance) {
  fastify.get('/admin/system/status', async (request, reply) => {
    const admin = requireRole(request, reply, ['admin'])
    if (!admin) return reply
    return {
      launcher: readLauncherStatus(),
      restart_request: readRestartRequest(),
    }
  })

  fastify.post('/admin/system/restart', async (request, reply) => {
    const admin = requireRole(request, reply, ['admin'])
    if (!admin) return reply
    const result = requestBackendRestart(admin.id)
    if (!result.ok) {
      return reply.code(409).send({
        error: 'RESTART_MANAGER_REQUIRED',
        message: '当前启动方式不支持网页重启。请用项目根目录的 start.bat 启动平台后再使用这个按钮。',
        launcher: result.launcher,
      })
    }
    return reply.code(202).send({
      request: result.request,
      launcher: result.launcher,
      message: '已发送后端重启请求，启动器会在几秒内执行。',
    })
  })
}
