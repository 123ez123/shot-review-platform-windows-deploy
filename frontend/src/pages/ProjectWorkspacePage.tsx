import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clapperboard, DatabaseBackup, FileText, History, MessageSquareText, TableProperties, UploadCloud } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  approveShotVersion,
  createShot,
  deleteShot,
  deleteShotVersion,
  getProject,
  listProjectActivity,
  getPromptGrids,
  listBackups,
  me,
  regenerateDirtyPrompts,
  restoreBackup,
  saveCustomColumns,
  unapproveShotVersion,
  updateShot,
  uploadShotImage,
  mediaUrl,
} from '../api'
import { ImagePreview } from '../components/ImagePreview/ImagePreview'
import type { PreviewImageItem } from '../components/ImagePreview/ImagePreview'
import { ArtistUploadBoard } from '../components/ArtistUploadBoard/ArtistUploadBoard'
import { PromptPanel } from '../components/PromptPanel/PromptPanel'
import { ReviewTable } from '../components/ReviewTable/ReviewTable'
import { useUiStore } from '../stores/uiStore'
import type { CustomColumn, Shot } from '../types'

type WorkspaceTab = 'review' | 'upload' | 'prompt'

const productionStages = ['制作分镜', '审核修改', '生成视频', '剪辑输出']

function isEditingElementActive() {
  const active = document.activeElement
  return active instanceof HTMLElement && Boolean(active.closest('input, textarea, select, [contenteditable="true"]'))
}

function buildStoryboardPreviewItems(projectId: string, shots: Shot[]): PreviewImageItem[] {
  return shots.flatMap((shot) => {
    const approvedNumbers = shot.approved_versions?.length
      ? shot.approved_versions
      : shot.approved_version
        ? [shot.approved_version]
        : []
    const approvedVersions = approvedNumbers
      .map((versionNumber) => shot.versions.find((version) => version.version === versionNumber))
      .filter((version): version is Shot['versions'][number] => Boolean(version))
    const versions = approvedVersions.length
      ? approvedVersions
      : shot.versions.length
        ? [shot.versions[shot.versions.length - 1]]
        : []

    return versions.map((version) => ({
      src: mediaUrl(projectId, shot.id, version.filename),
      title: `${shot.shot_code} ${approvedVersions.length ? '确认版' : '候选版'} v${version.version}`,
      shotCode: shot.shot_code,
      versionLabel: `${approvedVersions.length ? '确认版' : '候选版'} v${version.version}`,
      scriptText: shot.script_text,
      description: shot.description,
    }))
  })
}

