import { api } from './client'
import type { AuditEvent, BackupSummary, DeletedProjectSummary, GlobalAssetCategory, GlobalAssetItem, KnowledgeNote, KnowledgeNoteBlock, KnowledgeNoteCategory, ProjectDetail, ProjectSummary, PromptGrid, ReviewStatus, Shot, User } from '../types'

// ----- 提示词整体返回类型 -----
export interface AllPrompts {
  script_analyze_system_prompt: string
  phase0_prompt: string
  phaseA_prompt: string
  phaseB_prompt: string
  review_prompt: string
}

export async function login(username: string, password: string) {
  const res = await api.post<{ token: string; user: User; expires_at?: string }>('/auth/login', { username, password })
  return res.data
}

export async function me() {
  const res = await api.get<{ user: User }>('/auth/me')
  return res.data.user
}

export async function logout() {
  await api.post('/auth/logout')
}

export async function listUsers() {
  const res = await api.get<{ users: User[] }>('/users')
  return res.data.users
}

export async function createUser(input: {
  username: string
  name: string
  password: string
  role: User['role']
  active: boolean
  can_view_system_prompts: boolean
  can_edit_system_prompts: boolean
}) {
  const res = await api.post<{ user: User }>('/users', input)
  return res.data.user
}

export async function updateUser(userId: string, input: {
  username?: string
  name?: string
  password?: string
  role?: User['role']
  active?: boolean
  can_view_system_prompts?: boolean
  can_edit_system_prompts?: boolean
}) {
  const res = await api.patch<{ user: User }>(`/users/${userId}`, input)
  return res.data.user
}

export interface SystemControlStatus {
  launcher: {
    online: boolean
    status?: {
      launcher?: string
      running?: boolean
      backend_pid?: number | null
      frontend_pid?: number | null
      updated_at?: string
      last_restart_at?: string
      last_request_id?: string
    } | null
  }
  restart_request?: {
    request_id: string
    status: string
    requested_at: string
    message?: string
  } | null
}

export async function getSystemControlStatus() {
  const res = await api.get<SystemControlStatus>('/admin/system/status')
  return res.data
}

export async function requestBackendRestart() {
  const res = await api.post('/admin/system/restart')
  return res.data
}

export async function listGlobalAssets(params?: { category?: GlobalAssetCategory; q?: string }) {
  const res = await api.get<{ assets: GlobalAssetItem[] }>('/assets/library', { params })
  return res.data.assets.map(withAssetMediaTokens)
}

export async function uploadGlobalAssets(input: {
  files: File[]
  category: GlobalAssetCategory
  name?: string
  description?: string
  tags?: string
}) {
  const form = new FormData()
  form.append('category', input.category)
  if (input.name) form.append('name', input.name)
  if (input.description) form.append('description', input.description)
  if (input.tags) form.append('tags', input.tags)
  input.files.forEach((file) => form.append('file', file))
  const res = await api.post<{ assets: GlobalAssetItem[] }>('/assets/library/upload', form)
  return res.data.assets.map(withAssetMediaTokens)
}

export async function updateGlobalAsset(assetId: string, input: {
  category?: GlobalAssetCategory
  name?: string
  description?: string
  tags?: string
}) {
  const res = await api.patch<{ asset: GlobalAssetItem }>(`/assets/library/${assetId}`, input)
  return withAssetMediaTokens(res.data.asset)
}

export async function deleteGlobalAsset(assetId: string) {
  await api.delete(`/assets/library/${assetId}`)
}

export async function importXkmAssets() {
  const res = await api.post<{ result: { total: number; imported: number; skipped: number; failed: number } }>('/assets/library/import-xkm')
  return res.data.result
}

function withAssetMediaTokens(asset: GlobalAssetItem): GlobalAssetItem {
  return {
    ...asset,
    url: mediaUrlWithToken(asset.url),
    thumbnail_url: mediaUrlWithToken(asset.thumbnail_url),
  }
}

function withNoteMediaTokens(note: KnowledgeNote): KnowledgeNote {
  return {
    ...note,
    blocks: note.blocks.map((block) => block.type === 'image' ? { ...block, url: mediaUrlWithToken(block.url) } : block),
  }
}

export async function listNotes(params?: { category?: KnowledgeNoteCategory; q?: string }) {
  const res = await api.get<{ notes: KnowledgeNote[] }>('/notes', { params })
  return res.data.notes.map(withNoteMediaTokens)
}

export async function getNote(noteId: string) {
  const res = await api.get<{ note: KnowledgeNote }>(`/notes/${noteId}`)
  return withNoteMediaTokens(res.data.note)
}

