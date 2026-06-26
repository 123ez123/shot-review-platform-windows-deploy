import { DragEvent, useCallback, useEffect, useRef } from 'react'

interface DragAssetOptions {
  url: string
  mime: string
  name: string
}

interface DragAssetHandlers {
  onDragStart: (event: DragEvent<HTMLElement>) => void
  onPointerEnter: () => void
  onPointerDown: () => void
  onFocus: () => void
  getFile: () => Promise<File | null>
}

// =====================================================================
// useImageDragAsset
// ---------------------------------------------------------------------
// 让任意 <img> 都能像资产库卡片那样"既能拖到外部画布,也能拖到桌面另存为"。
//
// 浏览器原生 <img draggable> 默认只能把 src 写进 text/uri-list,跨应用
// 兼容性差。本 hook 提前 fetch → File,在 dragstart 时把真文件塞进
// DataTransfer,并补齐 DownloadURL / text-html 兜底,让所有目标都能接。
// =====================================================================
export function useImageDragAsset({ url, mime, name }: DragAssetOptions): DragAssetHandlers {
  const fileRef = useRef<File | null>(null)
  const loadingRef = useRef<Promise<File | null> | null>(null)

  // url 变化时丢弃旧缓存,避免拖错图。
  useEffect(() => {
    fileRef.current = null
    loadingRef.current = null
  }, [url])

  const ensureFile = useCallback(async (): Promise<File | null> => {
    if (!url) return null
    if (fileRef.current) return fileRef.current
    if (loadingRef.current) return loadingRef.current

    const promise = (async () => {
      try {
        const response = await fetch(url)
        if (!response.ok) return null
        const blob = await response.blob()
        const type = mime || blob.type || 'image/png'
        const fallbackName = mime.includes('jpeg') ? `${name || 'image'}.jpg` : `${name || 'image'}.png`
        return new File([blob], name || fallbackName, { type })
      } catch {
        return null
      } finally {
        loadingRef.current = null
      }
    })()

    loadingRef.current = promise
    const file = await promise
    if (file) fileRef.current = file
    return file
  }, [url, mime, name])

  const warmup = useCallback(() => {
    void ensureFile()
  }, [ensureFile])

  const onDragStart = useCallback((event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer) return
    const absoluteUrl = new URL(url, window.location.origin).href
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData('text/uri-list', absoluteUrl)
    event.dataTransfer.setData('text/plain', absoluteUrl)
    event.dataTransfer.setData('text/html', `<img src="${absoluteUrl}" alt="${name}">`)
    event.dataTransfer.setData('DownloadURL', `${mime}:${name}:${absoluteUrl}`)

    const file = fileRef.current
    if (file) {
      try {
        event.dataTransfer.items.add(file)
        return
      } catch {
        // 部分浏览器拒绝非安全上下文下的 files,保留 URL 兜底。
      }
    }
    // 还没预热完成时异步补救,大多数 Chromium 版本允许拖拽过程中追加 items。
    void ensureFile().then((later) => {
      if (!later || !event.dataTransfer) return
      try {
        event.dataTransfer.items.add(later)
      } catch {
        /* noop */
      }
    })
  }, [url, mime, name, ensureFile])

  return { onDragStart, onPointerEnter: warmup, onPointerDown: warmup, onFocus: warmup, getFile: ensureFile }
}