function isWorkday(date: Date) {
  const day = date.getDay()
  return day !== 0 && day !== 6
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function countWorkdays(start: Date, end: Date) {
  const cursor = startOfDay(start)
  const last = startOfDay(end)
  let count = 0
  while (cursor <= last) {
    if (isWorkday(cursor)) count += 1
    cursor.setDate(cursor.getDate() + 1)
  }
  return count
}

function productionReminder(project?: { script_split_at?: string; shots: Shot[] }) {
  const fallback = project?.shots[0]?.created_at
  const source = project?.script_split_at || fallback
  if (!source) return null
  const start = new Date(source)
  if (Number.isNaN(start.getTime())) return null
  const today = new Date()
  const elapsed = countWorkdays(start, today)
  const dayIndex = Math.max(1, elapsed)
  const stage = productionStages[Math.min(dayIndex, productionStages.length) - 1]
  if (!isWorkday(today)) {
    return { tone: 'paused', text: `暂停 · ${stage}` }
  }
  if (dayIndex > productionStages.length) {
    return { tone: 'late', text: `已超期 ${dayIndex - productionStages.length} 天` }
  }
  const remaining = productionStages.length - dayIndex
  return {
    tone: dayIndex === productionStages.length ? 'due' : 'normal',
    text: dayIndex === productionStages.length
      ? `第 ${dayIndex} 天 · ${stage} · 今日截止`
      : `第 ${dayIndex} 天 · ${stage} · 余 ${remaining} 天`,
  }
}

export function ProjectWorkspacePage() {
  const { projectId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const user = useQuery({ queryKey: ['me'], queryFn: me })
  const initialTab = searchParams.get('tab') === 'prompt' ? 'prompt' : searchParams.get('tab') === 'upload' ? 'upload' : 'review'
  const isUploadRole = user.data?.role === 'artist' || user.data?.role === 'asset_artist'
  const defaultTab = isUploadRole && initialTab === 'review' ? 'upload' : initialTab
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(defaultTab)
  const [preview, setPreview] = useState<{ src: string; title: string; items?: PreviewImageItem[]; index?: number }>()
  const [backupOpen, setBackupOpen] = useState(false)
  const [activityOpen, setActivityOpen] = useState(false)
  const didApplyArtistDefault = useRef(false)
  const selectedShotId = useUiStore((state) => state.selectedShotId)
  const setSelectedShotId = useUiStore((state) => state.setSelectedShotId)
  const project = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => getProject(projectId),
    enabled: Boolean(projectId),
    refetchInterval: () => isEditingElementActive() ? false : 4000,
    refetchIntervalInBackground: true,
  })
  const promptGrids = useQuery({
    queryKey: ['prompt-grids', projectId, project.data?.updated_at],
    queryFn: () => getPromptGrids(projectId),
    enabled: Boolean(projectId) && activeTab === 'prompt',
  })
  const backups = useQuery({
    queryKey: ['backups', projectId],
    queryFn: () => listBackups(projectId),
    enabled: Boolean(projectId) && backupOpen && user.data?.role === 'admin',
  })
  const activity = useQuery({
    queryKey: ['project-activity', projectId],
    queryFn: () => listProjectActivity(projectId, 12),
    enabled: Boolean(projectId) && activityOpen,
  })

  const canReview = user.data?.role === 'admin' || user.data?.role === 'director'
  const canEditPrompt = user.data?.role === 'admin'
  const canUpload = user.data?.role === 'admin' || user.data?.role === 'artist' || user.data?.role === 'asset_artist'
  const canRegeneratePrompts = canReview || user.data?.role === 'artist' || user.data?.role === 'asset_artist'
  const canDeleteVersion = (version: Shot['versions'][number]) => {
    if (canReview) return true
    if (user.data?.role !== 'artist' && user.data?.role !== 'asset_artist') return false
    return version.uploaded_by_id ? version.uploaded_by_id === user.data.id : version.uploaded_by === user.data.name
  }

  useEffect(() => {
    if (didApplyArtistDefault.current) return
    if (isUploadRole && !searchParams.get('tab') && activeTab === 'review') {
      didApplyArtistDefault.current = true
      setActiveTab('upload')
      setSearchParams({ tab: 'upload' })
    }
  }, [activeTab, isUploadRole, searchParams, setSearchParams])

  const changeTab = (tab: WorkspaceTab) => {
    setActiveTab(tab)
    if (tab === 'prompt') setSearchParams({ tab: 'prompt' })
    else if (tab === 'upload') setSearchParams({ tab: 'upload' })
    else setSearchParams({})
  }

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId] })
    queryClient.invalidateQueries({ queryKey: ['project-activity', projectId] })
  }
  const createMutation = useMutation({
    mutationFn: (afterShot?: Shot) => createShot(projectId, {
      shot_code: nextShotCode(project.data?.shots ?? [], afterShot),
      description: '',
      prompt: '',
      after_shot_id: afterShot?.id ?? null,
    }),
    onSuccess: (shot) => {
      setSelectedShotId(shot.id)
      invalidate()
    },
  })
  const updateMutation = useMutation({
    mutationFn: ({ shot, patch }: { shot: Shot; patch: Partial<Shot> }) => updateShot(projectId, shot.id, { ...patch, expected_updated_at: shot.updated_at }),
    onSuccess: invalidate,
    onError: (error) => {
      if (error.message.includes('别人更新')) invalidate()
    },
  })
  const deleteMutation = useMutation({
    mutationFn: (shot: Shot) => deleteShot(projectId, shot.id),
    onSuccess: invalidate,
  })
  const uploadMutation = useMutation({
    mutationFn: ({ shot, file }: { shot: Shot; file: File }) => uploadShotImage(projectId, shot.id, file),
    onSuccess: invalidate,
  })
  const deleteVersionMutation = useMutation({
    mutationFn: ({ shot, version }: { shot: Shot; version: number }) => deleteShotVersion(projectId, shot.id, version),
    onSuccess: invalidate,
  })
  const approveMutation = useMutation({
    mutationFn: ({ shot, version }: { shot: Shot; version: number }) => approveShotVersion(projectId, shot.id, version),
    onSuccess: invalidate,
  })
  const unapproveMutation = useMutation({
    mutationFn: ({ shot, version }: { shot: Shot; version: number }) => unapproveShotVersion(projectId, shot.id, version),
    onSuccess: invalidate,
  })
  const restoreMutation = useMutation({
    mutationFn: (backupId: string) => restoreBackup(projectId, backupId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId] })
      queryClient.invalidateQueries({ queryKey: ['backups', projectId] })
    },
  })
  const customColumnsMutation = useMutation({
    mutationFn: (customColumns: CustomColumn[]) => saveCustomColumns(projectId, customColumns),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
  })
  const regeneratePromptsMutation = useMutation({
    mutationFn: () => regenerateDirtyPrompts(projectId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId] })
      queryClient.invalidateQueries({ queryKey: ['prompt-grids', projectId] })
    },
  })

  const selected = useMemo(() => {
    const shots = project.data?.shots ?? []
    return shots.find((shot) => shot.id === selectedShotId) ?? shots[0]
  }, [project.data?.shots, selectedShotId])

  const openStoryboardPreview = () => {
    if (!project.data) return
    const items = buildStoryboardPreviewItems(project.data.id, project.data.shots)
    if (!items.length) {
      window.alert('当前还没有可以串联查看的分镜图片。')
      return
    }
    setPreview({ src: items[0].src, title: items[0].title, items, index: 0 })
  }
  const reminder = productionReminder(project.data)

  if (project.isLoading) return <div className="empty-state">加载项目中</div>
  if (!project.data) return <div className="empty-state">项目不存在</div>

  const workspaceNav = (
    <div className="workspace-tabs compact" role="tablist" aria-label="工作区切换">
      <button className={activeTab === 'review' ? 'workspace-tab active' : 'workspace-tab'} onClick={() => changeTab('review')}>
        <TableProperties size={15} />
        审核
      </button>
      {canUpload && (
        <button className={activeTab === 'upload' ? 'workspace-tab active' : 'workspace-tab'} onClick={() => changeTab('upload')}>
          <UploadCloud size={15} />
          上传
        </button>
      )}
      <button className={activeTab === 'prompt' ? 'workspace-tab active' : 'workspace-tab'} onClick={() => changeTab('prompt')}>
        <MessageSquareText size={15} />
        提示词
      </button>
    </div>
  )

  return (
    <section className="workspace">
      <div className="workspace-header">
        <div>
          <h1>{project.data.title}</h1>
          <span>{project.data.shots.length} 镜头</span>
        </div>
        {reminder && (
          <span className={`production-reminder ${reminder.tone}`}>
            <span />
            {reminder.text}
          </span>
        )}
        <div className="actions">
          <button
            className="storyboard-action-button"
            onClick={openStoryboardPreview}
            title="按镜头顺序串联查看确认版；没有确认版时使用最后一个候选版"
          >
            <Clapperboard size={16} />
            串联看
          </button>
          <button className="secondary-button" onClick={() => setActivityOpen((open) => !open)}>
            <History size={16} />
            动态
          </button>
          {user.data?.role === 'admin' && (
            <button className="secondary-button" onClick={() => setBackupOpen((open) => !open)}>
              <DatabaseBackup size={16} />
              备份
            </button>
          )}
          <Link className="secondary-button" to={`/projects/${projectId}/script`}>
            <FileText size={16} />
            剧本
          </Link>
        </div>
      </div>

      {activityOpen && (
        <div className="activity-panel">
          {activity.isLoading ? (
            <span className="muted">读取动态中</span>
          ) : activity.data?.length ? (
            activity.data.map((event) => (
              <div key={event.id} className="activity-item">
                <span>{event.summary}</span>
                <small>{event.actor_name} · {new Date(event.created_at).toLocaleString()}</small>
              </div>
            ))
          ) : (
            <span className="muted">暂无动态</span>
          )}
        </div>
      )}

      {backupOpen && (
        <div className="backup-panel">
          <div>
            <h2>自动备份</h2>
          </div>
          {backups.isLoading ? (
            <span className="muted">读取备份中</span>
          ) : backups.data?.length ? (
            <div className="backup-list">
              {backups.data.slice(0, 8).map((backup) => (
                <div key={backup.id} className="backup-item">
                  <span>{new Date(backup.created_at).toLocaleString()} · {backup.shot_count} 镜头</span>
                  <small>{backup.reason}</small>
                  <button
                    className="secondary-button"
                    disabled={restoreMutation.isPending}
                    onClick={() => window.confirm('恢复这个备份？当前状态会先自动备份。') && restoreMutation.mutate(backup.id)}
                  >
                    恢复
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <span className="muted">还没有备份。修改并保存项目后会自动生成。</span>
          )}
        </div>
      )}

      {(createMutation.error || updateMutation.error || uploadMutation.error || approveMutation.error || unapproveMutation.error || deleteVersionMutation.error || restoreMutation.error || regeneratePromptsMutation.error) && (
        <div className="error-banner">
          {createMutation.error?.message || updateMutation.error?.message || uploadMutation.error?.message || approveMutation.error?.message || unapproveMutation.error?.message || deleteVersionMutation.error?.message || restoreMutation.error?.message || regeneratePromptsMutation.error?.message}
        </div>
      )}

      {activeTab === 'upload' ? (
        <>
        {workspaceNav}
        <ArtistUploadBoard
          project={project.data}
          canDeleteVersion={canDeleteVersion}
          onUpload={(shot, file) => uploadMutation.mutate({ shot, file })}
          onDeleteVersion={(shot, version) => window.confirm(`删除 ${shot.shot_code} 的 v${version} 候选图？`) && deleteVersionMutation.mutate({ shot, version })}
          onPreview={(src, title) => setPreview({ src, title })}
        />
        </>
      ) : activeTab === 'review' ? (
        <ReviewTable
          project={project.data}
          compactNav={workspaceNav}
          canReview={canReview}
          canEditPrompt={canEditPrompt}
          canUpload={canUpload}
          canDeleteVersion={canDeleteVersion}
          canRegeneratePrompts={canRegeneratePrompts}
          regeneratingPrompts={regeneratePromptsMutation.isPending}
          onRegeneratePrompts={() => regeneratePromptsMutation.mutateAsync()}
          onSaveCustomColumns={(customColumns) => customColumnsMutation.mutateAsync(customColumns)}
          onCreateShot={(afterShot) => createMutation.mutate(afterShot)}
          onDeleteShot={(shot) => window.confirm(`删除镜头 ${shot.shot_code}？`) && deleteMutation.mutate(shot)}
          onUpdateShot={(shot, patch) => updateMutation.mutateAsync({ shot, patch })}
          onUpload={(shot, file) => uploadMutation.mutate({ shot, file })}
          onDeleteVersion={(shot, version) => window.confirm(`删除 ${shot.shot_code} 的 v${version} 候选图？`) && deleteVersionMutation.mutate({ shot, version })}
          onApprove={(shot, version) => approveMutation.mutate({ shot, version })}
          onUnapprove={(shot, version) => unapproveMutation.mutate({ shot, version })}
          onPreview={(src, title, items, index) => setPreview({ src, title, items, index })}
          onSelectShot={setSelectedShotId}
        />
      ) : (
        <>
        {workspaceNav}
        <PromptPanel
          projectId={projectId}
          shots={project.data.shots}
          promptGrids={promptGrids.data ?? []}
          gridsLoading={promptGrids.isLoading}
          selectedShotId={selected?.id}
          onSelect={setSelectedShotId}
        />
        </>
      )}

      <ImagePreview
        src={preview?.src}
        title={preview?.title}
        items={preview?.items}
        index={preview?.index}
        onNavigate={(index) => {
          const item = preview?.items?.[index]
          if (item) setPreview({ src: item.src, title: item.title, items: preview?.items, index })
        }}
        onClose={() => setPreview(undefined)}
      />
    </section>
  )
}

function nextShotCode(shots: Shot[], afterShot?: Shot) {
  if (afterShot) {
    const index = shots.findIndex((shot) => shot.id === afterShot.id)
    const current = Number(afterShot.shot_code)
    const next = Number(shots[index + 1]?.shot_code)
    if (Number.isFinite(current) && Number.isFinite(next) && next - current > 1) {
      return String(Math.floor((current + next) / 2)).padStart(4, '0')
    }
    if (Number.isFinite(current) && !shots.some((shot) => Number(shot.shot_code) === current + 1)) {
      return String(current + 1).padStart(4, '0')
    }
  }
  const max = shots.reduce((acc, shot) => {
    const num = Number(shot.shot_code)
    return Number.isFinite(num) ? Math.max(acc, num) : acc
  }, 0)
  return String(max + 10).padStart(4, '0')
}