export async function createNote(input: {
  title: string
  category: KnowledgeNoteCategory
  tags: string
  blocks: KnowledgeNoteBlock[]
}) {
  const res = await api.post<{ note: KnowledgeNote }>('/notes', input)
  return withNoteMediaTokens(res.data.note)
}

export async function updateNote(noteId: string, input: {
  title: string
  category: KnowledgeNoteCategory
  tags: string
  blocks: KnowledgeNoteBlock[]
}) {
  const res = await api.patch<{ note: KnowledgeNote }>(`/notes/${noteId}`, input)
  return withNoteMediaTokens(res.data.note)
}

export async function deleteNote(noteId: string) {
  await api.delete(`/notes/${noteId}`)
}

export async function uploadNoteImage(file: File) {
  const form = new FormData()
  form.append('file', file)
  const res = await api.post<{ image: { image_id: string; url: string; filename: string; original_name: string; mime_type: string } }>('/notes/images', form)
  return { ...res.data.image, url: mediaUrlWithToken(res.data.image.url) }
}

export async function listProjects() {
  const res = await api.get<ProjectSummary[]>('/projects')
  return res.data
}

export async function createProject(title: string) {
  const res = await api.post<ProjectDetail>('/projects', { title })
  return res.data
}

export async function deleteProject(projectId: string) {
  await api.delete(`/projects/${projectId}`)
}

export async function listDeletedProjects() {
  const res = await api.get<DeletedProjectSummary[]>('/projects/trash')
  return res.data
}

export async function restoreDeletedProject(trashId: string) {
  const res = await api.post<ProjectDetail>(`/projects/trash/${encodeURIComponent(trashId)}/restore`)
  return res.data
}

export async function getProject(projectId: string) {
  const res = await api.get<ProjectDetail>(`/projects/${projectId}`)
  return res.data
}

export async function listProjectActivity(projectId: string, limit = 12) {
  const res = await api.get<{ events: AuditEvent[] }>(`/projects/${projectId}/activity`, { params: { limit } })
  return res.data.events
}

export async function getPromptGrids(projectId: string) {
  const res = await api.get<PromptGrid[]>(`/projects/${projectId}/prompt-grids`)
  return res.data
}

export async function polishPromptGrid(projectId: string, gridId: string) {
  const res = await api.post<{ prompt: string }>(`/projects/${projectId}/prompt-grids/${encodeURIComponent(gridId)}/polish`)
  return res.data
}

export async function regenerateDirtyPrompts(projectId: string) {
  const res = await api.post<{ updated: number; fallback_count: number; fallback: string[]; failed: Array<{ shot_id: string; shot_code: string; message: string }> }>(
    `/projects/${projectId}/prompts/regenerate-dirty`,
  )
  return res.data
}

export async function listBackups(projectId: string) {
  const res = await api.get<BackupSummary[]>(`/projects/${projectId}/backups`)
  return res.data
}

export async function restoreBackup(projectId: string, backupId: string) {
  const res = await api.post<ProjectDetail>(`/projects/${projectId}/backups/${encodeURIComponent(backupId)}/restore`)
  return res.data
}

export async function saveCustomColumns(projectId: string, custom_columns: ProjectDetail['custom_columns']) {
  const res = await api.patch<ProjectDetail>(`/projects/${projectId}/custom-columns`, { custom_columns })
  return res.data
}

export async function saveScript(projectId: string, script: string, worldview?: string) {
  const res = await api.patch<ProjectDetail>(`/projects/${projectId}/script`, { script, worldview })
  return res.data
}

export async function analyzeScript(projectId: string, script: string) {
  const res = await api.post<ProjectDetail>(`/projects/${projectId}/analyze-script`, { script })
  return res.data
}

