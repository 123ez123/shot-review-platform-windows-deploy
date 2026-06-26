import { ChangeEvent, DragEvent, FormEvent, MouseEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Download, Image as ImageIcon, Music, Pencil, Scissors, Search, Trash2, UploadCloud, X } from 'lucide-react'
import {
  deleteGlobalAsset,
  listGlobalAssets,
  updateGlobalAsset,
  uploadGlobalAssets,
} from '../../api'
import type { GlobalAssetCategory, GlobalAssetItem, UserRole } from '../../types'
import { useImageDragAsset } from '../../hooks/useImageDragAsset'

const categories: Array<{ value: GlobalAssetCategory; label: string }> = [
  { value: 'character', label: '人物' },
  { value: 'scene', label: '场景' },
  { value: 'prop', label: '道具' },
  { value: 'reference', label: '参考图' },
  { value: 'ratio', label: '比例图' },
  { value: 'audio', label: '声音' },
]

const pageSize = 24

interface GlobalAssetLibraryProps {
  role?: UserRole
  onClose: () => void
}

interface PreviewState {
  asset: GlobalAssetItem
  crop?: CropRect
  cropFile?: { url: string; file: File; name: string }
}

interface CropRect {
  x: number
  y: number
  w: number
  h: number
}

export function GlobalAssetLibrary({ role, onClose }: GlobalAssetLibraryProps) {
  const queryClient = useQueryClient()
  const [category, setCategory] = useState<GlobalAssetCategory>('character')
  const [keyword, setKeyword] = useState('')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadName, setUploadName] = useState('')
  const [uploadTags, setUploadTags] = useState('')
  const [uploadDescription, setUploadDescription] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [editing, setEditing] = useState<GlobalAssetItem>()
  const [preview, setPreview] = useState<PreviewState>()
  const [viewer, setViewer] = useState<GlobalAssetItem>()
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const fileInput = useRef<HTMLInputElement | null>(null)

  const assetsQuery = useQuery({
    queryKey: ['global-assets', category, keyword],
    queryFn: () => listGlobalAssets({ category, q: keyword }),
  })
  const uploadMutation = useMutation({
    mutationFn: (files: File[]) => uploadGlobalAssets({ files, category, name: uploadName, tags: uploadTags, description: uploadDescription }),
    onSuccess: () => {
      setUploadName('')
      setUploadTags('')
      setUploadDescription('')
      queryClient.invalidateQueries({ queryKey: ['global-assets'] })
    },
  })
  const updateMutation = useMutation({
    mutationFn: (asset: GlobalAssetItem) => updateGlobalAsset(asset.id, {
      category: asset.category,
      name: asset.name,
      description: asset.description,
      tags: asset.tags.join('，'),
    }),
    onSuccess: () => {
      setEditing(undefined)
      queryClient.invalidateQueries({ queryKey: ['global-assets'] })
    },
  })
  const deleteMutation = useMutation({
    mutationFn: deleteGlobalAsset,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['global-assets'] }),
  })

  const assets = assetsQuery.data ?? []
  const visibleAssets = useMemo(() => assets.slice(0, visibleCount), [assets, visibleCount])
  const totalByCategory = useMemo(() => {
    const totals = new Map<GlobalAssetCategory, number>()
    for (const item of assets) totals.set(item.category, (totals.get(item.category) ?? 0) + 1)
    return totals
  }, [assets])

  useEffect(() => {
    setVisibleCount(pageSize)
  }, [category, keyword])

  const handleFiles = (files?: FileList | File[]) => {
    const picked = Array.from(files ?? []).filter((file) => file.type.startsWith('image/') || file.type.startsWith('audio/'))
    if (picked.length) uploadMutation.mutate(picked)
  }

  const submitUpload = (event: FormEvent) => {
    event.preventDefault()
    fileInput.current?.click()
  }

  const onDropUpload = (event: DragEvent<HTMLFormElement>) => {
    event.preventDefault()
    setDragOver(false)
    handleFiles(event.dataTransfer.files)
  }

  const canDelete = Boolean(role)

  return (
    <div className="asset-library-backdrop">
      <section className="asset-library-shell" aria-label="全局资产库">
        <header className="asset-library-header">
          <div>
            <h1>全局资产库</h1>
            <p>所有项目共用。图片和声音都可以拖到外部生成平台使用。</p>
          </div>
          <div className="asset-library-header-actions">
            <button className="primary-button" onClick={() => setUploadOpen((open) => !open)}>
              <UploadCloud size={16} />
              上传
            </button>
            <button className="icon-button" onClick={onClose} title="关闭资产库">
              <X size={20} />
            </button>
          </div>
        </header>

        {(uploadMutation.error || updateMutation.error || deleteMutation.error) && (
          <div className="error-banner">
            {uploadMutation.error?.message || updateMutation.error?.message || deleteMutation.error?.message}
          </div>
        )}

        <div className="asset-library-layout">
          <aside className="asset-library-sidebar">
            {categories.map((item) => (
              <button
                key={item.value}
                className={category === item.value ? 'asset-category active' : 'asset-category'}
                onClick={() => setCategory(item.value)}
              >
                <span>{item.label}</span>
                <small>{totalByCategory.get(item.value) ?? ''}</small>
              </button>
            ))}
          </aside>

          <main className="asset-library-main">
            <div className="asset-library-tools">
              <label className="asset-search">
                <Search size={16} />
                <input value={keyword} placeholder="搜索名称、标签、上传人" onChange={(event) => setKeyword(event.target.value)} />
              </label>
              <span className="muted">{assets.length} 个资产 · 当前显示 {visibleAssets.length}</span>
            </div>

            {uploadOpen && (
              <form
                className={dragOver ? 'asset-upload-panel active' : 'asset-upload-panel'}
                onSubmit={submitUpload}
                onDragOver={(event) => { event.preventDefault(); setDragOver(true) }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDropUpload}
              >
                <div>
                  <strong>上传到 {categoryLabel(category)}</strong>
                  <p>可以点按钮选择文件，也可以把图片或声音拖到这里。</p>
                </div>
                <div className="asset-upload-fields">
                  <input value={uploadName} placeholder="名称（可空，默认用文件名）" onChange={(event) => setUploadName(event.target.value)} />
                  <input value={uploadTags} placeholder="标签，用逗号隔开" onChange={(event) => setUploadTags(event.target.value)} />
                  <input value={uploadDescription} placeholder="备注说明" onChange={(event) => setUploadDescription(event.target.value)} />
                </div>
                <button className="primary-button" type="submit" disabled={uploadMutation.isPending}>
                  <UploadCloud size={16} />
                  {uploadMutation.isPending ? '上传中' : '选择文件'}
                </button>
                <input
                  ref={fileInput}
                  hidden
                  multiple
                  type="file"
                  accept="image/*,audio/*"
                  onChange={(event: ChangeEvent<HTMLInputElement>) => {
                    handleFiles(event.target.files ?? undefined)
                    event.target.value = ''
                  }}
                />
              </form>
            )}

            {assetsQuery.isLoading ? (
              <div className="empty-state">读取资产库中</div>
            ) : assets.length === 0 ? (
              <div className="empty-state">当前分类还没有资产。可以先上传图片或声音。</div>
            ) : (
              <div className="asset-grid">
                {visibleAssets.map((asset) => (
                  <AssetCard
                    key={asset.id}
                    asset={asset}
                    canDelete={canDelete}
                    deleting={deleteMutation.isPending}
                    onPreview={() => setViewer(asset)}
                    onCrop={() => setPreview({ asset })}
                    onEdit={() => setEditing(asset)}
                    onDelete={() => {
                      if (window.confirm(`删除资产「${asset.name}」？`)) deleteMutation.mutate(asset.id)
                    }}
                  />
                ))}
                {visibleCount < assets.length && (
                  <button className="asset-load-more" onClick={() => setVisibleCount((count) => count + pageSize)}>
                    加载更多资产（还剩 {assets.length - visibleCount} 个）
                  </button>
                )}
              </div>
            )}
          </main>
        </div>
      </section>

      {editing && (
        <EditAssetDialog
          asset={editing}
          onCancel={() => setEditing(undefined)}
          onChange={setEditing}
          onSave={() => updateMutation.mutate(editing)}
          saving={updateMutation.isPending}
        />
      )}

      {preview && (
        <AssetPreview
          preview={preview}
          onChange={setPreview}
          onClose={() => setPreview(undefined)}
        />
      )}

      {viewer && (
        <ImmersiveImageViewer
          asset={viewer}
          onClose={() => setViewer(undefined)}
        />
      )}
    </div>
  )
}

