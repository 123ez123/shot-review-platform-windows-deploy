import { ChevronLeft, ChevronRight, Maximize2, Minimize2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useImageDragAsset } from '../../hooks/useImageDragAsset'

export interface PreviewImageItem {
  src: string
  title: string
  shotCode?: string
  versionLabel?: string
  scriptText?: string
  description?: string
}

interface ImagePreviewProps {
  src?: string
  title?: string
  items?: PreviewImageItem[]
  index?: number
  name?: string
  mime?: string
  onNavigate?: (index: number) => void
  onClose: () => void
}

function filenameFromUrl(url: string): string {
  try {
    const path = new URL(url, window.location.origin).pathname
    const last = path.split('/').filter(Boolean).pop()
    return last || 'image'
  } catch {
    return 'image'
  }
}

export function ImagePreview({ src, title, items = [], index = 0, name, mime = '', onNavigate, onClose }: ImagePreviewProps) {
  const canNavigate = items.length > 1 && onNavigate
  const currentItem = items[index]
  const hasContext = Boolean(currentItem?.scriptText || currentItem?.description)
  const go = (offset: number) => {
    if (!canNavigate) return
    onNavigate((index + offset + items.length) % items.length)
  }
  const drag = useImageDragAsset({ url: src ?? '', mime, name: name ?? (src ? filenameFromUrl(src) : 'image') })
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(() => {
    if (!src) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (fullscreen) setFullscreen(false)
        else onClose()
      }
      if (event.key === 'ArrowLeft') go(-1)
      if (event.key === 'ArrowRight') go(1)
      if (event.key === 'f' || event.key === 'F') setFullscreen((current) => !current)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [src, index, items.length, fullscreen])

  if (!src) return null
  return (
    <div className="preview-backdrop" onClick={onClose}>
      <div
        className={`${fullscreen ? 'preview-dialog fullscreen' : 'preview-dialog'}${hasContext ? ' with-context' : ''}`}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => { event.stopPropagation(); setFullscreen((current) => !current) }}
      >
        <div className="preview-header">
          <strong>{title ?? '分镜图'}</strong>
          {canNavigate && <span>{index + 1} / {items.length}</span>}
          <span className="preview-hint">双击图片或按 F 切换全屏</span>
          <button className="icon-button" title={fullscreen ? '退出全屏' : '全屏'} onClick={(event) => { event.stopPropagation(); setFullscreen((current) => !current) }}>
            {fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
          <button className="icon-button" title="关闭" onClick={onClose}><X size={18} /></button>
        </div>
        {canNavigate && (
          <button className="preview-nav-button prev" onClick={() => go(-1)} title="上一张">
            <ChevronLeft size={24} />
          </button>
        )}
        <div className="preview-body">
          <div className="preview-image-stage">
            <img
              src={src}
              alt=""
              draggable
              onDragStart={drag.onDragStart}
              onPointerEnter={drag.onPointerEnter}
              onPointerDown={drag.onPointerDown}
              onDoubleClick={(event) => { event.stopPropagation(); setFullscreen((current) => !current) }}
            />
          </div>
          {hasContext && (
            <aside className="preview-context-panel">
              <div className="preview-context-kicker">
                <span>{currentItem?.shotCode ?? title}</span>
                {currentItem?.versionLabel && <small>{currentItem.versionLabel}</small>}
              </div>
              {currentItem?.scriptText && (
                <section>
                  <h3>剧本内容</h3>
                  <p>{currentItem.scriptText}</p>
                </section>
              )}
              {currentItem?.description && (
                <section>
                  <h3>镜头内容</h3>
                  <p>{currentItem.description}</p>
                </section>
              )}
            </aside>
          )}
        </div>
        {canNavigate && (
          <button className="preview-nav-button next" onClick={() => go(1)} title="下一张">
            <ChevronRight size={24} />
          </button>
        )}
      </div>
    </div>
  )
}
