import fs from 'fs/promises'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import type { GlobalAssetCategory, GlobalAssetItem, User } from '../types.js'

type AssetIndex = {
  version: number
  updated_at: string
  items: GlobalAssetItem[]
}

type XkmAssetName = {
  name: string
  originalName?: string
  description?: string
}

const imageExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const audioExts = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'])
const allowedCategories: GlobalAssetCategory[] = ['character', 'scene', 'prop', 'reference', 'ratio', 'audio']
let writeQueue = Promise.resolve()
const execFileAsync = promisify(execFile)

function nowIso() {
  return new Date().toISOString()
}

function libraryRoot() {
  return path.join(config.assetsDir, 'global-library')
}

function filesRoot() {
  return path.join(libraryRoot(), 'files')
}

function thumbsRoot() {
  return path.join(libraryRoot(), 'thumbs')
}

function indexFile() {
  return path.join(libraryRoot(), 'index.json')
}

function safeName(value: string, fallback = 'asset') {
  const cleaned = value.replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '')
  return cleaned.slice(0, 90) || fallback
}

function safeId(value: string, label: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error(`INVALID_${label}`)
  return value
}

function normalizeCategory(value: unknown, fallback: GlobalAssetCategory = 'reference'): GlobalAssetCategory {
  return allowedCategories.includes(value as GlobalAssetCategory) ? value as GlobalAssetCategory : fallback
}

function mimeFromExt(filename: string) {
  const ext = path.extname(filename).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.gif') return 'image/gif'
  if (ext === '.mp3') return 'audio/mpeg'
  if (ext === '.wav') return 'audio/wav'
  if (ext === '.m4a') return 'audio/mp4'
  if (ext === '.aac') return 'audio/aac'
  if (ext === '.ogg') return 'audio/ogg'
  if (ext === '.flac') return 'audio/flac'
  return 'image/png'
}

function mediaTypeFromName(filename: string): GlobalAssetItem['media_type'] | null {
  const ext = path.extname(filename).toLowerCase()
  if (imageExts.has(ext)) return 'image'
  if (audioExts.has(ext)) return 'audio'
  return null
}

function categoryFromLegacy(value: unknown, filename = ''): GlobalAssetCategory {
  const lower = filename.toLowerCase()
  if (/比例|三视图|ratio|scale/.test(lower)) return 'ratio'
  if (value === 'character') return 'character'
  if (value === 'scene') return 'scene'
  if (value === 'prop') return 'prop'
  if (value === 'audio') return 'audio'
  return 'reference'
}

function stripExt(value: string) {
  return value ? path.basename(value, path.extname(value)) : ''
}

function isCodeLikeName(value: string) {
  return /^(file|upload|ref|asset|var|char|scene|prop)_/i.test(stripExt(value))
}

function pickXkmDisplayName(...values: Array<unknown>) {
  const candidates = values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => stripExt(value).trim())
    .filter(Boolean)
  return candidates.find((value) => !isCodeLikeName(value)) || candidates[0] || ''
}

function normalizeXkmPath(value: string) {
  return value.replace(/\\/g, '/')
}

function xkmManagedKeyFromPath(value: string) {
  const normalized = normalizeXkmPath(value)
  const match = normalized.match(/assets\/_managed\/[^/]+\/([^/]+)\/([^/]+)$/)
  return match ? `${match[1]}/${match[2]}` : ''
}

function mediaUrl(item: Pick<GlobalAssetItem, 'id' | 'filename'>) {
  return `/media/assets/library/${encodeURIComponent(item.id)}/${encodeURIComponent(item.filename)}`
}

function thumbnailUrl(item: Pick<GlobalAssetItem, 'id' | 'thumbnail_filename'>) {
  return item.thumbnail_filename
    ? `/media/assets/library/${encodeURIComponent(item.id)}/thumb/${encodeURIComponent(item.thumbnail_filename)}`
    : undefined
}

