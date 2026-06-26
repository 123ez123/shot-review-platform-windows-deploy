import { ChangeEvent, CSSProperties, DragEvent, Fragment, MouseEvent as ReactMouseEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Maximize2, Plus, Trash2, Upload, X } from 'lucide-react'
import type { CustomColumn, ProjectDetail, ReviewStatus, Shot, ShotVersion } from '../../types'
import type { PreviewImageItem } from '../ImagePreview/ImagePreview'
import { mediaUrl } from '../../api'
import { useImageDragAsset } from '../../hooks/useImageDragAsset'

interface ReviewTableProps {
  project: ProjectDetail
  compactNav?: React.ReactNode
  canReview: boolean
  canEditPrompt: boolean
  canUpload: boolean
  canDeleteVersion: (version: Shot['versions'][number]) => boolean
  canRegeneratePrompts: boolean
  regeneratingPrompts: boolean
  onRegeneratePrompts: () => Promise<unknown>
  onSaveCustomColumns: (customColumns: CustomColumn[]) => Promise<unknown>
  onCreateShot: (afterShot?: Shot) => void
  onDeleteShot: (shot: Shot) => void
  onUpdateShot: (shot: Shot, patch: Partial<Shot>) => Promise<unknown> | void
  onUpload: (shot: Shot, file: File) => void
  onDeleteVersion: (shot: Shot, version: number) => void
  onApprove: (shot: Shot, version: number) => void
  onUnapprove: (shot: Shot, version: number) => void
  onPreview: (src: string, title: string, items?: PreviewImageItem[], index?: number) => void
  onSelectShot: (shotId: string) => void
}

const statusOptions: Array<{ value: ReviewStatus; label: string }> = [
  { value: 'todo', label: '未提交' },
  { value: 'submitted', label: '待审核' },
  { value: 'changes_requested', label: '退回修改' },
  { value: 'approved', label: '已通过' },
]

const columns = [
  { key: 'shot', label: '镜头', width: 90, minWidth: 72 },
  { key: 'scene', label: '场景', width: 150, minWidth: 100 },
  { key: 'script', label: '剧本', width: 280, minWidth: 160 },
  { key: 'description', label: '镜头内容', width: 320, minWidth: 180 },
  { key: 'prompt', label: '生成提示词', width: 420, minWidth: 260 },
  { key: 'versions', label: '候选分镜', width: 600, minWidth: 280 },
  { key: 'note', label: '导演意见', width: 240, minWidth: 150 },
  { key: 'approved', label: '确认分镜', width: 380, minWidth: 220 },
  { key: 'status', label: '状态', width: 120, minWidth: 96 },
  { key: 'actions', label: '操作', width: 80, minWidth: 68 },
] as const

type ColumnKey = typeof columns[number]['key']
type ColumnWidths = Record<ColumnKey, number>
type MarkerColor = 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'purple' | 'pink' | 'gray' | 'brown'
type ReviewFilter = 'all' | ReviewStatus | 'not_uploaded' | 'tier_s' | 'tier_a' | 'tier_b' | 'tier_c' | 'marker_any' | `marker_${MarkerColor}`
type LongTextField = 'script_text' | 'description' | 'prompt' | 'director_note'
type ToggleColumnKey = Exclude<ColumnKey, 'actions'>
type TableColumn =
  | typeof columns[number]
  | { key: `custom_${string}`; label: string; width: number; minWidth: number; customColumn: CustomColumn }

interface TextEditorState {
  shotId: string
  field: LongTextField
  title: string
  draft: string
}

interface MarkerMenuState {
  shotId: string
  x: number
  y: number
}

const markerColors: Array<{ value: MarkerColor; label: string }> = [
  { value: 'red', label: '红色组' },
  { value: 'orange', label: '橙色组' },
  { value: 'yellow', label: '黄色组' },
  { value: 'green', label: '绿色组' },
  { value: 'cyan', label: '青色组' },
  { value: 'blue', label: '蓝色组' },
  { value: 'purple', label: '紫色组' },
  { value: 'pink', label: '粉色组' },
  { value: 'gray', label: '灰色组' },
  { value: 'brown', label: '棕色组' },
]

const defaultColumnWidths = columns.reduce((acc, column) => {
  acc[column.key] = column.width
  return acc
}, {} as ColumnWidths)

const toggleColumns = columns.filter((column): column is typeof columns[number] & { key: ToggleColumnKey } => column.key !== 'actions')

function statusLabel(status: ReviewStatus) {
  return statusOptions.find((item) => item.value === status)?.label ?? status
}

function formatPromptForReading(value: string) {
  return value.replace(/\s*【/g, '\n【').trim()
}

function textareaRows(value: string, minRows = 2, maxRows = 5) {
  const lineCount = (value || '').split('\n').length
  return Math.min(maxRows, Math.max(minRows, lineCount))
}

function isEditableContextTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, select, button, a, label, img, video, [contenteditable="true"]'))
}

