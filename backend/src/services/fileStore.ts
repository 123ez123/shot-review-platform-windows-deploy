import fs from 'fs/promises'
import path from 'path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import type { BackupSummary, Project, ProjectDetail, ProjectSummary, Shot, ShotVersion } from '../types.js'
import { buildPrompt } from './promptBuilder.js'
import { regenerateShotPromptWithLLM } from './promptRegenerator.js'

function nowIso() {
  return new Date().toISOString()
}

function normalizeMarkerColor(value: unknown) {
  return ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink', 'gray', 'brown'].includes(String(value)) ? String(value) : ''
}

function safeName(value: string, fallback = 'file') {
  const cleaned = value.replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '')
  return cleaned.slice(0, 80) || fallback
}

function safeId(value: string, label: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error(`INVALID_${label}`)
  return value
}

function projectDir(projectId: string) {
  return path.join(config.projectsDir, safeId(projectId, 'PROJECT_ID'))
}

function shotsDir(projectId: string) {
  return path.join(projectDir(projectId), 'shots')
}

function projectTrashDir() {
  return path.join(config.projectsDir, '.trash')
}

function shotDir(projectId: string, shotId: string) {
  return path.join(shotsDir(projectId), safeId(shotId, 'SHOT_ID'))
}

function archivedShotsDir(projectId: string) {
  return path.join(projectDir(projectId), 'archived_shots')
}

function shotFile(projectId: string, shotId: string) {
  return path.join(shotDir(projectId, shotId), 'shot.json')
}

function projectFile(projectId: string) {
  return path.join(projectDir(projectId), 'project.json')
}

function backupsDir(projectId: string) {
  return path.join(projectDir(projectId), 'backups')
}

function backupFile(projectId: string, backupId: string) {
  return path.join(backupsDir(projectId), `${backupId}.json`)
}