function atomicWriteJson(filePath: string, value: unknown) {
  return fs.mkdir(path.dirname(filePath), { recursive: true }).then(async () => {
    const tmpPath = `${filePath}.${nanoid(6)}.tmp`
    await fs.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    await fs.rename(tmpPath, filePath)
  })
}

async function readIndex(): Promise<AssetIndex> {
  await fs.mkdir(filesRoot(), { recursive: true })
  await fs.mkdir(thumbsRoot(), { recursive: true })
  try {
    const raw = JSON.parse(await fs.readFile(indexFile(), 'utf8')) as AssetIndex
    return {
      version: raw.version || 1,
      updated_at: raw.updated_at || nowIso(),
      items: Array.isArray(raw.items) ? raw.items.map((item) => ({
        ...item,
        url: mediaUrl(item),
        thumbnail_url: thumbnailUrl(item),
      })) : [],
    }
  } catch {
    return { version: 1, updated_at: nowIso(), items: [] }
  }
}

async function writeIndex(index: AssetIndex) {
  await atomicWriteJson(indexFile(), {
    ...index,
    updated_at: nowIso(),
    items: index.items.map((item) => ({ ...item, url: mediaUrl(item), thumbnail_url: thumbnailUrl(item) })),
  })
}

function enqueueWrite<T>(task: () => Promise<T>) {
  const run = writeQueue.then(task, task)
  // 中文说明：上传/删除会同时改同一个 index.json。这里让写操作排队，避免局域网多人同时上传时后写覆盖先写。
  writeQueue = run.then(() => undefined, () => undefined)
  return run
}

function parseTags(value?: string | string[]) {
  if (Array.isArray(value)) return value.map((item) => item.trim()).filter(Boolean)
  return (value ?? '').split(/[,\n，、]/).map((item) => item.trim()).filter(Boolean)
}

