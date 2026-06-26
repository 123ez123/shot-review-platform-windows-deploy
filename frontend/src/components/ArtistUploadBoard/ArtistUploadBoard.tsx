import { ChangeEvent, DragEvent, useMemo, useRef, useState } from 'react'
import { ChevronDown, Copy, Search, Upload, X } from 'lucide-react'
import { mediaUrl } from '../../api'
import type { ProjectDetail, Shot, ShotVersion } from '../../types'
import { useImageDragAsset } from '../../hooks/useImageDragAsset'

interface ArtistUploadBoardProps {
  project: ProjectDetail
  canDeleteVersion: (version: Shot['versions'][number]) => boolean
  onUpload: (shot: Shot, file: File) => void
  onDeleteVersion: (shot: Shot, version: number) => void
  onPreview: (src: string, title: string) => void
}

const statusText: Record<Shot['review_status'], string> = {
  todo: '未提交',
  submitted: '待审核',
  changes_requested: '退回修改',
  approved: '已通过',
}

type UploadFilter = 'todo' | 'not_uploaded' | 'changes_requested' | 'submitted' | 'approved' | 'all'
type MarkerColor = 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'purple' | 'pink' | 'gray' | 'brown'

const markerColors: MarkerColor[] = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink', 'gray', 'brown']

function formatPromptForReading(value: string) {
  return value.replace(/\s*【/g, '\n【').trim()
}

function markerClass(color?: string) {
  return markerColors.includes(color as MarkerColor) ? ` marker-${color}` : ''
}

function hasMarkerColor(color?: string) {
  return markerColors.includes(color as MarkerColor)
}

