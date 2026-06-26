import type { FastifyInstance } from 'fastify'
import {
  createUser,
  currentUser,
  listUsers,
  login,
  logout,
  requireRole,
  updateUser,
} from '../services/authStore.js'
import type { UserRole } from '../types.js'

const allowedRoles: UserRole[] = ['admin', 'director', 'artist', 'asset_artist', 'producer', 'boss']

function normalizeRole(value: unknown): UserRole | undefined {
  return allowedRoles.includes(value as UserRole) ? value as UserRole : undefined
}

export async function authRoutes(fastify: FastifyInstance) {
  fastify.post<{ Body: { username?: string; password?: string } }>('/auth/login', async (request, reply) => {
    const result = login(request.body.username ?? '', request.body.password ?? '')
    if (!result) {
      return reply.code(401).send({ error: 'INVALID_LOGIN', message: '用户名或密码不正确' })
    }
    return result
  })

  fastify.get('/auth/me', async (request, reply) => {
    const user = currentUser(request)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return { user }
  })

  fastify.post('/auth/logout', async (request) => {
    const header = request.headers.authorization
    const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : undefined
    logout(token)
    return { ok: true }
  })

  fastify.get('/users', async (request, reply) => {
    const admin = requireRole(request, reply, ['admin'])
    if (!admin) return reply
    return { users: listUsers() }
  })

  fastify.post<{ Body: {
    username?: string
    name?: string
    password?: string
    role?: string
    active?: boolean
    can_view_system_prompts?: boolean
    can_edit_system_prompts?: boolean
  } }>('/users', async (request, reply) => {
    const admin = requireRole(request, reply, ['admin'])
    if (!admin) return reply
    const username = request.body.username?.trim()
    const name = request.body.name?.trim()
    const password = request.body.password ?? ''
    const role = normalizeRole(request.body.role)
    if (!username || !name || !password || !role) {
      return reply.code(400).send({ error: 'INVALID_USER', message: '姓名、账号、密码和角色都必须填写' })
    }
    try {
      return {
        user: createUser({
          username,
          name,
          password,
          role,
          active: request.body.active,
          can_view_system_prompts: request.body.can_view_system_prompts,
          can_edit_system_prompts: request.body.can_edit_system_prompts,
        }),
      }
    } catch (err) {
      const message = err instanceof Error && err.message.includes('UNIQUE') ? '账号已存在' : '创建用户失败'
      return reply.code(400).send({ error: 'CREATE_USER_FAILED', message })
    }
  })

  fastify.patch<{ Params: { id: string }; Body: {
    username?: string
    name?: string
    password?: string
    role?: string
    active?: boolean
    can_view_system_prompts?: boolean
    can_edit_system_prompts?: boolean
  } }>('/users/:id', async (request, reply) => {
    const admin = requireRole(request, reply, ['admin'])
    if (!admin) return reply
    if (admin.id === request.params.id && request.body.active === false) {
      return reply.code(400).send({ error: 'CANNOT_DISABLE_SELF', message: '不能停用当前登录的管理员账号' })
    }
    const role = request.body.role === undefined ? undefined : normalizeRole(request.body.role)
    if (request.body.role !== undefined && !role) {
      return reply.code(400).send({ error: 'INVALID_ROLE', message: '角色不正确' })
    }
    try {
      const user = updateUser(request.params.id, {
        username: request.body.username,
        name: request.body.name,
        password: request.body.password || undefined,
        role,
        active: request.body.active,
        can_view_system_prompts: request.body.can_view_system_prompts,
        can_edit_system_prompts: request.body.can_edit_system_prompts,
      })
      if (!user) return reply.code(404).send({ error: 'USER_NOT_FOUND', message: '用户不存在' })
      return { user }
    } catch (err) {
      const message = err instanceof Error && err.message.includes('UNIQUE') ? '账号已存在' : '更新用户失败'
      return reply.code(400).send({ error: 'UPDATE_USER_FAILED', message })
    }
  })
}