function filterItems(items: GlobalAssetItem[], input: { category?: string; q?: string }) {
  const category = input.category ? normalizeCategory(input.category, 'reference') : undefined
  const q = input.q?.trim().toLowerCase()
  return items
    .filter((item) => !item.deleted_at)
    .filter((item) => !category || item.category === category)
    .filter((item) => {
      if (!q) return true
      return [
        item.name,
        item.description,
        item.original_name,
        item.uploaded_by,
        item.category,
        ...item.tags,
      ].some((value) => value.toLowerCase().includes(q))
    })
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

async function statIfExists(filePath: string) {
  try {
    return await fs.stat(filePath)
  } catch {
    return null
  }
}

async function createItemFromBuffer(input: {
  buffer: Buffer
  originalName: string
  category: GlobalAssetCategory
  name?: string
  description?: string
  tags?: string[]
  uploadedBy: string
  uploadedById?: string
  source?: string
  sourcePath?: string
}) {
  const mediaType = input.category === 'audio' ? 'audio' : mediaTypeFromName(input.originalName)
  if (!mediaType || (input.category === 'audio' && mediaType !== 'audio')) throw new Error('INVALID_ASSET_FILE')
  if (input.category !== 'audio' && mediaType !== 'image') throw new Error('INVALID_ASSET_FILE')

  const ext = path.extname(input.originalName).toLowerCase() || (mediaType === 'audio' ? '.mp3' : '.png')
  const id = `asset_${nanoid(12)}`
  const base = safeName(path.basename(input.originalName, ext), 'asset')
  const filename = `${id}_${base}${ext}`
  const targetDir = path.join(filesRoot(), input.category)
  await fs.mkdir(targetDir, { recursive: true })
  const filePath = path.join(targetDir, filename)
  await fs.writeFile(filePath, input.buffer)
  const thumbnailFilename = mediaType === 'image' ? await createThumbnail(filePath, id) : undefined
  const timestamp = nowIso()
  const item: GlobalAssetItem = {
    id,
    category: input.category,
    name: input.name?.trim() || path.basename(input.originalName, ext) || '未命名资产',
    description: input.description?.trim() ?? '',
    tags: input.tags ?? [],
    original_name: input.originalName,
    filename,
    mime_type: mimeFromExt(filename),
    media_type: mediaType,
    size: input.buffer.length,
    url: mediaUrl({ id, filename }),
    thumbnail_url: thumbnailUrl({ id, thumbnail_filename: thumbnailFilename }),
    thumbnail_filename: thumbnailFilename,
    uploaded_by: input.uploadedBy,
    uploaded_by_id: input.uploadedById,
    uploaded_at: timestamp,
    updated_at: timestamp,
    source: input.source,
    source_path: input.sourcePath,
  }
  return item
}

export async function ensureGlobalAssetLibrary() {
  await fs.mkdir(filesRoot(), { recursive: true })
  await fs.mkdir(thumbsRoot(), { recursive: true })
  await ensureMissingThumbnails()
}

export async function listGlobalAssets(input: { category?: string; q?: string } = {}) {
  const index = await readIndex()
  return filterItems(index.items, input)
}

export async function saveGlobalAsset(input: {
  buffer: Buffer
  originalName: string
  category?: string
  name?: string
  description?: string
  tags?: string | string[]
  user: User
}) {
  return enqueueWrite(async () => {
    const category = normalizeCategory(input.category, mediaTypeFromName(input.originalName) === 'audio' ? 'audio' : 'reference')
    const item = await createItemFromBuffer({
      buffer: input.buffer,
      originalName: input.originalName,
      category,
      name: input.name,
      description: input.description,
      tags: parseTags(input.tags),
      uploadedBy: input.user.name,
      uploadedById: input.user.id,
    })
    const index = await readIndex()
    index.items.unshift(item)
    await writeIndex(index)
    return item
  })
}

export async function updateGlobalAsset(assetId: string, patch: {
  category?: string
  name?: string
  description?: string
  tags?: string | string[]
}) {
  return enqueueWrite(async () => {
    const index = await readIndex()
    const idx = index.items.findIndex((item) => item.id === assetId)
    if (idx < 0) return null
    const current = index.items[idx]
    const category = patch.category ? normalizeCategory(patch.category, current.category) : current.category
    if (current.media_type === 'audio' && category !== 'audio') throw new Error('AUDIO_CATEGORY_REQUIRED')
    if (current.media_type === 'image' && category === 'audio') throw new Error('IMAGE_CATEGORY_REQUIRED')
    index.items[idx] = {
      ...current,
      category,
      name: patch.name?.trim() || current.name,
      description: patch.description === undefined ? current.description : patch.description.trim(),
      tags: patch.tags === undefined ? current.tags : parseTags(patch.tags),
      updated_at: nowIso(),
    }
    await writeIndex(index)
    return index.items[idx]
  })
}

export async function deleteGlobalAsset(assetId: string) {
  return enqueueWrite(async () => {
    const index = await readIndex()
    const idx = index.items.findIndex((item) => item.id === assetId && !item.deleted_at)
    if (idx < 0) return null
    const target = {
      ...index.items[idx],
      deleted_at: nowIso(),
      updated_at: nowIso(),
    }
    index.items[idx] = target
    await writeIndex(index)
    return target
  })
}

export async function resolveGlobalAssetPath(assetId: string, filename: string) {
  safeId(assetId, 'ASSET_ID')
  const safeFile = path.basename(filename)
  const index = await readIndex()
  const item = index.items.find((candidate) => !candidate.deleted_at && candidate.id === assetId && candidate.filename === safeFile)
  if (!item) throw new Error('ASSET_NOT_FOUND')
  const filePath = path.join(filesRoot(), item.category, safeFile)
  await fs.access(filePath)
  return { item, filePath }
}

export async function resolveGlobalAssetThumbnailPath(assetId: string, filename: string) {
  safeId(assetId, 'ASSET_ID')
  const safeFile = path.basename(filename)
  const index = await readIndex()
  const item = index.items.find((candidate) => !candidate.deleted_at && candidate.id === assetId && candidate.thumbnail_filename === safeFile)
  if (!item) throw new Error('ASSET_THUMB_NOT_FOUND')
  const filePath = path.join(thumbsRoot(), safeFile)
  await fs.access(filePath)
  return { item, filePath }
}

async function createThumbnail(filePath: string, assetId: string) {
  try {
    const target = `${assetId}_thumb.jpg`
    const targetPath = path.join(thumbsRoot(), target)
    await fs.mkdir(thumbsRoot(), { recursive: true })
    // 中文说明：列表只需要轻量预览图。用 macOS 自带 sips 生成 640px 缩略图，避免资产库一次加载几十张原图。
    await execFileAsync('sips', ['-Z', '640', filePath, '--out', targetPath])
    return target
  } catch {
    return undefined
  }
}

async function ensureMissingThumbnails() {
  await enqueueWrite(async () => {
    const index = await readIndex()
    let changed = false
    for (const item of index.items) {
      if (item.media_type !== 'image' || item.thumbnail_filename) continue
      const originalPath = path.join(filesRoot(), item.category, item.filename)
      const thumb = await createThumbnail(originalPath, item.id)
      if (thumb) {
        item.thumbnail_filename = thumb
        item.thumbnail_url = thumbnailUrl(item)
        changed = true
      }
    }
    if (changed) await writeIndex(index)
  })
}

async function importFile(input: {
  sourcePath: string
  category: GlobalAssetCategory
  name: string
  originalName?: string
  user: User
}) {
  const stat = await statIfExists(input.sourcePath)
  if (!stat?.isFile()) return null
  const buffer = await fs.readFile(input.sourcePath)
  return createItemFromBuffer({
    buffer,
    originalName: input.originalName || path.basename(input.sourcePath),
    category: input.category,
    name: input.name,
    tags: ['xkm导入'],
    uploadedBy: input.user.name,
    uploadedById: input.user.id,
    source: 'xkm',
    sourcePath: input.sourcePath,
  })
}

async function readJsonArray(filePath: string) {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

async function readJsonObject(filePath: string) {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

async function loadXkmLegacyNameMap(xkmRoot: string) {
  const map = new Map<string, XkmAssetName>()
  const data = await readJsonObject(path.join(xkmRoot, 'assets/_global/entities.json'))

  const addAssetIds = (assetIds: unknown, name: unknown, description: unknown) => {
    if (!Array.isArray(assetIds) || typeof name !== 'string') return
    for (const assetId of assetIds) {
      if (typeof assetId === 'string') {
        map.set(assetId, {
          name,
          description: typeof description === 'string' ? description : undefined,
        })
      }
    }
  }

  for (const group of ['characters', 'scenes', 'props']) {
    const entities = data[group]
    if (!Array.isArray(entities)) continue
    for (const entity of entities) {
      if (!entity || typeof entity !== 'object') continue
      const item = entity as Record<string, unknown>
      addAssetIds(item.asset_ids, item.name, item.description)
      const variants = item.variants
      if (!Array.isArray(variants)) continue
      for (const variant of variants) {
        if (!variant || typeof variant !== 'object') continue
        const variantItem = variant as Record<string, unknown>
        addAssetIds(variantItem.asset_ids, variantItem.name || item.name, variantItem.description || item.description)
      }
    }
  }
  return map
}

async function loadXkmManagedNameMap(xkmRoot: string) {
  const map = new Map<string, XkmAssetName>()
  const backupsDir = path.join(xkmRoot, 'projects/.backups')
  let backupNames: string[] = []
  try {
    backupNames = await fs.readdir(backupsDir)
  } catch {
    return map
  }

  // xkm 的中文名存在资产数据库里，不在图片文件名里；这里从最新备份库读取映射。
  const dbPaths = backupNames
    .sort((a, b) => b.localeCompare(a))
    .map((backupName) => path.join(backupsDir, backupName, 'auth/storyboard-auth.sqlite'))

  for (const dbPath of dbPaths) {
    const exists = await statIfExists(dbPath)
    if (!exists?.isFile()) continue
    try {
      const { stdout } = await execFileAsync('sqlite3', ['-json', dbPath, `
        select e.id as entity_id,
               e.display_name as entity_name,
               e.description as entity_description,
               f.file_path,
               f.original_name,
               f.display_name as file_name
        from asset_entities e
        left join asset_files f on f.entity_id = e.id
      `], { maxBuffer: 1024 * 1024 * 8 })
      const rows = JSON.parse(stdout || '[]') as Array<Record<string, unknown>>
      for (const row of rows) {
        const filePath = typeof row.file_path === 'string' ? row.file_path : ''
        const key = filePath ? xkmManagedKeyFromPath(filePath) : ''
        if (!key) continue
        const name = pickXkmDisplayName(row.file_name, row.original_name, row.entity_name)
        if (!name) continue
        map.set(key, {
          name,
          originalName: typeof row.original_name === 'string' ? row.original_name : undefined,
          description: typeof row.entity_description === 'string' ? row.entity_description : undefined,
        })
      }
      if (map.size > 0) return map
    } catch {
      continue
    }
  }
  return map
}

export async function importXkmAssets(input: { root?: string; user: User }) {
  const xkmRoot = input.root || '/Users/ez/Downloads/xkm'
  return enqueueWrite(async () => {
    const index = await readIndex()
    const existingKeys = new Set(index.items.map((item) => `${item.source_path || ''}|${item.original_name}|${item.size}`))
    const candidates: Array<{ sourcePath: string; category: GlobalAssetCategory; name: string; originalName?: string }> = []
    const legacyNameMap = await loadXkmLegacyNameMap(xkmRoot)
    const managedNameMap = await loadXkmManagedNameMap(xkmRoot)

    const legacyRefs = await readJsonArray(path.join(xkmRoot, 'assets/_global/references/index.json'))
    for (const ref of legacyRefs) {
      const filename = typeof ref.filename === 'string' ? ref.filename : ''
      if (!filename) continue
      const assetId = path.basename(filename, path.extname(filename))
      const xkmName = legacyNameMap.get(assetId)
      candidates.push({
        sourcePath: path.join(xkmRoot, 'assets/_global/references', filename),
        category: categoryFromLegacy(ref.type, filename),
        name: xkmName?.name || pickXkmDisplayName(ref.name, ref.entity_id, filename),
        originalName: filename,
      })
    }

    for (const category of ['character', 'scene', 'prop', 'audio'] as const) {
      const dir = path.join(xkmRoot, 'assets/_managed', category)
      let entityDirs: string[] = []
      try {
        entityDirs = (await fs.readdir(dir, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
      } catch {
        entityDirs = []
      }
      for (const entityDir of entityDirs) {
        const fullDir = path.join(dir, entityDir)
        const files = await fs.readdir(fullDir).catch(() => [])
        for (const file of files) {
          const sourcePath = path.join(fullDir, file)
          const mediaType = mediaTypeFromName(file)
          if (!mediaType) continue
          const xkmName = managedNameMap.get(`${entityDir}/${file}`)
          candidates.push({
            sourcePath,
            category: categoryFromLegacy(category, file),
            name: xkmName?.name || pickXkmDisplayName(file),
            originalName: xkmName?.originalName,
          })
        }
      }
    }

    let imported = 0
    let skipped = 0
    let failed = 0
    for (const candidate of candidates) {
      try {
        const stat = await statIfExists(candidate.sourcePath)
        if (!stat?.isFile()) {
          skipped += 1
          continue
        }
        const key = `${candidate.sourcePath}|${path.basename(candidate.sourcePath)}|${stat.size}`
        if (existingKeys.has(key)) {
          skipped += 1
          continue
        }
        const item = await importFile({ ...candidate, user: input.user })
        if (!item) {
          skipped += 1
          continue
        }
        index.items.unshift(item)
        existingKeys.add(`${candidate.sourcePath}|${item.original_name}|${item.size}`)
        imported += 1
      } catch {
        failed += 1
      }
    }
    await writeIndex(index)
    return { total: candidates.length, imported, skipped, failed }
  })
}