function categoryLabel(category: GlobalAssetCategory) {
  return categories.find((item) => item.value === category)?.label ?? category
}

async function writeImageToClipboard(file: File) {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('当前浏览器不支持直接复制图片，可以先下载原图再拖拽。')
  }
  let blob: Blob = file
  let type = file.type || 'image/png'
  if (type === 'image/jpg') type = 'image/jpeg'

  // 剪贴板对图片格式比较挑剔：不支持的格式先转成 PNG，保证 RunningHub 粘贴时更容易识别。
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) {
    const bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('图片复制失败，请先下载原图再拖拽。')
    context.drawImage(bitmap, 0, 0)
    blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error('图片复制失败，请先下载原图再拖拽。')), 'image/png')
    })
    type = 'image/png'
  }

  await navigator.clipboard.write([
    new ClipboardItem({ [type]: blob }),
  ])
}

function EditAssetDialog(props: {
  asset: GlobalAssetItem
  saving: boolean
  onChange: (asset: GlobalAssetItem) => void
  onCancel: () => void
  onSave: () => void
}) {
  const { asset, onChange } = props
  return (
    <div className="modal-backdrop">
      <div className="asset-edit-dialog">
        <div className="prompt-settings-header">
          <strong>编辑资产</strong>
          <button className="icon-button" onClick={props.onCancel}><X size={18} /></button>
        </div>
        <div className="asset-edit-body">
          <label>
            <span>分类</span>
            <select
              value={asset.category}
              onChange={(event) => onChange({ ...asset, category: event.target.value as GlobalAssetCategory })}
              disabled={asset.media_type === 'audio'}
            >
              {categories.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>名称</span>
            <input value={asset.name} onChange={(event) => onChange({ ...asset, name: event.target.value })} />
          </label>
          <label>
            <span>标签</span>
            <input value={asset.tags.join('，')} onChange={(event) => onChange({ ...asset, tags: event.target.value.split(/[,\n，、]/).map((item) => item.trim()).filter(Boolean) })} />
          </label>
          <label>
            <span>备注</span>
            <textarea value={asset.description} onChange={(event) => onChange({ ...asset, description: event.target.value })} />
          </label>
        </div>
        <div className="settings-actions">
          <button className="secondary-button" onClick={props.onCancel}>取消</button>
          <button className="primary-button" disabled={props.saving} onClick={props.onSave}>{props.saving ? '保存中' : '保存'}</button>
        </div>
      </div>
    </div>
  )
}

function ImmersiveImageViewer({ asset, onClose }: { asset: GlobalAssetItem; onClose: () => void }) {
  const drag = useImageDragAsset({ url: asset.url, mime: asset.mime_type, name: asset.original_name })
  return (
    <div className="asset-immersive-backdrop" onClick={onClose}>
      <button className="asset-immersive-close" onClick={onClose} title="关闭看图">
        <X size={22} />
      </button>
      <img
        src={asset.url}
        alt={asset.name}
        draggable
        onClick={(event) => event.stopPropagation()}
        onDragStart={drag.onDragStart}
        onPointerEnter={drag.onPointerEnter}
        onPointerDown={drag.onPointerDown}
      />
    </div>
  )
}

function AssetPreview(props: {
  preview: PreviewState
  onChange: (preview: PreviewState) => void
  onClose: () => void
}) {
  const imageRef = useRef<HTMLImageElement | null>(null)
  const dragStart = useRef<{ x: number; y: number } | null>(null)
  const { asset, crop, cropFile } = props.preview
  const drag = useImageDragAsset({ url: asset.url, mime: asset.mime_type, name: asset.original_name })

  const pointInImage = (event: MouseEvent<HTMLImageElement>) => {
    const img = imageRef.current
    if (!img) return { x: 0, y: 0 }
    const rect = img.getBoundingClientRect()
    const x = Math.max(0, Math.min(img.naturalWidth, ((event.clientX - rect.left) / rect.width) * img.naturalWidth))
    const y = Math.max(0, Math.min(img.naturalHeight, ((event.clientY - rect.top) / rect.height) * img.naturalHeight))
    return { x, y }
  }

  const startCrop = (event: MouseEvent<HTMLImageElement>) => {
    const start = pointInImage(event)
    dragStart.current = start
    props.onChange({ asset, crop: { x: start.x, y: start.y, w: 1, h: 1 } })
  }

  const moveCrop = (event: MouseEvent<HTMLImageElement>) => {
    if (!dragStart.current) return
    const point = pointInImage(event)
    const start = dragStart.current
    props.onChange({
      asset,
      crop: {
        x: Math.min(start.x, point.x),
        y: Math.min(start.y, point.y),
        w: Math.abs(point.x - start.x),
        h: Math.abs(point.y - start.y),
      },
    })
  }

  const finishCrop = () => {
    dragStart.current = null
  }

  const makeCrop = async () => {
    const img = imageRef.current
    if (!img || !crop || crop.w < 8 || crop.h < 8) return
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(crop.w)
    canvas.height = Math.round(crop.h)
    const context = canvas.getContext('2d')
    if (!context) return
    context.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) return
    const name = `${asset.name}-局部.png`
    const file = new File([blob], name, { type: 'image/png' })
    props.onChange({ asset, crop, cropFile: { file, name, url: URL.createObjectURL(file) } })
  }

  return (
    <div className="asset-preview-backdrop">
      <div className="asset-preview-dialog">
        <div className="asset-preview-header">
          <strong>{asset.name}</strong>
          <span>拖动图片可框选局部，生成后可继续拖拽。</span>
          <button className="icon-button" onClick={props.onClose}><X size={18} /></button>
        </div>
        <div className="asset-preview-stage">
          <div className="asset-preview-image-wrap">
            <img
              ref={imageRef}
              src={asset.url}
              alt={asset.name}
              draggable
              onPointerEnter={drag.onPointerEnter}
              onPointerDown={drag.onPointerDown}
              onDragStart={drag.onDragStart}
              onMouseDown={startCrop}
              onMouseMove={moveCrop}
              onMouseUp={finishCrop}
              onMouseLeave={finishCrop}
            />
            {crop && <CropOverlay crop={crop} image={imageRef.current} />}
          </div>
          <aside className="asset-preview-tools">
            <button className="primary-button" onClick={makeCrop} disabled={!crop || crop.w < 8 || crop.h < 8}>
              <ImageIcon size={16} />
              生成局部图
            </button>
            <a className="secondary-button" href={asset.url} target="_blank" rel="noreferrer" download>
              <Download size={16} />
              下载原图
            </a>
            {cropFile ? (
              <div className="asset-crop-result">
                <img
                  src={cropFile.url}
                  alt="局部截图"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'copy'
                    event.dataTransfer.setData('text/uri-list', cropFile.url)
                    event.dataTransfer.setData('text/plain', cropFile.url)
                    event.dataTransfer.setData('DownloadURL', `image/png:${cropFile.name}:${cropFile.url}`)
                    try {
                      event.dataTransfer.items.add(cropFile.file)
                    } catch {
                      // 有些浏览器不允许脚本把 File 放进拖拽数据，URL 和下载兜底仍然可用。
                    }
                  }}
                />
                <span>局部图可拖拽</span>
                <a className="secondary-button" href={cropFile.url} download={cropFile.name}>下载局部</a>
              </div>
            ) : (
              <p className="muted">在图片上按住鼠标拖一个框，再生成局部图。</p>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}

function CropOverlay({ crop, image }: { crop: CropRect; image: HTMLImageElement | null }) {
  if (!image || !image.naturalWidth || !image.naturalHeight) return null
  const scaleX = image.clientWidth / image.naturalWidth
  const scaleY = image.clientHeight / image.naturalHeight
  const left = image.offsetLeft + crop.x * scaleX
  const top = image.offsetTop + crop.y * scaleY
  const width = crop.w * scaleX
  const height = crop.h * scaleY
  return <span className="asset-crop-box" style={{ left, top, width, height }} />
}

interface AssetCardProps {
  asset: GlobalAssetItem
  canDelete: boolean
  deleting: boolean
  onPreview: () => void
  onCrop: () => void
  onEdit: () => void
  onDelete: () => void
}

function AssetCard({ asset, canDelete, deleting, onPreview, onCrop, onEdit, onDelete }: AssetCardProps) {
  const drag = useImageDragAsset({ url: asset.url, mime: asset.mime_type, name: asset.original_name })
  const [copied, setCopied] = useState(false)

  const copyToClipboard = async () => {
    if (asset.media_type !== 'image') return
    try {
      const file = await drag.getFile()
      if (!file) throw new Error('图片加载失败，请稍后再试。')
      await writeImageToClipboard(file)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch (error) {
      window.alert(error instanceof Error ? error.message : '复制失败')
    }
  }

  return (
    <article className={asset.media_type === 'audio' ? 'asset-card audio' : 'asset-card'}>
      <div
        className="asset-card-preview"
        role="button"
        tabIndex={0}
        draggable
        onClick={onPreview}
        onKeyDown={(event) => {
          if ((event.key === 'Enter' || event.key === ' ') && asset.media_type === 'image') {
            event.preventDefault()
            onPreview()
          }
        }}
        onPointerEnter={drag.onPointerEnter}
        onPointerDown={drag.onPointerDown}
        onFocus={drag.onFocus}
        onDragStart={drag.onDragStart}
      >
        {asset.media_type === 'image' ? (
          <img
            src={asset.thumbnail_url || asset.url}
            alt={asset.name}
            loading="lazy"
            decoding="async"
            draggable
            onPointerEnter={drag.onPointerEnter}
            onPointerDown={drag.onPointerDown}
            onFocus={drag.onFocus}
            onDragStart={drag.onDragStart}
          />
        ) : (
          <span className="asset-audio-icon"><Music size={34} /></span>
        )}
        <div className="asset-card-hover-actions">
          {asset.media_type === 'image' && (
            <>
              <button
                type="button"
                className="asset-card-float-button"
                title="复制图片，去 RunningHub 画布里粘贴"
                onClick={(event) => { event.stopPropagation(); void copyToClipboard() }}
              >
                {copied ? <Check size={17} /> : <Copy size={17} />}
              </button>
              <a
                className="asset-card-float-button"
                href={asset.url}
                download={asset.original_name}
                title="下载原图，可从本地拖到 RunningHub"
                onClick={(event) => event.stopPropagation()}
              >
                <Download size={17} />
              </a>
              <button type="button" className="asset-card-float-button" title="切图" onClick={(event) => { event.stopPropagation(); onCrop() }}>
                <Scissors size={17} />
              </button>
            </>
          )}
          <button type="button" className="asset-card-float-button" title="编辑" onClick={(event) => { event.stopPropagation(); onEdit() }}>
            <Pencil size={17} />
          </button>
          {canDelete && (
            <button
              type="button"
              className="asset-card-float-button danger"
              title="删除"
              disabled={deleting}
              onClick={(event) => { event.stopPropagation(); onDelete() }}
            >
              <Trash2 size={17} />
            </button>
          )}
        </div>
      </div>
      <div className="asset-card-body">
        <div>
          <strong title={asset.name}>{asset.name}</strong>
          <span>{categoryLabel(asset.category)} · {asset.uploaded_by}</span>
        </div>
        {asset.media_type === 'audio' && <audio src={asset.url} controls />}
      </div>
    </article>
  )
}