// SSE 流式拆分（实时进度 + 胶片动画）
export function analyzeScriptStream(
  projectId: string,
  script: string,
  worldview: string,
  onProgress: (phase: string, detail?: string) => void,
): Promise<ProjectDetail> {
  return new Promise((resolve, reject) => {
    const token = localStorage.getItem('shot_review_token')
    const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api'
    let settled = false

    const finish = (detail: ProjectDetail) => {
      if (settled) return
      settled = true
      resolve(detail)
    }

    const fail = (error: Error) => {
      if (settled) return
      settled = true
      reject(error)
    }

    // 新手说明：SSE 是一段一段传回来的，不保证 event/data 一定在同一个网络包里。
    // 所以这里按 "\n\n" 解析完整事件块，避免成功/失败消息被半包吞掉。
    const handleEventBlock = (block: string) => {
      const lines = block.split('\n')
      let eventType = 'message'
      const dataLines: string[] = []

      for (const line of lines) {
        if (line.startsWith(':')) continue
        if (line.startsWith('event:')) eventType = line.slice(6).trim()
        if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
      }

      if (!dataLines.length) return
      try {
        const data = JSON.parse(dataLines.join('\n'))
        if (eventType === 'progress') {
          onProgress(data.phase, data.detail)
        } else if (eventType === 'heartbeat') {
          onProgress('heartbeat', data.message)
        } else if (eventType === 'done') {
          finish(data as ProjectDetail)
        } else if (eventType === 'error') {
          fail(new Error(data.message || '拆分失败'))
        }
      } catch {
        // 单个坏事件不应该让整个页面崩掉，后面如果断流会统一报错。
      }
    }

    fetch(`${baseUrl}/projects/${encodeURIComponent(projectId)}/analyze-script-stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': token ? `Bearer ${token}` : '',
      },
      body: JSON.stringify({ script, worldview }),
    }).then(async (response) => {
      if (!response.ok) {
        const err = await response.json().catch(() => ({ message: '请求失败' }))
        fail(new Error(err.message || '请求失败'))
        return
      }
      const reader = response.body?.getReader()
      if (!reader) { fail(new Error('无法读取响应流')); return }
      const decoder = new TextDecoder()
      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const blocks = buffer.split('\n\n')
        buffer = blocks.pop() || ''
        blocks.forEach(handleEventBlock)
      }
      if (buffer.trim()) handleEventBlock(buffer)
      if (!settled) {
        fail(new Error('拆分连接已结束，但没有收到完成结果。请刷新项目确认是否已生成镜头；如果没有，请重新拆分。'))
      }
    }).catch((err) => {
      fail(new Error(err instanceof Error ? err.message : '拆分请求失败，请检查网络或稍后重试'))
    })
  })
}

// 获取所有提示词（返回 5 个阶段的完整对象）
export async function getScriptAnalyzePrompt() {
  const res = await api.get<AllPrompts>('/settings/script-analyze-prompt')
  return res.data
}

// 保存提示词（传哪个就更新哪个，不传的不动）
export async function saveScriptAnalyzePrompt(prompts: Partial<AllPrompts>) {
  const res = await api.patch<AllPrompts>('/settings/script-analyze-prompt', prompts)
  return res.data
}

export async function resetScriptAnalyzePrompts() {
  const empty: AllPrompts = {
    script_analyze_system_prompt: '',
    phase0_prompt: '',
    phaseA_prompt: '',
    phaseB_prompt: '',
    review_prompt: '',
  }
  return saveScriptAnalyzePrompt(empty)
}

export async function createShot(projectId: string, input: Partial<Shot> & { after_shot_id?: string | null }) {
  const res = await api.post<Shot>(`/projects/${projectId}/shots`, input)
  return res.data
}

export async function updateShot(projectId: string, shotId: string, input: Partial<Shot> & { review_status?: ReviewStatus; expected_updated_at?: string }) {
  const res = await api.patch<Shot>(`/projects/${projectId}/shots/${shotId}`, input)
  return res.data
}

export async function deleteShot(projectId: string, shotId: string) {
  await api.delete(`/projects/${projectId}/shots/${shotId}`)
}

export async function reorderShots(projectId: string, shot_order: string[]) {
  const res = await api.patch<ProjectDetail>(`/projects/${projectId}/reorder`, { shot_order })
  return res.data
}

export async function uploadShotImage(projectId: string, shotId: string, file: File) {
  const form = new FormData()
  form.append('file', file)
  const res = await api.post<Shot>(`/projects/${projectId}/shots/${shotId}/upload`, form)
  return res.data
}

export async function deleteShotVersion(projectId: string, shotId: string, version: number) {
  const res = await api.delete<Shot>(`/projects/${projectId}/shots/${shotId}/versions/${version}`)
  return res.data
}

export async function approveShotVersion(projectId: string, shotId: string, version: number) {
  const res = await api.patch<Shot>(`/projects/${projectId}/shots/${shotId}/approve/${version}`)
  return res.data
}

export async function unapproveShotVersion(projectId: string, shotId: string, version: number) {
  const res = await api.delete<Shot>(`/projects/${projectId}/shots/${shotId}/approve/${version}`)
  return res.data
}

export function mediaUrl(projectId: string, shotId: string, filename: string) {
  const token = localStorage.getItem('shot_review_token')
  const suffix = token ? `?token=${encodeURIComponent(token)}` : ''
  return `/media/projects/${encodeURIComponent(projectId)}/shots/${encodeURIComponent(shotId)}/${encodeURIComponent(filename)}${suffix}`
}

export function mediaUrlWithToken(url?: string) {
  if (!url) return ''
  const token = localStorage.getItem('shot_review_token')
  if (!token) return url
  const joiner = url.includes('?') ? '&' : '?'
  return `${url}${joiner}token=${encodeURIComponent(token)}`
}
