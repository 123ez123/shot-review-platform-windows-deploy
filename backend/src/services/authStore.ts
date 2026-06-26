import type { FastifyReply, FastifyRequest } from 'fastify'
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import { randomBytes, scryptSync, timingSafeEqual } from 'crypto'
import { nanoid } from 'nanoid'
import type { User, UserRole } from '../types.js'
import { config } from '../config.js'

interface UserRow {
  id: string
  username: string
  name: string
  password_hash: string
  role: UserRole
  active: 0 | 1
  can_view_system_prompts: 0 | 1
  can_edit_system_prompts: 0 | 1
  created_at: string
  updated_at: string
}

interface SessionRow {
  token: string
  user_id: string
  expires_at: string
  created_at: string
}

const allowedRoles: UserRole[] = ['admin', 'director', 'artist', 'asset_artist', 'producer', 'boss']
let db: Database.Database | null = null

function nowIso() {
  return new Date().toISOString()
}

function authDbPath() {
  return path.join(config.projectsDir, '.auth', 'shot-review-auth.sqlite').replace(/\//g, path.sep)
}

function xkmImportDbPath() {
  return '/Users/ez/Downloads/xkm/projects/.backups/2026-06-17_112459__shot_assignment__b42em/auth/storyboard-auth.sqlite'
}

function publicUser(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    role: row.role,
    active: Boolean(row.active),
    can_view_system_prompts: Boolean(row.can_view_system_prompts),
    can_edit_system_prompts: Boolean(row.can_edit_system_prompts),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${hash}`
}

function verifyPassword(password: string, stored: string) {
  const [method, salt, expected] = stored.split(':')
  if (method !== 'scrypt' || !salt || !expected) return false
  const actual = scryptSync(password, salt, 64)
  const expectedBuffer = Buffer.from(expected, 'hex')
  return expectedBuffer.length === actual.length && timingSafeEqual(actual, expectedBuffer)
}

function getDb() {
  if (db) return db
  const dbPath = authDbPath()
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  migrate(db)
  importXkmUsersIfEmpty(db)
  seedFallbackAdmin(db)
  return db
}

function migrate(database: Database.Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'director', 'artist', 'asset_artist', 'producer', 'boss')),
      active INTEGER NOT NULL DEFAULT 1,
      can_view_system_prompts INTEGER NOT NULL DEFAULT 1,
      can_edit_system_prompts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  `)

  const columns = database.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>
  const names = new Set(columns.map((column) => column.name))
  if (!names.has('can_view_system_prompts')) {
    database.prepare('ALTER TABLE users ADD COLUMN can_view_system_prompts INTEGER NOT NULL DEFAULT 1').run()
  }
  if (!names.has('can_edit_system_prompts')) {
    database.prepare('ALTER TABLE users ADD COLUMN can_edit_system_prompts INTEGER NOT NULL DEFAULT 0').run()
    database.prepare("UPDATE users SET can_edit_system_prompts = 1 WHERE role = 'admin'").run()
  }
}

function importXkmUsersIfEmpty(database: Database.Database) {
  const count = database.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }
  if (count.count > 0) return
  const sourcePath = xkmImportDbPath()
  if (!fs.existsSync(sourcePath)) return

  const source = new Database(sourcePath, { readonly: true })
  try {
    const rows = source.prepare(`
      SELECT id, username, name, password_hash, role, active, created_at, updated_at
      FROM users
      ORDER BY created_at ASC
    `).all() as Array<Omit<UserRow, 'can_view_system_prompts' | 'can_edit_system_prompts'>>

    const insert = database.prepare(`
      INSERT INTO users (
        id, username, name, password_hash, role, active,
        can_view_system_prompts, can_edit_system_prompts, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const tx = database.transaction(() => {
      for (const row of rows) {
        if (!allowedRoles.includes(row.role)) continue
        // 中文说明：xkm 密码已经是哈希，直接复制哈希才能保留原密码可登录。
        insert.run(
          row.id,
          row.username,
          row.name,
          row.password_hash,
          row.role,
          row.active ? 1 : 0,
          1,
          row.role === 'admin' ? 1 : 0,
          row.created_at || nowIso(),
          row.updated_at || nowIso(),
        )
      }
    })
    tx()
  } finally {
    source.close()
  }
}

function seedFallbackAdmin(database: Database.Database) {
  const count = database.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }
  if (count.count > 0) return
  const timestamp = nowIso()
  database.prepare(`
    INSERT INTO users (
      id, username, name, password_hash, role, active,
      can_view_system_prompts, can_edit_system_prompts, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('user_admin', 'admin', '管理员', hashPassword('admin123'), 'admin', 1, 1, 1, timestamp, timestamp)
}

function cleanExpiredSessions() {
  getDb().prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso())
}

export function initializeAuthStore() {
  getDb()
}

export function listUsers(): User[] {
  return (getDb().prepare('SELECT * FROM users ORDER BY created_at ASC').all() as UserRow[]).map(publicUser)
}

export function login(username: string, password: string) {
  const row = getDb().prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(username.trim()) as UserRow | undefined
  if (!row || !verifyPassword(password, row.password_hash)) return null
  const token = `sess_${nanoid(32)}`
  const timestamp = nowIso()
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
  getDb().prepare('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(token, row.id, expiresAt, timestamp)
  return { token, expires_at: expiresAt, user: publicUser(row) }
}

export function logout(token?: string) {
  if (!token) return
  getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token)
}

export function getUserByToken(token?: string): User | null {
  if (config.authDevBypass) {
    const row = getDb().prepare('SELECT * FROM users WHERE username = ? AND active = 1').get('admin') as UserRow | undefined
    return row ? publicUser(row) : null
  }
  if (!token) return null
  cleanExpiredSessions()
  const row = getDb().prepare(`
    SELECT u.*
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ? AND u.active = 1
  `).get(token, nowIso()) as UserRow | undefined
  return row ? publicUser(row) : null
}

function bearerToken(request: FastifyRequest) {
  const header = request.headers.authorization
  return header?.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : undefined
}

export function currentUser(request: FastifyRequest): User | null {
  return getUserByToken(bearerToken(request))
}

export function requireUser(request: FastifyRequest, reply: FastifyReply): User | null {
  const user = currentUser(request)
  if (!user) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' })
    return null
  }
  return user
}

