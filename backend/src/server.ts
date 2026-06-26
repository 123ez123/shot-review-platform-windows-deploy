import Fastify from 'fastify'
import cors from '@fastify/cors'
import multipart from '@fastify/multipart'
import { config } from './config.js'
import { ensureDataDirs } from './services/fileStore.js'
import { authRoutes } from './routes/auth.js'
import { projectsRoutes } from './routes/projects.js'
import { shotsRoutes } from './routes/shots.js'
import { uploadsRoutes } from './routes/uploads.js'
import { mediaRoutes } from './routes/media.js'
import { settingsRoutes } from './routes/settings.js'
import { globalAssetsRoutes } from './routes/globalAssets.js'
import { notesRoutes } from './routes/notes.js'
import { adminSystemRoutes } from './routes/adminSystem.js'
import { ensureGlobalAssetLibrary } from './services/globalAssetLibrary.js'
import { ensureNoteLibrary } from './services/noteLibrary.js'
import { initializeAuthStore } from './services/authStore.js'

const fastify = Fastify({
  logger: {
    transport: {
      target: 'pino-pretty',
      options: { translateTime: 'SYS:standard', ignore: 'pid,hostname' },
    },
  },
})

// ---- 登录限流 ----
const loginRateMap = new Map<string, { count: number; resetAt: number }>()

fastify.addHook('onRequest', async (request, reply) => {
  if (request.url === '/api/auth/login' && request.method === 'POST') {
    const ip = request.ip
    const now = Date.now()
    const entry = loginRateMap.get(ip)
    if (entry && now < entry.resetAt) {
      if (entry.count >= 10) {
        return reply.code(429).send({ error: 'RATE_LIMITED', message: '请求太频繁，请稍后再试' })
      }
      entry.count++
    } else {
      loginRateMap.set(ip, { count: 1, resetAt: now + 60_000 })
    }
  }
})

await ensureDataDirs()
initializeAuthStore()
await ensureGlobalAssetLibrary()
await ensureNoteLibrary()

await fastify.register(cors, {
  origin: true,
  credentials: true,
})
await fastify.register(multipart, {
  limits: { fileSize: config.uploadMaxBytes },
})

fastify.get('/health', async () => ({ ok: true }))

await fastify.register(authRoutes, { prefix: '/api' })
await fastify.register(projectsRoutes, { prefix: '/api' })
await fastify.register(shotsRoutes, { prefix: '/api' })
await fastify.register(uploadsRoutes, { prefix: '/api' })
await fastify.register(settingsRoutes, { prefix: '/api' })
await fastify.register(globalAssetsRoutes, { prefix: '/api' })
await fastify.register(notesRoutes, { prefix: '/api' })
await fastify.register(adminSystemRoutes, { prefix: '/api' })
await fastify.register(mediaRoutes)

const start = async () => {
  try {
    await fastify.listen({ port: config.port, host: config.host })
  } catch (err) {
    fastify.log.error(err)
    process.exit(1)
  }
}

// 优雅关闭
const shutdown = async (signal: string) => {
  fastify.log.info(`收到 ${signal}，正在关闭服务...`)
  try {
    await fastify.close()
    process.exit(0)
  } catch (err) {
    fastify.log.error(`关闭失败: ${(err as Error).message ?? err}`)
    process.exit(1)
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

// 未捕获异常
process.on('unhandledRejection', (reason) => {
  fastify.log.error(`未处理的 Promise 拒绝: ${(reason as Error).message ?? reason}`)
})

start()