async function atomicWriteJson(filePath: string, value: unknown) {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.${nanoid(6)}.tmp`
  await fs.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await fs.rename(tmpPath, filePath)
}

async function safeReadJson<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8')) as T
  } catch {
    return null
  }
}

async function pathExists(targetPath: string) {
  try {
    await fs.access(targetPath)
    return true
  } catch {
    return false
  }
}

async function moveDirIfExists(from: string, to: string) {
  if (!(await pathExists(from))) return
  await fs.mkdir(path.dirname(to), { recursive: true })
  try {
    await fs.rename(from, to)
  } catch {
    await fs.cp(from, to, { recursive: true, force: true })
    await fs.rm(from, { recursive: true, force: true })
  }
}

function archiveBatchName(prefix: string) {
  return `${prefix}_${nowIso().replace(/[:.]/g, '-')}_${nanoid(6)}`
}

async function cleanupBackups(projectId: string) {
  try {
    const entries = await fs.readdir(backupsDir(projectId))
    const jsonFiles = entries.filter((name) => name.endsWith('.json')).sort().reverse()
    await Promise.all(jsonFiles.slice(50).map((name) => fs.rm(path.join(backupsDir(projectId), name), { force: true })))
  } catch {
    // 没有备份目录时无需处理。
  }
}

async function snapshotProject(projectId: string, reason: string) {
  const project = await safeReadJson<Project>(projectFile(projectId))
  if (!project) return
  const shots: Shot[] = []
  for (const shotId of project.shot_order ?? []) {
    const shot = await safeReadJson<Shot>(shotFile(projectId, shotId))
    if (shot) shots.push(shot)
  }
  const createdAt = nowIso()
  const backupId = `${createdAt.replace(/[:.]/g, '-')}_${nanoid(6)}`
  await atomicWriteJson(backupFile(projectId, backupId), {
    id: backupId,
    created_at: createdAt,
    reason,
    project,
    shots,
  })
  await cleanupBackups(projectId)
}

export function versionMediaUrl(projectId: string, shotId: string, filename: string) {
  return `/media/projects/${encodeURIComponent(projectId)}/shots/${encodeURIComponent(shotId)}/${encodeURIComponent(filename)}`
}

export async function ensureDataDirs() {
  await fs.mkdir(config.projectsDir, { recursive: true })
  await fs.mkdir(projectTrashDir(), { recursive: true })
  await fs.mkdir(config.assetsDir, { recursive: true })
}

export async function listProjects(): Promise<ProjectSummary[]> {
  await ensureDataDirs()
  const entries = await fs.readdir(config.projectsDir, { withFileTypes: true })
  const summaries: ProjectSummary[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith('.')) continue
    try {
      const project = await readProject(entry.name)
      const shots = await readShots(entry.name)
      const thumbnailShot = shots.find((shot) => (shot.approved_versions?.length ?? 0) > 0 || shot.approved_version) ?? shots.find((shot) => shot.versions.length)
      const approvedVersion = thumbnailShot?.approved_versions?.[0] ?? thumbnailShot?.approved_version
      const thumbnailVersion = thumbnailShot?.versions.find((version) => version.version === approvedVersion)
        ?? thumbnailShot?.versions[thumbnailShot.versions.length - 1]
      summaries.push({
        id: project.id,
        title: project.title,
        shot_count: shots.length,
        thumbnail: thumbnailShot && thumbnailVersion ? versionMediaUrl(project.id, thumbnailShot.id, thumbnailVersion.filename) : undefined,
        created_at: project.created_at,
        updated_at: project.updated_at,
      })
    } catch (err) {
      console.warn(`[listProjects] 跳过损坏的项目目录 "${entry.name}":`, (err as Error).message ?? err)
    }
  }
  return summaries.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

export async function listDeletedProjects() {
  await ensureDataDirs()
  const entries = await fs.readdir(projectTrashDir(), { withFileTypes: true })
  const summaries: Array<ProjectSummary & { trash_id: string; deleted_at: string }> = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const project = await safeReadJson<Project>(path.join(projectTrashDir(), entry.name, 'project.json'))
    if (!project) continue
    summaries.push({
      trash_id: entry.name,
      id: project.id,
      title: project.title,
      shot_count: project.shot_order?.length ?? 0,
      created_at: project.created_at,
      updated_at: project.updated_at,
      deleted_at: entry.name.match(/deleted_(.+?)_[A-Za-z0-9_-]+$/)?.[1]?.replace(/-/g, ':') ?? '',
    })
  }
  return summaries.sort((a, b) => b.trash_id.localeCompare(a.trash_id))
}

export async function createProject(title: string): Promise<Project> {
  await ensureDataDirs()
  const timestamp = nowIso()
  const project: Project = {
    id: `proj_${nanoid(10)}`,
    title,
    script: '',
    worldview: '',
    shot_order: [],
    created_at: timestamp,
    updated_at: timestamp,
  }
  await fs.mkdir(projectDir(project.id), { recursive: true })
  await fs.mkdir(shotsDir(project.id), { recursive: true })
  await writeProject(project)
  return project
}

export async function deleteProject(projectId: string) {
  await readProject(projectId)
  const trashId = `${projectId}_${archiveBatchName('deleted')}`
  await moveDirIfExists(projectDir(projectId), path.join(projectTrashDir(), trashId))
}

export async function restoreDeletedProject(trashId: string): Promise<ProjectDetail> {
  await ensureDataDirs()
  const safeTrashId = path.basename(trashId)
  const trashPath = path.join(projectTrashDir(), safeTrashId)
  const project = await safeReadJson<Project>(path.join(trashPath, 'project.json'))
  if (!project) throw new Error('TRASH_PROJECT_NOT_FOUND')
  if (await pathExists(projectDir(project.id))) throw new Error('PROJECT_ALREADY_EXISTS')
  await moveDirIfExists(trashPath, projectDir(project.id))
  return readProjectDetail(project.id)
}

export async function readProject(projectId: string): Promise<Project> {
  const raw = await fs.readFile(projectFile(projectId), 'utf8')
  const project = JSON.parse(raw) as Project
  return {
    ...project,
    script: project.script ?? '',
    worldview: project.worldview ?? '',
    shot_order: project.shot_order ?? [],
    script_split_at: project.script_split_at,
    prompt_grid_prompts: project.prompt_grid_prompts ?? {},
    custom_columns: project.custom_columns ?? [],
  }
}

export async function writeProject(project: Project) {
  await snapshotProject(project.id, '保存项目前自动备份')
  await fs.mkdir(projectDir(project.id), { recursive: true })
  await atomicWriteJson(projectFile(project.id), project)
}

export async function readShots(projectId: string): Promise<Shot[]> {
  const project = await readProject(projectId)
  const shots: Shot[] = []
  for (const shotId of project.shot_order) {
    try {
      shots.push(await readShot(projectId, shotId))
    } catch {
      // 允许单个镜头文件损坏时项目仍可打开。
    }
  }
  return shots
}

export async function readProjectDetail(projectId: string): Promise<ProjectDetail> {
  const project = await readProject(projectId)
  const shots = await readShots(projectId)
  return { ...project, shots }
}

export async function readShot(projectId: string, shotId: string): Promise<Shot> {
  const raw = await fs.readFile(shotFile(projectId, shotId), 'utf8')
  const shot = JSON.parse(raw) as Shot
  const approvedVersions = shot.approved_versions?.length
    ? shot.approved_versions
    : shot.approved_version
      ? [shot.approved_version]
      : []
  return {
    ...shot,
    asset_mentions: shot.asset_mentions ?? [],
    director_note: shot.director_note ?? '',
    review_status: shot.review_status ?? 'todo',
    prompt_dirty: shot.prompt_dirty ?? false,
    prompt_dirty_at: shot.prompt_dirty_at,
    versions: shot.versions ?? [],
    approved_versions: approvedVersions,
    marker_color: normalizeMarkerColor(shot.marker_color),
    custom_cells: shot.custom_cells ?? {},
  }
}

export async function writeShot(shot: Shot) {
  await snapshotProject(shot.project_id, '保存镜头前自动备份')
  await fs.mkdir(shotDir(shot.project_id, shot.id), { recursive: true })
  await atomicWriteJson(shotFile(shot.project_id, shot.id), shot)
}

export async function replaceShots(projectId: string, inputs: Array<Partial<Shot> & Pick<Shot, 'description' | 'prompt'>>) {
  const project = await readProject(projectId)
  const oldShotIds = [...project.shot_order]
  const timestamp = nowIso()
  const shotIds: string[] = []
  for (const [index, input] of inputs.entries()) {
    const shot: Shot = {
      id: `shot_${nanoid(10)}`,
      project_id: projectId,
      shot_code: input.shot_code || String((index + 1) * 10).padStart(4, '0'),
      scene: input.scene ?? '',
      script_text: input.script_text ?? '',
      description: input.description,
      prompt: input.prompt,
      asset_mentions: input.asset_mentions ?? [],
      director_note: input.director_note ?? '',
      review_status: input.review_status ?? 'todo',
      versions: [],
      approved_versions: [],
      created_at: timestamp,
      updated_at: timestamp,
      // 动画增强字段（从 AnalyzedShot 传入）
      shot_type: (input as Record<string, unknown>).shot_type as string | undefined,
      camera_angle: (input as Record<string, unknown>).camera_angle as string | undefined,
      emotion_tag: (input as Record<string, unknown>).emotion_tag as string | undefined,
      comedy_amplify: (input as Record<string, unknown>).comedy_amplify as boolean | undefined,
      beat_id: (input as Record<string, unknown>).beat_id as number | undefined,
      tier: (input as Record<string, unknown>).tier as 'S' | 'A' | 'B' | 'C' | undefined,
      marker_color: normalizeMarkerColor(input.marker_color),
    }
    shotIds.push(shot.id)
    await writeShot(shot)
  }
  project.shot_order = shotIds
  project.script_split_at = timestamp
  project.updated_at = timestamp
  await writeProject(project)

  if (oldShotIds.length) {
    const archiveDir = path.join(archivedShotsDir(projectId), archiveBatchName('replace'))
    // 重新拆分剧本会生成全新的镜头 ID。旧镜头目录可能包含制作人员上传的图片，所以只归档，不物理删除。
    for (const oldShotId of oldShotIds) {
      if (!shotIds.includes(oldShotId)) {
        await moveDirIfExists(shotDir(projectId, oldShotId), path.join(archiveDir, oldShotId))
      }
    }
  }
}

export async function createShot(projectId: string, input: Partial<Shot> = {}, afterShotId?: string | null): Promise<Shot> {
  const project = await readProject(projectId)
  const timestamp = nowIso()
  const shot: Shot = {
    id: `shot_${nanoid(10)}`,
    project_id: projectId,
    shot_code: input.shot_code || String((project.shot_order.length + 1) * 10).padStart(4, '0'),
    scene: input.scene ?? '',
    script_text: input.script_text ?? '',
    description: input.description ?? '',
    prompt: input.prompt ?? '',
    asset_mentions: input.asset_mentions ?? [],
    director_note: input.director_note ?? '',
    review_status: input.review_status ?? 'todo',
    versions: [],
    approved_versions: [],
    marker_color: normalizeMarkerColor(input.marker_color),
    created_at: timestamp,
    updated_at: timestamp,
  }
  await writeShot(shot)
  const insertAt = afterShotId ? project.shot_order.indexOf(afterShotId) + 1 : project.shot_order.length
  project.shot_order.splice(insertAt > 0 ? insertAt : project.shot_order.length, 0, shot.id)
  project.updated_at = timestamp
  await writeProject(project)
  return shot
}

export async function updateShot(projectId: string, shotId: string, patch: Partial<Shot>, expectedUpdatedAt?: string): Promise<Shot> {
  const shot = await readShot(projectId, shotId)
  if (expectedUpdatedAt && expectedUpdatedAt !== shot.updated_at) {
    const error = new Error('SHOT_CONFLICT')
    ;(error as Error & { current?: Shot }).current = shot
    throw error
  }
  const normalizedPatch: Partial<Shot> = {
    ...patch,
    ...(patch.marker_color !== undefined ? { marker_color: normalizeMarkerColor(patch.marker_color) } : {}),
  }
  const descriptionChanged = patch.description !== undefined && patch.description !== shot.description
  const promptChanged = patch.prompt !== undefined && patch.prompt !== shot.prompt
  const timestamp = nowIso()
  const updated: Shot = {
    ...shot,
    ...normalizedPatch,
    id: shot.id,
    project_id: shot.project_id,
    versions: normalizedPatch.versions ?? shot.versions,
    updated_at: timestamp,
  }
  if (descriptionChanged) {
    updated.prompt_dirty = true
    updated.prompt_dirty_at = timestamp
  }
  if (promptChanged) {
    updated.prompt_dirty = false
    updated.prompt_dirty_at = undefined
  }
  await writeShot(updated)
  const project = await readProject(projectId)
  project.updated_at = updated.updated_at
  await writeProject(project)
  return updated
}

export async function regenerateDirtyPrompts(projectId: string) {
  const project = await readProject(projectId)
  const shots = await readShots(projectId)
  const dirtyShots = shots.filter((shot) => shot.prompt_dirty)
  const fallback: string[] = []
  const failed: Array<{ shot_id: string; shot_code: string; message: string }> = []

  for (const dirtyShot of dirtyShots) {
    const index = shots.findIndex((shot) => shot.id === dirtyShot.id)
    const timestamp = nowIso()
    let prompt = ''
    try {
      prompt = await regenerateShotPromptWithLLM({
        shot: dirtyShot,
        previousShot: shots[index - 1],
        nextShot: shots[index + 1],
        worldview: project.worldview,
      })
    } catch (err) {
      prompt = buildPrompt(dirtyShot)
      fallback.push(dirtyShot.id)
      failed.push({
        shot_id: dirtyShot.id,
        shot_code: dirtyShot.shot_code,
        message: err instanceof Error ? err.message : 'UNKNOWN_ERROR',
      })
    }

    const updated: Shot = {
      ...dirtyShot,
      prompt,
      prompt_dirty: false,
      prompt_dirty_at: undefined,
      updated_at: timestamp,
    }
    await writeShot(updated)
    shots[index] = updated
  }

  if (dirtyShots.length) {
    project.prompt_grid_prompts = {}
    project.updated_at = nowIso()
    await writeProject(project)
  }

  return {
    updated: dirtyShots.length,
    fallback_count: fallback.length,
    fallback,
    failed,
  }
}

export async function deleteShot(projectId: string, shotId: string) {
  const project = await readProject(projectId)
  project.shot_order = project.shot_order.filter((id) => id !== shotId)
  project.updated_at = nowIso()
  await writeProject(project)
  await moveDirIfExists(
    shotDir(projectId, shotId),
    path.join(archivedShotsDir(projectId), archiveBatchName('deleted_shot'), shotId)
  )
}

export async function reorderShots(projectId: string, shotOrder: string[]) {
  const project = await readProject(projectId)
  const known = new Set(project.shot_order)
  if (shotOrder.length !== project.shot_order.length || shotOrder.some((id) => !known.has(id))) {
    throw new Error('INVALID_SHOT_ORDER')
  }
  project.shot_order = shotOrder
  project.updated_at = nowIso()
  await writeProject(project)
  return project
}

export async function saveShotVersion(projectId: string, shotId: string, input: {
  buffer: Buffer
  originalName: string
  uploadedBy: string
  uploadedById?: string
  note?: string
}): Promise<Shot> {
  const shot = await readShot(projectId, shotId)
  const nextVersion = shot.versions.length > 0 ? Math.max(...shot.versions.map((item) => item.version)) + 1 : 1
  const ext = path.extname(input.originalName).toLowerCase() || '.png'
  const base = safeName(path.basename(input.originalName, ext), 'upload')
  const filename = `v${String(nextVersion).padStart(3, '0')}_${base}${ext}`
  const versionDir = path.join(shotDir(projectId, shotId), 'versions')
  await fs.mkdir(versionDir, { recursive: true })
  await fs.writeFile(path.join(versionDir, filename), input.buffer)
  const version: ShotVersion = {
    version: nextVersion,
    filename,
    original_name: input.originalName,
    uploaded_by: input.uploadedBy,
    uploaded_by_id: input.uploadedById,
    uploaded_at: nowIso(),
    note: input.note,
  }
  shot.versions.push(version)
  shot.review_status = 'submitted'
  shot.updated_at = nowIso()
  await writeShot(shot)
  const project = await readProject(projectId)
  project.updated_at = shot.updated_at
  await writeProject(project)
  return shot
}

export async function deleteShotVersion(projectId: string, shotId: string, version: number): Promise<Shot> {
  const shot = await readShot(projectId, shotId)
  const target = shot.versions.find((item) => item.version === version)
  if (!target) throw new Error('VERSION_NOT_FOUND')
  await fs.rm(path.join(shotDir(projectId, shotId), 'versions', target.filename), { force: true })
  shot.versions = shot.versions.filter((item) => item.version !== version)
  shot.approved_versions = (shot.approved_versions ?? []).filter((item) => item !== version)
  if (!shot.versions.length) {
    shot.review_status = 'todo'
  }
  if (shot.approved_version === version) {
    shot.approved_version = undefined
  }
  if (shot.versions.length && !(shot.approved_versions?.length)) {
    shot.review_status = 'submitted'
  }
  shot.updated_at = nowIso()
  await writeShot(shot)
  const project = await readProject(projectId)
  project.updated_at = shot.updated_at
  await writeProject(project)
  return shot
}

export function resolveVersionPath(projectId: string, shotId: string, filename: string) {
  const safeFile = path.basename(filename)
  return path.join(shotDir(projectId, shotId), 'versions', safeFile)
}

export async function listBackups(projectId: string): Promise<BackupSummary[]> {
  await readProject(projectId)
  try {
    const entries = await fs.readdir(backupsDir(projectId))
    const backups: BackupSummary[] = []
    for (const entry of entries.filter((name) => name.endsWith('.json'))) {
      const backup = await safeReadJson<{ id: string; created_at: string; reason: string; shots?: Shot[] }>(
        path.join(backupsDir(projectId), entry)
      )
      if (!backup) continue
      backups.push({
        id: backup.id,
        created_at: backup.created_at,
        reason: backup.reason,
        shot_count: backup.shots?.length ?? 0,
      })
    }
    return backups.sort((a, b) => b.created_at.localeCompare(a.created_at))
  } catch {
    return []
  }
}

export async function restoreBackup(projectId: string, backupId: string): Promise<ProjectDetail> {
  const backup = await safeReadJson<{ project: Project; shots: Shot[] }>(backupFile(projectId, path.basename(backupId, '.json')))
  if (!backup || backup.project.id !== projectId) throw new Error('BACKUP_NOT_FOUND')

  await snapshotProject(projectId, '恢复备份前自动备份当前状态')
  await atomicWriteJson(projectFile(projectId), backup.project)
  await fs.mkdir(shotsDir(projectId), { recursive: true })
  // 只恢复 JSON，不删除镜头目录，避免把已经上传的图片版本误删。
  for (const shot of backup.shots) {
    await atomicWriteJson(shotFile(projectId, shot.id), shot)
  }
  return readProjectDetail(projectId)
}