function markerClass(color?: string) {
  return markerColors.some((item) => item.value === color) ? ` marker-${color}` : ''
}

export function ReviewTable(props: ReviewTableProps) {
  const [dragShotId, setDragShotId] = useState<string>()
  const [columnWidths, setColumnWidths] = useState<ColumnWidths>(defaultColumnWidths)
  const [filter, setFilter] = useState<ReviewFilter>('all')
  const [textEditor, setTextEditor] = useState<TextEditorState | null>(null)
  const [markerMenu, setMarkerMenu] = useState<MarkerMenuState | null>(null)
  const [rowHeights, setRowHeights] = useState<Record<string, number>>({})
  const [selectedShotIds, setSelectedShotIds] = useState<string[]>([])
  const [lastSelectedShotId, setLastSelectedShotId] = useState<string>()
  const [visibleColumns, setVisibleColumns] = useState<Record<ToggleColumnKey, boolean>>(() =>
    toggleColumns.reduce((acc, column) => {
      acc[column.key] = true
      return acc
    }, {} as Record<ToggleColumnKey, boolean>)
  )
  const [visibleCustomColumns, setVisibleCustomColumns] = useState<Record<string, boolean>>({})
  const tableWrapRef = useRef<HTMLDivElement>(null)
  const scrollProxyRef = useRef<HTMLDivElement>(null)
  const dragDepthRef = useRef<Record<string, number>>({})
  const customColumns = props.project.custom_columns ?? []
  const allColumns = useMemo<TableColumn[]>(() => {
    const result: TableColumn[] = [...columns]
    for (const customColumn of customColumns) {
      const column: TableColumn = {
        key: `custom_${customColumn.id}`,
        label: customColumn.title,
        width: 220,
        minWidth: 140,
        customColumn,
      }
      const insertAt = result.findIndex((item) => item.key === customColumn.after_column)
      result.splice(insertAt >= 0 ? insertAt + 1 : Math.max(0, result.length - 1), 0, column)
    }
    return result
  }, [customColumns])
  const approvedCount = useMemo(
    () => props.project.shots.filter((shot) => shot.review_status === 'approved').length,
    [props.project.shots],
  )
  const dirtyPromptCount = useMemo(
    () => props.project.shots.filter((shot) => shot.prompt_dirty).length,
    [props.project.shots],
  )
  const filteredShots = useMemo(() => {
    if (filter === 'all') return props.project.shots
    if (filter === 'not_uploaded') return props.project.shots.filter((shot) => shot.versions.length === 0)
    if (filter.startsWith('tier_')) return props.project.shots.filter((shot) => shot.tier?.toLowerCase() === filter.slice(-1))
    if (filter === 'marker_any') return props.project.shots.filter((shot) => Boolean(shot.marker_color))
    if (filter.startsWith('marker_')) return props.project.shots.filter((shot) => shot.marker_color === filter.replace('marker_', ''))
    return props.project.shots.filter((shot) => shot.review_status === filter)
  }, [filter, props.project.shots])
  const visibleTableColumns = useMemo(() => allColumns.filter((column) =>
    column.key === 'actions'
    || ('customColumn' in column && visibleCustomColumns[column.customColumn.id] !== false)
    || visibleColumns[column.key as ToggleColumnKey]
  ), [allColumns, visibleColumns, visibleCustomColumns])
  const tableWidth = useMemo(
    () => visibleTableColumns.reduce((sum, column) => sum + ('customColumn' in column ? column.width : columnWidths[column.key]), 0),
    [columnWidths, visibleTableColumns],
  )

  const addCustomColumnAfter = async (afterColumn: string) => {
    const title = window.prompt('新列名称', '备注')
    if (!title?.trim()) return
    const column: CustomColumn = {
      id: `col_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      title: title.trim(),
      after_column: afterColumn,
      created_at: new Date().toISOString(),
    }
    await props.onSaveCustomColumns([...customColumns, column])
  }

  const scrollTable = (direction: 'left' | 'right') => {
    const wrap = tableWrapRef.current
    if (!wrap) return
    wrap.scrollBy({ left: direction === 'left' ? -420 : 420, behavior: 'smooth' })
  }

  const syncHorizontalScroll = (source: 'table' | 'proxy') => {
    const tableWrap = tableWrapRef.current
    const proxy = scrollProxyRef.current
    if (!tableWrap || !proxy) return
    if (source === 'table') {
      if (proxy.scrollLeft !== tableWrap.scrollLeft) proxy.scrollLeft = tableWrap.scrollLeft
      return
    }
    if (tableWrap.scrollLeft !== proxy.scrollLeft) tableWrap.scrollLeft = proxy.scrollLeft
  }

  const toggleColumn = (columnKey: ToggleColumnKey) => {
    setVisibleColumns((current) => ({ ...current, [columnKey]: !current[columnKey] }))
  }

  const toggleCustomColumn = (columnId: string) => {
    setVisibleCustomColumns((current) => ({ ...current, [columnId]: current[columnId] === false }))
  }

  const deleteCustomColumn = async (column: CustomColumn) => {
    if (!window.confirm(`删除自定义列「${column.title}」？这一列里的临时反馈会一起从表格隐藏。`)) return
    await props.onSaveCustomColumns(customColumns.filter((item) => item.id !== column.id))
    setVisibleCustomColumns((current) => {
      const next = { ...current }
      delete next[column.id]
      return next
    })
  }

  const openTextEditor = (shot: Shot, field: LongTextField) => {
    const titleMap: Record<LongTextField, string> = {
      script_text: '剧本',
      description: '镜头内容',
      prompt: '生成提示词',
      director_note: '导演意见',
    }
    const rawValue = shot[field] ?? ''
    setTextEditor({
      shotId: shot.id,
      field,
      title: `${shot.shot_code} · ${titleMap[field]}`,
      draft: field === 'prompt' ? formatPromptForReading(rawValue) : rawValue,
    })
  }

  const saveTextEditor = async () => {
    if (!textEditor) return
    const shot = props.project.shots.find((item) => item.id === textEditor.shotId)
    if (!shot) return
    await props.onUpdateShot(shot, { [textEditor.field]: textEditor.draft } as Partial<Shot>)
    setTextEditor(null)
  }

  const startColumnResize = (columnKey: ColumnKey, event: ReactMouseEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const column = columns.find((item) => item.key === columnKey)
    if (!column) return
    const startX = event.clientX
    const startWidth = columnWidths[columnKey]

    const resize = (moveEvent: MouseEvent) => {
      const nextWidth = Math.max(column.minWidth, startWidth + moveEvent.clientX - startX)
      setColumnWidths((current) => ({ ...current, [columnKey]: nextWidth }))
    }
    const stopResize = () => {
      window.removeEventListener('mousemove', resize)
      window.removeEventListener('mouseup', stopResize)
      document.body.classList.remove('is-column-resizing')
    }

    document.body.classList.add('is-column-resizing')
    window.addEventListener('mousemove', resize)
    window.addEventListener('mouseup', stopResize)
  }

  const startRowResize = (shotId: string, event: ReactMouseEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const row = event.currentTarget.closest('tr')?.previousElementSibling as HTMLTableRowElement | null
    if (!row) return
    const startY = event.clientY
    const startHeight = row.getBoundingClientRect().height

    const resize = (moveEvent: MouseEvent) => {
      const nextHeight = Math.max(64, startHeight + moveEvent.clientY - startY)
      setRowHeights((current) => ({ ...current, [shotId]: nextHeight }))
    }
    const stopResize = () => {
      window.removeEventListener('mousemove', resize)
      window.removeEventListener('mouseup', stopResize)
      document.body.classList.remove('is-row-resizing')
    }

    document.body.classList.add('is-row-resizing')
    window.addEventListener('mousemove', resize)
    window.addEventListener('mouseup', stopResize)
  }

  const uploadFromInput = (shot: Shot, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) props.onUpload(shot, file)
    event.target.value = ''
  }

  const openMarkerMenu = (shot: Shot, event: ReactMouseEvent<HTMLElement>) => {
    if (!props.canReview || isEditableContextTarget(event.target)) return
    event.preventDefault()
    event.stopPropagation()
    setMarkerMenu({ shotId: shot.id, x: event.clientX, y: event.clientY })
    props.onSelectShot(shot.id)
  }

  const setMarkerColor = async (shot: Shot, color: MarkerColor | '') => {
    const targets = selectedShotIds.includes(shot.id) && selectedShots.length > 1 ? selectedShots : [shot]
    for (const target of targets) {
      await props.onUpdateShot(target, { marker_color: color })
    }
    setMarkerMenu(null)
    if (targets.length > 1) {
      setSelectedShotIds([])
      setLastSelectedShotId(undefined)
    }
  }

  const dropFile = (shot: Shot, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    dragDepthRef.current[shot.id] = 0
    setDragShotId(undefined)
    const file = [...event.dataTransfer.files].find((item) => item.type.startsWith('image/'))
    if (file) props.onUpload(shot, file)
  }

  const enterUploadZone = (shotId: string) => {
    dragDepthRef.current[shotId] = (dragDepthRef.current[shotId] ?? 0) + 1
    setDragShotId(shotId)
  }

  const leaveUploadZone = (shotId: string) => {
    dragDepthRef.current[shotId] = Math.max(0, (dragDepthRef.current[shotId] ?? 0) - 1)
    if (dragDepthRef.current[shotId] === 0) setDragShotId((current) => current === shotId ? undefined : current)
  }

  useEffect(() => {
    const clearDrag = () => {
      dragDepthRef.current = {}
      setDragShotId(undefined)
    }
    window.addEventListener('drop', clearDrag)
    window.addEventListener('dragend', clearDrag)
    return () => {
      window.removeEventListener('drop', clearDrag)
      window.removeEventListener('dragend', clearDrag)
    }
  }, [])

  useEffect(() => {
    setVisibleCustomColumns((current) => {
      const next: Record<string, boolean> = {}
      for (const column of customColumns) {
        next[column.id] = current[column.id] ?? true
      }
      return next
    })
  }, [customColumns])

  useEffect(() => {
    if (!markerMenu) return
    const close = () => setMarkerMenu(null)
    window.addEventListener('click', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [markerMenu])

  const markerMenuShot = markerMenu ? props.project.shots.find((shot) => shot.id === markerMenu.shotId) : undefined
  const selectedShots = selectedShotIds
    .map((shotId) => props.project.shots.find((shot) => shot.id === shotId))
    .filter((shot): shot is Shot => Boolean(shot))

  const selectShotForBatch = (shot: Shot, event: ReactMouseEvent<HTMLTableRowElement>) => {
    props.onSelectShot(shot.id)
    if (!props.canReview) return
    if (!event.shiftKey && !event.ctrlKey && !event.metaKey) {
      setLastSelectedShotId(shot.id)
      return
    }
    event.preventDefault()
    if (event.shiftKey && lastSelectedShotId) {
      const start = filteredShots.findIndex((item) => item.id === lastSelectedShotId)
      const end = filteredShots.findIndex((item) => item.id === shot.id)
      if (start >= 0 && end >= 0) {
        const [from, to] = start < end ? [start, end] : [end, start]
        setSelectedShotIds(filteredShots.slice(from, to + 1).map((item) => item.id))
      }
    } else if (event.shiftKey) {
      setSelectedShotIds([shot.id])
      setLastSelectedShotId(shot.id)
    } else {
      setSelectedShotIds((current) => current.includes(shot.id)
        ? current.filter((id) => id !== shot.id)
        : [...current, shot.id])
      setLastSelectedShotId(shot.id)
    }
  }

  const setBatchMarkerColor = async (color: MarkerColor | '') => {
    const targets = selectedShots
    for (const shot of targets) {
      await props.onUpdateShot(shot, { marker_color: color })
    }
    setSelectedShotIds([])
    setLastSelectedShotId(undefined)
  }

  return (
    <section className="review-section">
      <div className="review-compact-toolbar">
        {props.compactNav}
        <div>
          <h2>审核表格</h2>
          <p>{props.project.shots.length} 镜头 · 已通过 {approvedCount} · 显示 {filteredShots.length}</p>
        </div>
        <label className="review-filter-select">
          <span>筛选</span>
          <select value={filter} onChange={(event) => setFilter(event.target.value as ReviewFilter)}>
            <option value="all">全部</option>
            {statusOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            <option value="not_uploaded">未上传图</option>
            <option value="tier_s">S 级</option>
            <option value="tier_a">A 级</option>
            <option value="tier_b">B 级</option>
            <option value="tier_c">C 级</option>
            <option value="marker_any">有颜色组</option>
            {markerColors.map((item) => <option key={item.value} value={`marker_${item.value}`}>{item.label}</option>)}
          </select>
        </label>
        {props.canReview && selectedShotIds.length > 0 && (
          <div className="batch-marker-toolbar" onClick={(event) => event.stopPropagation()}>
            <span>已选 {selectedShotIds.length} 个</span>
            {markerColors.map((item) => (
              <button
                key={item.value}
                className="marker-swatch compact"
                style={{ '--marker-color': `var(--marker-${item.value})` } as CSSProperties}
                title={item.label}
                onClick={() => { void setBatchMarkerColor(item.value) }}
              />
            ))}
            <button className="marker-clear-button compact" onClick={() => { void setBatchMarkerColor('') }}>清除</button>
          </div>
        )}
        {props.canRegeneratePrompts && (
          <button
            className="primary-button compact prompt-regenerate-button"
            disabled={!dirtyPromptCount || props.regeneratingPrompts}
            onClick={() => { void props.onRegeneratePrompts() }}
            title={dirtyPromptCount ? '根据已修改的镜头内容批量更新生成提示词' : '当前没有待更新的提示词'}
          >
            {props.regeneratingPrompts
              ? '更新中...'
              : dirtyPromptCount
                ? `更新提示词（${dirtyPromptCount}）`
                : '提示词已同步'}
          </button>
        )}
        <div className="review-column-toggles compact" aria-label="列显示开关">
          <button className="icon-column-button" title="向左移动" onClick={() => scrollTable('left')}>←</button>
          <button className="icon-column-button" title="向右移动" onClick={() => scrollTable('right')}>→</button>
          {toggleColumns.map((column) => (
            <button
              key={column.key}
              className={visibleColumns[column.key] ? 'column-toggle active' : 'column-toggle'}
              onClick={() => toggleColumn(column.key)}
              title={visibleColumns[column.key] ? '点击隐藏这一列' : '点击显示这一列'}
            >
              {column.label}
            </button>
          ))}
          {customColumns.map((column) => {
            const isVisible = visibleCustomColumns[column.id] !== false
            return (
              <span
                key={column.id}
                className="custom-column-toggle-wrap"
              >
                <button
                  className={isVisible ? 'column-toggle custom active' : 'column-toggle custom'}
                  onClick={() => toggleCustomColumn(column.id)}
                  title={isVisible ? '点击隐藏这一列' : '点击显示这一列'}
                >
                  {column.title}
                </button>
                <button
                  className="delete-custom-column-button"
                  title="删除这个自定义列"
                  onClick={(event) => {
                    event.stopPropagation()
                    void deleteCustomColumn(column)
                  }}
                >
                  <X size={10} />
                </button>
              </span>
            )
          })}
        </div>
      </div>
      <div className="review-table-wrap" ref={tableWrapRef} onScroll={() => syncHorizontalScroll('table')}>
        <table className="review-table" style={{ width: tableWidth, minWidth: tableWidth }}>
          <colgroup>
            {visibleTableColumns.map((column) => (
              <col key={column.key} style={{ width: 'customColumn' in column ? column.width : columnWidths[column.key] }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {visibleTableColumns.map((column) => (
                <th key={column.key}>
                  <span className="th-label">{column.label}</span>
                  {column.key !== 'actions' && !('customColumn' in column) && (
                    <span
                      className="column-resize-handle"
                      title="拖动调整列宽"
                      aria-hidden="true"
                      onMouseDown={(event) => startColumnResize(column.key, event)}
                    />
                  )}
                  {column.key !== 'actions' && (
                    <button
                      className="add-column-button"
                      title="在右侧新增反馈列"
                      onClick={(event) => {
                        event.stopPropagation()
                        void addCustomColumnAfter(String(column.key))
                      }}
                    >
                      <Plus size={13} />
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredShots.map((shot) => {
              const approvedVersions = (shot.approved_versions?.length ? shot.approved_versions : shot.approved_version ? [shot.approved_version] : [])
              const approved = shot.versions.filter((version) => approvedVersions.includes(version.version))
              const previewItems = shot.versions.map((version) => ({
                src: mediaUrl(props.project.id, shot.id, version.filename),
                title: `${shot.shot_code} v${version.version}`,
              }))
              const renderCell = (column: TableColumn) => {
                if ('customColumn' in column) {
                  return (
                    <td key={column.key}>
                      <EditableArea
                        value={shot.custom_cells?.[column.customColumn.id] ?? ''}
                        disabled={false}
                        placeholder={column.customColumn.title}
                        onCommit={(value) => props.onUpdateShot(shot, {
                          custom_cells: { ...(shot.custom_cells ?? {}), [column.customColumn.id]: value },
                        })}
                      />
                    </td>
                  )
                }
                switch (column.key) {
                  case 'shot':
                    return (
                      <td key={column.key}>
                        <span className="shot-code-stack">
                          <MarkerDot
                            color={shot.marker_color}
                            editable={props.canReview}
                            onOpen={(event) => openMarkerMenu(shot, event)}
                          />
                          <TierBadge
                            tier={shot.tier}
                            editable={props.canReview}
                            onChange={(next) => props.onUpdateShot(shot, { tier: next })}
                          >
                            <EditableCell
                              value={shot.shot_code}
                              disabled={!props.canReview}
                              onCommit={(value) => props.onUpdateShot(shot, { shot_code: value })}
                            />
                          </TierBadge>
                        </span>
                      </td>
                    )
                  case 'scene':
                    return (
                      <td key={column.key}>
                        <EditableCell
                          value={shot.scene}
                          disabled={!props.canReview}
                          placeholder="场景"
                          onCommit={(value) => props.onUpdateShot(shot, { scene: value })}
                        />
                      </td>
                    )
                  case 'script':
                    return (
                      <td key={column.key}>
                        <EditableArea
                          value={shot.script_text}
                          disabled={!props.canReview}
                          placeholder="剧本内容"
                          onCommit={(value) => props.onUpdateShot(shot, { script_text: value })}
                          onOpen={() => openTextEditor(shot, 'script_text')}
                        />
                      </td>
                    )
                  case 'description':
                    return (
                      <td key={column.key}>
                        <EditableArea
                          value={shot.description}
                          disabled={!props.canReview}
                          placeholder="镜头内容"
                          onCommit={(value) => props.onUpdateShot(shot, { description: value })}
                          onOpen={() => openTextEditor(shot, 'description')}
                        />
                      </td>
                    )
                  case 'prompt':
                    return (
                      <td key={column.key}>
                        {shot.prompt_dirty && <span className="dirty-prompt-badge">待更新</span>}
                        <AutoSaveArea
                          value={shot.prompt}
                          disabled={!props.canEditPrompt}
                          placeholder="AI 生成提示词"
                          format="prompt"
                          onSave={(value) => props.onUpdateShot(shot, { prompt: value })}
                          onOpen={() => openTextEditor(shot, 'prompt')}
                        />
                      </td>
                    )
                  case 'versions':
                    return (
                      <td key={column.key}>
                        <div
                          className={dragShotId === shot.id ? 'upload-drop active' : 'upload-drop'}
                          onDragOver={(event) => {
                            event.preventDefault()
                            setDragShotId(shot.id)
                          }}
                          onDragEnter={() => enterUploadZone(shot.id)}
                          onDragLeave={() => leaveUploadZone(shot.id)}
                          onDrop={(event) => dropFile(shot, event)}
                        >
                          <div className="version-strip">
                            {shot.versions.map((version) => (
                              <VersionThumb
                                key={version.version}
                                projectId={props.project.id}
                                shot={shot}
                                version={version}
                                previewItems={previewItems}
                                onPreview={props.onPreview}
                                onDelete={props.onDeleteVersion}
                                onApprove={props.onApprove}
                                canDelete={props.canDeleteVersion(version)}
                                canReview={props.canReview}
                              />
                            ))}
                            {props.canUpload && (
                              <label className="upload-button" title="上传候选图" onClick={(event) => event.stopPropagation()}>
                                <Upload size={18} />
                                <span>上传</span>
                                <input type="file" accept="image/*" onChange={(event) => uploadFromInput(shot, event)} />
                              </label>
                            )}
                          </div>
                        </div>
                      </td>
                    )
                  case 'note':
                    return (
                      <td key={column.key}>
                        <EditableArea
                          value={shot.director_note}
                          disabled={!props.canReview}
                          placeholder="导演意见"
                          onCommit={(value) => props.onUpdateShot(shot, { director_note: value })}
                          onOpen={() => openTextEditor(shot, 'director_note')}
                        />
                      </td>
                    )
                  case 'approved':
                    return (
                      <td key={column.key}>
                        {approved.length ? (
                          <div className="approved-strip">
                            {approved.map((version) => (
                              <ApprovedThumb
                                key={version.version}
                                projectId={props.project.id}
                                shot={shot}
                                version={version}
                                previewItems={previewItems}
                                onPreview={props.onPreview}
                                onUnapprove={props.onUnapprove}
                                canReview={props.canReview}
                              />
                            ))}
                          </div>
                        ) : (
                          <span className="muted">未确认</span>
                        )}
                      </td>
                    )
                  case 'status':
                    return (
                      <td key={column.key}>
                        {props.canReview ? (
                          <select
                            value={shot.review_status}
                            onChange={(event) => props.onUpdateShot(shot, { review_status: event.target.value as ReviewStatus })}
                          >
                            {statusOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                          </select>
                        ) : (
                          <span className={`status-pill ${shot.review_status}`}>{statusLabel(shot.review_status)}</span>
                        )}
                      </td>
                    )
                  case 'actions':
                    return (
                      <td key={column.key}>
                        {props.canReview && (
                          <button className="danger-button" title="删除镜头" onClick={(event) => { event.stopPropagation(); props.onDeleteShot(shot) }}>
                            <Trash2 size={15} />
                          </button>
                        )}
                      </td>
                    )
                }
              }
              return (
                <Fragment key={shot.id}>
                <tr
                  className={`${shot.review_status === 'approved' ? 'approved-row' : ''}${markerClass(shot.marker_color)}${selectedShotIds.includes(shot.id) ? ' batch-selected' : ''}`.trim() || undefined}
                  style={rowHeights[shot.id] ? {
                    height: rowHeights[shot.id],
                    '--review-row-height': `${rowHeights[shot.id]}px`,
                  } as CSSProperties : undefined}
                    onContextMenu={(event) => openMarkerMenu(shot, event)}
	                  onClick={(event) => selectShotForBatch(shot, event)}
	                >
	                  {visibleTableColumns.map((column) => renderCell(column))}
	                </tr>
                <tr className="insert-shot-row">
                    <td colSpan={visibleTableColumns.length}>
                      <span
                        className="row-resize-handle"
                        title="拖动调整行高"
                        onMouseDown={(event) => startRowResize(shot.id, event)}
                      />
                      {props.canReview && (
                        <button
                          className="insert-shot-button"
                          title={`在镜头 ${shot.shot_code} 下方新增镜头`}
                          onClick={(event) => {
                            event.stopPropagation()
                            props.onCreateShot(shot)
                          }}
                        >
                          <Plus size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                </Fragment>
              )
            })}
            {!filteredShots.length && (
              <tr>
                <td colSpan={visibleTableColumns.length}>
                  <div className="empty-state">当前筛选下没有镜头</div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div
        className="review-scrollbar-wrap"
        ref={scrollProxyRef}
        onScroll={() => syncHorizontalScroll('proxy')}
        aria-label="审核表格横向滚动条"
      >
        <div className="review-scrollbar-spacer" style={{ width: tableWidth }} />
      </div>
      {textEditor && (
        <TextEditorDrawer
          title={textEditor.title}
          value={textEditor.draft}
          readOnly={
            (textEditor.field === 'prompt' && !props.canEditPrompt)
            || (textEditor.field !== 'prompt' && !props.canReview)
          }
          onChange={(draft) => setTextEditor((current) => current ? { ...current, draft } : current)}
          onClose={() => setTextEditor(null)}
          onSave={saveTextEditor}
        />
      )}
      {markerMenu && markerMenuShot && (
        <div
          className="marker-menu"
          style={{ left: markerMenu.x, top: markerMenu.y } as CSSProperties}
          onClick={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="marker-menu-title">颜色标记</div>
          <div className="marker-menu-colors">
            {markerColors.map((item) => (
              <button
                key={item.value}
                className={markerMenuShot.marker_color === item.value ? 'marker-swatch active' : 'marker-swatch'}
                style={{ '--marker-color': `var(--marker-${item.value})` } as CSSProperties}
                title={item.label}
                onClick={() => { void setMarkerColor(markerMenuShot, item.value) }}
              />
            ))}
          </div>
          <button className="marker-clear-button" onClick={() => { void setMarkerColor(markerMenuShot, '') }}>
            清除颜色
          </button>
        </div>
      )}
    </section>
  )
}

function MarkerDot({ color, editable, onOpen }: {
  color?: string
  editable: boolean
  onOpen: (event: ReactMouseEvent<HTMLButtonElement>) => void
}) {
  const hasColor = markerColors.some((item) => item.value === color)
  return (
    <button
      type="button"
      className={`marker-dot${hasColor ? ` has-marker marker-${color}` : ''}${editable ? ' editable' : ''}`}
      title={hasColor ? '颜色标记' : editable ? '设置颜色标记' : '无颜色标记'}
      onClick={(event) => {
        if (!editable) return
        onOpen(event)
      }}
      aria-label="颜色标记"
    />
  )
}

function TierBadge({ tier, editable, onChange, children }: {
  tier?: string
  editable: boolean
  onChange: (next: 'S' | 'A' | 'B' | 'C' | undefined) => void
  children: React.ReactNode
}) {
  const TIER_COLORS: Record<string, string> = {
    S: 'rgba(239,68,68,0.5)',
    A: 'rgba(249,115,22,0.45)',
    B: 'rgba(59,130,246,0.4)',
    C: 'rgba(107,114,128,0.3)',
  }
  const color = tier ? TIER_COLORS[tier] : undefined

  const handleClick = () => {
    if (!editable) return
    const cycle = ['S', 'A', 'B', 'C'] as const
    const idx = tier ? cycle.indexOf(tier as typeof cycle[number]) : -1
    if (idx >= 0 && idx < 3) {
      onChange(cycle[idx + 1])
    } else {
      onChange(undefined)
    }
  }

  return (
    <span className="tier-shot-wrapper">
      <span
        className={`tier-indicator${editable ? ' editable' : ''}`}
        style={color ? { backgroundColor: color } : undefined}
        onClick={handleClick}
        title={tier ? `${tier} 级${editable ? ' — 点击切换' : ''}` : (editable ? '点击设置等级' : '')}
      />
      {children}
    </span>
  )
}

function EditableCell({ value, disabled, placeholder, onCommit }: {
  value: string
  disabled: boolean
  placeholder?: string
  onCommit: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <input
      className="cell-input"
      disabled={disabled}
      value={draft}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
    />
  )
}

function TextEditorDrawer({ title, value, readOnly, onChange, onClose, onSave }: {
  title: string
  value: string
  readOnly: boolean
  onChange: (value: string) => void
  onClose: () => void
  onSave: () => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const save = async () => {
    if (readOnly) {
      onClose()
      return
    }
    setSaving(true)
    try {
      await onSave()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="text-editor-backdrop" onClick={onClose}>
      <div className="text-editor-drawer" onClick={(event) => event.stopPropagation()}>
        <div className="text-editor-header">
          <div>
            <strong>{title}</strong>
            <span>{readOnly ? '查看完整内容' : '大文本编辑'}</span>
          </div>
          <button className="icon-button" title="关闭" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <textarea
          className="text-editor-area"
          value={value}
          readOnly={readOnly}
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="text-editor-actions">
          <button className="secondary-button" onClick={onClose}>取消</button>
          <button className="primary-button" disabled={saving} onClick={save}>
            {readOnly ? '关闭' : saving ? '保存中' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ExpandButton({ disabled, onOpen }: { disabled: boolean; onOpen?: () => void }) {
  if (!onOpen) return null
  return (
    <button
      type="button"
      className="long-text-expand-button"
      title={disabled ? '查看完整内容' : '放大编辑'}
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
    >
      <Maximize2 size={14} />
    </button>
  )
}

function EditableArea({ value, disabled, placeholder, onCommit, onOpen }: {
  value: string
  disabled: boolean
  placeholder?: string
  onCommit: (value: string) => void
  onOpen?: () => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <div className="long-text-cell-wrap">
      <textarea
        className="cell-textarea"
        disabled={disabled}
        value={draft}
        rows={textareaRows(draft)}
        placeholder={placeholder}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => draft !== value && onCommit(draft)}
      />
      <ExpandButton disabled={disabled} onOpen={onOpen} />
    </div>
  )
}

function AutoSaveArea({ value, disabled, placeholder, format, onSave, onOpen }: {
  value: string
  disabled: boolean
  placeholder?: string
  format?: 'prompt'
  onSave: (value: string) => Promise<unknown> | void
  onOpen?: () => void
}) {
  const [draft, setDraft] = useState(value)
  const [status, setStatus] = useState<'idle' | 'editing' | 'saving' | 'saved' | 'error'>('idle')
  const latestValue = useRef(value)
  useEffect(() => {
    latestValue.current = value
    setDraft(value)
    setStatus('idle')
  }, [value])

  const save = async (next: string) => {
    if (disabled || next === latestValue.current) return
    setStatus('saving')
    try {
      await onSave(next)
      latestValue.current = next
      setStatus('saved')
    } catch {
      setStatus('error')
    }
  }

  useEffect(() => {
    if (disabled || draft === latestValue.current) return
    setStatus('editing')
    const timer = window.setTimeout(() => { void save(draft) }, 800)
    return () => window.clearTimeout(timer)
  }, [draft, disabled])

  const label = status === 'editing' ? '编辑中' : status === 'saving' ? '保存中' : status === 'saved' ? '已保存' : status === 'error' ? '保存失败' : ''

  if (disabled) {
    const formatted = format === 'prompt' ? formatPromptForReading(value) : value
    return (
      <div className="long-text-cell-wrap">
        <textarea
          className="cell-textarea compact-reading-textarea"
          disabled
          value={formatted}
          rows={textareaRows(formatted)}
          placeholder={placeholder}
        />
        <ExpandButton disabled={disabled} onOpen={onOpen} />
      </div>
    )
  }

  return (
    <div className="autosave-cell">
      <div className="long-text-cell-wrap">
        <textarea
          className="cell-textarea"
          disabled={disabled}
          value={format === 'prompt' ? formatPromptForReading(draft) : draft}
          rows={textareaRows(format === 'prompt' ? formatPromptForReading(draft) : draft)}
          placeholder={placeholder}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => { void save(draft) }}
        />
        <ExpandButton disabled={disabled} onOpen={onOpen} />
      </div>
      {label && <span className={`autosave-status ${status}`}>{label}</span>}
    </div>
  )
}

interface VersionThumbProps {
  projectId: string
  shot: Shot
  version: ShotVersion
  previewItems: PreviewImageItem[]
  onPreview: ReviewTableProps['onPreview']
  onDelete: ReviewTableProps['onDeleteVersion']
  onApprove: ReviewTableProps['onApprove']
  canDelete: boolean
  canReview: boolean
}

function VersionThumb({ projectId, shot, version, previewItems, onPreview, onDelete, onApprove, canDelete, canReview }: VersionThumbProps) {
  const src = mediaUrl(projectId, shot.id, version.filename)
  const drag = useImageDragAsset({ url: src, mime: '', name: version.original_name })
  const previewIndex = previewItems.findIndex((item) => item.src === src)
  return (
    <div className="version-thumb">
      <img
        draggable
        src={src}
        alt={`v${version.version}`}
        onDragStart={drag.onDragStart}
        onPointerEnter={drag.onPointerEnter}
        onPointerDown={drag.onPointerDown}
        onDoubleClick={() => onPreview(src, `${shot.shot_code} v${version.version}`, previewItems, previewIndex)}
      />
      <div className="thumb-actions">
        {canDelete && (
          <button title="删除候选图" onClick={(event) => { event.stopPropagation(); onDelete(shot, version.version) }}>
            <X size={15} />
          </button>
        )}
        {canReview && (
          <button title="设为确认" onClick={(event) => { event.stopPropagation(); onApprove(shot, version.version) }}>
            <Check size={15} />
          </button>
        )}
      </div>
    </div>
  )
}

interface ApprovedThumbProps {
  projectId: string
  shot: Shot
  version: ShotVersion
  previewItems: PreviewImageItem[]
  onPreview: ReviewTableProps['onPreview']
  onUnapprove: ReviewTableProps['onUnapprove']
  canReview: boolean
}

function ApprovedThumb({ projectId, shot, version, previewItems, onPreview, onUnapprove, canReview }: ApprovedThumbProps) {
  const src = mediaUrl(projectId, shot.id, version.filename)
  const drag = useImageDragAsset({ url: src, mime: '', name: version.original_name })
  const previewIndex = previewItems.findIndex((item) => item.src === src)
  return (
    <div className="approved-thumb">
      <img
        draggable
        src={src}
        alt=""
        onDragStart={drag.onDragStart}
        onPointerEnter={drag.onPointerEnter}
        onPointerDown={drag.onPointerDown}
        onDoubleClick={() => onPreview(src, `${shot.shot_code} 确认版 v${version.version}`, previewItems, previewIndex)}
      />
      {canReview && (
        <button title="从确认分镜移除" onClick={(event) => { event.stopPropagation(); onUnapprove(shot, version.version) }}>
          <X size={15} />
        </button>
      )}
    </div>
  )
}