export function requireRole(request: FastifyRequest, reply: FastifyReply, roles: UserRole[]): User | null {
  const user = requireUser(request, reply)
  if (!user) return null
  if (!roles.includes(user.role)) {
    reply.code(403).send({ error: 'FORBIDDEN', message: '当前账号没有权限执行这个操作' })
    return null
  }
  return user
}

export function requirePromptView(request: FastifyRequest, reply: FastifyReply): User | null {
  const user = requireUser(request, reply)
  if (!user) return null
  if (!user.can_view_system_prompts && user.role !== 'admin') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '当前账号没有查看系统提示词的权限' })
    return null
  }
  return user
}

export function requirePromptEdit(request: FastifyRequest, reply: FastifyReply): User | null {
  const user = requireUser(request, reply)
  if (!user) return null
  if (!user.can_edit_system_prompts && user.role !== 'admin') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '当前账号没有修改系统提示词的权限' })
    return null
  }
  return user
}

export function createUser(input: {
  username: string
  name: string
  password: string
  role: UserRole
  active?: boolean
  can_view_system_prompts?: boolean
  can_edit_system_prompts?: boolean
}) {
  const timestamp = nowIso()
  const role = allowedRoles.includes(input.role) ? input.role : 'artist'
  const canEdit = role === 'admin' || input.can_edit_system_prompts === true
  const row: UserRow = {
    id: `user_${nanoid(10)}`,
    username: input.username.trim(),
    name: input.name.trim(),
    password_hash: hashPassword(input.password),
    role,
    active: input.active === false ? 0 : 1,
    can_view_system_prompts: input.can_view_system_prompts === false ? 0 : 1,
    can_edit_system_prompts: canEdit ? 1 : 0,
    created_at: timestamp,
    updated_at: timestamp,
  }
  getDb().prepare(`
    INSERT INTO users (
      id, username, name, password_hash, role, active,
      can_view_system_prompts, can_edit_system_prompts, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id,
    row.username,
    row.name,
    row.password_hash,
    row.role,
    row.active,
    row.can_view_system_prompts,
    row.can_edit_system_prompts,
    row.created_at,
    row.updated_at,
  )
  return publicUser(row)
}

export function updateUser(userId: string, patch: {
  username?: string
  name?: string
  password?: string
  role?: UserRole
  active?: boolean
  can_view_system_prompts?: boolean
  can_edit_system_prompts?: boolean
}) {
  const database = getDb()
  const current = database.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined
  if (!current) return null
  const role = patch.role && allowedRoles.includes(patch.role) ? patch.role : current.role
  const next: UserRow = {
    ...current,
    username: patch.username?.trim() || current.username,
    name: patch.name?.trim() || current.name,
    password_hash: patch.password ? hashPassword(patch.password) : current.password_hash,
    role,
    active: patch.active === undefined ? current.active : patch.active ? 1 : 0,
    can_view_system_prompts: patch.can_view_system_prompts === undefined ? current.can_view_system_prompts : patch.can_view_system_prompts ? 1 : 0,
    can_edit_system_prompts: role === 'admin'
      ? 1
      : patch.can_edit_system_prompts === undefined ? current.can_edit_system_prompts : patch.can_edit_system_prompts ? 1 : 0,
    updated_at: nowIso(),
  }
  database.prepare(`
    UPDATE users
    SET username = ?, name = ?, password_hash = ?, role = ?, active = ?,
        can_view_system_prompts = ?, can_edit_system_prompts = ?, updated_at = ?
    WHERE id = ?
  `).run(
    next.username,
    next.name,
    next.password_hash,
    next.role,
    next.active,
    next.can_view_system_prompts,
    next.can_edit_system_prompts,
    next.updated_at,
    next.id,
  )
  if (!next.active) database.prepare('DELETE FROM sessions WHERE user_id = ?').run(next.id)
  return publicUser(next)
}