export function ArtistUploadBoard(props: ArtistUploadBoardProps) {
  const [dragShotId, setDragShotId] = useState<string>()
  const [copiedShotId, setCopiedShotId] = useState<string>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<UploadFilter>('todo')
  const [expandedShotId, setExpandedShotId] = useState<string>()
  const shotRefs = useRef<Record<string, HTMLElement | null>>({})
  const shownShots = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return props.project.shots.filter((shot) => {
      const matchesFilter =
        filter === 'all'
        || (filter === 'todo' && shot.review_status !== 'approved')
        || (filter === 'not_uploaded' && shot.versions.length === 0)
        || shot.review_status === filter
      if (!matchesFilter) return false
      if (!normalizedQuery) return true
      return [
        shot.shot_code,
        String(Number(shot.shot_code)),
        shot.scene,
        shot.script_text,
        shot.prompt,
        shot.director_note,
      ].some((value) => value?.toLowerCase().includes(normalizedQuery))
    })
  }, [filter, props.project.shots, query])

  const focusShot = (direction: 'prev' | 'next') => {
    if (!shownShots.length) return
    const currentIndex = shownShots.findIndex((shot) => shot.id === expandedShotId)
    const fallbackIndex = direction === 'next' ? -1 : shownShots.length
    const nextIndex = direction === 'next'
      ? Math.min(shownShots.length - 1, (currentIndex >= 0 ? currentIndex : fallbackIndex) + 1)
      : Math.max(0, (currentIndex >= 0 ? currentIndex : fallbackIndex) - 1)
    const shot = shownShots[nextIndex]
    setExpandedShotId(shot.id)
    window.setTimeout(() => shotRefs.current[shot.id]?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0)
  }

  const uploadFromInput = (shot: Shot, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) props.onUpload(shot, file)
    event.target.value = ''
  }

  const dropFile = (shot: Shot, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragShotId(undefined)
    const file = [...event.dataTransfer.files].find((item) => item.type.startsWith('image/'))
    if (file) props.onUpload(shot, file)
  }

  const copyPrompt = async (shot: Shot) => {
    await navigator.clipboard.writeText(shot.prompt)
    setCopiedShotId(shot.id)
    window.setTimeout(() => setCopiedShotId((current) => current === shot.id ? undefined : current), 1400)
  }

  return (
    <section className="artist-board">
      <div className="artist-toolbar">
        <div>
          <h2>上传工作台</h2>
          <p>{props.project.shots.length} 镜头 · 显示 {shownShots.length}</p>
        </div>
        <label className="artist-search">
          <Search size={15} />
          <input
            value={query}
            placeholder="镜头号 / 剧本"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <select className="artist-filter-select" value={filter} onChange={(event) => setFilter(event.target.value as UploadFilter)}>
          <option value="todo">需要处理</option>
          <option value="not_uploaded">未上传</option>
          <option value="changes_requested">退回修改</option>
          <option value="submitted">待审核</option>
          <option value="approved">已通过</option>
          <option value="all">全部</option>
        </select>
        <div className="artist-jump-actions">
          <button className="icon-column-button" title="上一个" onClick={() => focusShot('prev')}>↑</button>
          <button className="icon-column-button" title="下一个" onClick={() => focusShot('next')}>↓</button>
        </div>
      </div>
      <div className="artist-shot-list">
        {shownShots.map((shot) => {
          const isExpanded = expandedShotId === shot.id
          return (
            <article
              key={shot.id}
              ref={(node) => { shotRefs.current[shot.id] = node }}
              className={`artist-shot-card${isExpanded ? ' expanded' : ''}${shot.review_status === 'approved' ? ' approved' : ''}${markerClass(shot.marker_color)}`}
            >
              <button
                className="artist-shot-summary"
                onClick={() => setExpandedShotId((current) => current === shot.id ? undefined : shot.id)}
              >
                {hasMarkerColor(shot.marker_color) && <span className={`marker-dot readonly has-marker marker-${shot.marker_color}`} title="颜色标记" />}
                <span className="artist-shot-code">{shot.shot_code}</span>
                <span className="artist-shot-scene">{shot.script_text || '未填写剧本'}</span>
                <span className={`status-pill ${shot.review_status}`}>{statusText[shot.review_status]}</span>
                {shot.tier && <span className={`tier-chip tier-${shot.tier}`}>{shot.tier} 级</span>}
                {shot.director_note && <span className="artist-note-dot">导演意见</span>}
                <ChevronDown size={16} className="artist-expand-icon" />
              </button>
              <div
                className={dragShotId === shot.id ? 'artist-upload-zone active' : 'artist-upload-zone'}
                onDragOver={(event) => event.preventDefault()}
                onDragEnter={() => setDragShotId(shot.id)}
                onDragLeave={() => setDragShotId(undefined)}
                onDrop={(event) => dropFile(shot, event)}
              >
                <label className="upload-button artist-upload-button" title="上传候选图">
                  <Upload size={18} />
                  <span>上传</span>
                  <input type="file" accept="image/*" onChange={(event) => uploadFromInput(shot, event)} />
                </label>
                <div className="artist-version-grid">
                  {shot.versions.map((version) => (
                    <ArtistVersionThumb
                      key={version.version}
                      projectId={props.project.id}
                      shot={shot}
                      version={version}
                      onPreview={props.onPreview}
                      onDelete={props.onDeleteVersion}
                      canDelete={props.canDeleteVersion(version)}
                    />
                  ))}
                </div>
              </div>
              {isExpanded && (
                <div className="artist-shot-detail">
                  <textarea readOnly value={shot.prompt ? formatPromptForReading(shot.prompt) : '暂无提示词'} />
                  {shot.director_note && <div className="artist-note">导演意见：{shot.director_note}</div>}
                  <button className="secondary-button artist-copy-button" onClick={() => copyPrompt(shot)} disabled={!shot.prompt}>
                    <Copy size={15} />
                    {copiedShotId === shot.id ? '已复制' : '复制提示词'}
                  </button>
                </div>
              )}
            </article>
          )
        })}
        {!shownShots.length && <div className="empty-state">没有匹配的镜头</div>}
      </div>
    </section>
  )
}

interface ArtistVersionThumbProps {
  projectId: string
  shot: Shot
  version: ShotVersion
  onPreview: ArtistUploadBoardProps['onPreview']
  onDelete: ArtistUploadBoardProps['onDeleteVersion']
  canDelete: boolean
}

function ArtistVersionThumb({ projectId, shot, version, onPreview, onDelete, canDelete }: ArtistVersionThumbProps) {
  const src = mediaUrl(projectId, shot.id, version.filename)
  const drag = useImageDragAsset({ url: src, mime: '', name: version.original_name })
  return (
    <div className="version-thumb artist-version-thumb">
      <img
        draggable
        src={src}
        alt={`v${version.version}`}
        onDragStart={drag.onDragStart}
        onPointerEnter={drag.onPointerEnter}
        onPointerDown={drag.onPointerDown}
        onDoubleClick={() => onPreview(src, `${shot.shot_code} v${version.version}`)}
      />
      <div className="thumb-actions">
        {canDelete && (
          <button title="删除候选图" onClick={() => onDelete(shot, version.version)}>
            <X size={15} />
          </button>
        )}
      </div>
    </div>
  )
}
