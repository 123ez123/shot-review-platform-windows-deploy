import fs from 'fs/promises'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)
const repoRoot = process.cwd()
const xkmRoot = process.argv[2] || '/Users/ez/Downloads/xkm'
const indexPath = path.join(repoRoot, 'assets/global-library/index.json')

function stripExt(value) {
  return value ? path.basename(value, path.extname(value)) : ''
}

function isCodeLikeName(value) {
  return /^(file|upload|ref|asset|var|char|scene|prop)_/i.test(stripExt(value))
}

function pickDisplayName(...values) {
  const candidates = values
    .filter((value) => typeof value === 'string')
    .map((value) => stripExt(value).trim())
    .filter(Boolean)
  return candidates.find((value) => !isCodeLikeName(value)) || candidates[0] || ''
}

function normalizePath(value) {
  return value.replace(/\\/g, '/')
}

function managedKeyFromPath(value) {
  const match = normalizePath(value).match(/assets\/_managed\/[^/]+\/([^/]+)\/([^/]+)$/)
  return match ? `${match[1]}/${match[2]}` : ''
}

async function readJsonObject(filePath) {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

async function loadLegacyMap() {
  const map = new Map()
  const data = await readJsonObject(path.join(xkmRoot, 'assets/_global/entities.json'))

  const addAssetIds = (assetIds, name, description) => {
    if (!Array.isArray(assetIds) || typeof name !== 'string') return
    for (const assetId of assetIds) {
      if (typeof assetId === 'string') map.set(assetId, { name, description })
    }
  }

  for (const group of ['characters', 'scenes', 'props']) {
    const entities = data[group]
    if (!Array.isArray(entities)) continue
    for (const entity of entities) {
      addAssetIds(entity.asset_ids, entity.name, entity.description)
      if (!Array.isArray(entity.variants)) continue
      for (const variant of entity.variants) {
        addAssetIds(variant.asset_ids, variant.name || entity.name, variant.description || entity.description)
      }
    }
  }
  return map
}

async function loadManagedMap() {
  const map = new Map()
  const backupsDir = path.join(xkmRoot, 'projects/.backups')
  let backupNames = []
  try {
    backupNames = await fs.readdir(backupsDir)
  } catch {
    return map
  }

  // xkm 的中文名存在资产数据库备份里；图片文件名只是内部编号。
  const dbPaths = backupNames
    .sort((a, b) => b.localeCompare(a))
    .map((backupName) => path.join(backupsDir, backupName, 'auth/storyboard-auth.sqlite'))

  for (const dbPath of dbPaths) {
    try {
      await fs.access(dbPath)
      const { stdout } = await execFileAsync('sqlite3', ['-json', dbPath, `
        select e.display_name as entity_name,
               e.description as entity_description,
               f.file_path,
               f.original_name,
               f.display_name as file_name
        from asset_entities e
        left join asset_files f on f.entity_id = e.id
      `], { maxBuffer: 1024 * 1024 * 8 })
      const rows = JSON.parse(stdout || '[]')
      for (const row of rows) {
        const key = row.file_path ? managedKeyFromPath(row.file_path) : ''
        if (!key) continue
        const name = pickDisplayName(row.file_name, row.original_name, row.entity_name)
        if (!name) continue
        map.set(key, {
          name,
          originalName: row.original_name,
          description: row.entity_description,
        })
      }
      if (map.size > 0) return map
    } catch {
      continue
    }
  }
  return map
}

function addSearchTag(item, oldName) {
  if (!oldName || !isCodeLikeName(oldName)) return
  const tags = Array.isArray(item.tags) ? item.tags : []
  if (!tags.includes(oldName)) tags.push(oldName)
  item.tags = tags
}

const index = JSON.parse(await fs.readFile(indexPath, 'utf8'))
const legacyMap = await loadLegacyMap()
const managedMap = await loadManagedMap()
const now = new Date().toISOString()
let matched = 0
let changed = 0
let unmatched = 0

for (const item of index.items || []) {
  if (item.source !== 'xkm' || !item.source_path) continue

  let meta
  const managedKey = managedKeyFromPath(item.source_path)
  if (managedKey) {
    meta = managedMap.get(managedKey)
  } else {
    const assetId = path.basename(item.source_path, path.extname(item.source_path))
    meta = legacyMap.get(assetId)
  }

  if (!meta?.name) {
    unmatched += 1
    continue
  }

  matched += 1
  const oldName = item.name
  if (item.name !== meta.name) {
    item.name = meta.name
    item.updated_at = now
    addSearchTag(item, oldName)
    changed += 1
  }
  if (meta.originalName && item.original_name !== meta.originalName) {
    addSearchTag(item, item.original_name)
    item.original_name = meta.originalName
    item.updated_at = now
  }
  if (!item.description && meta.description) {
    item.description = meta.description
    item.updated_at = now
  }
}

index.updated_at = now
const backupPath = `${indexPath}.before-xkm-name-sync-${Date.now()}.bak`
await fs.copyFile(indexPath, backupPath)
await fs.writeFile(indexPath, `${JSON.stringify(index, null, 2)}\n`, 'utf8')

console.log(JSON.stringify({
  matched,
  changed,
  unmatched,
  managedNames: managedMap.size,
  legacyNames: legacyMap.size,
  backupPath,
}, null, 2))
