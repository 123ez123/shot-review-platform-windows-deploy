import { ChangeEvent, Fragment, ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bold, Copy, ExternalLink, FileText, ImagePlus, Link2, Palette, Pencil, Plus, RotateCcw, Save, Search, Trash2, Type, X } from 'lucide-react'
import { createNote, deleteNote, listNotes, updateNote, uploadNoteImage } from '../../api'
import type { KnowledgeNote, KnowledgeNoteBlock, KnowledgeNoteCategory, KnowledgeNoteImageBlock, KnowledgeNoteLinkBlock, KnowledgeNoteLinkKind, KnowledgeNoteTextBlock, UserRole } from '../../types'
import { useImageDragAsset } from '../../hooks/useImageDragAsset'

const categories: Array<{ value: KnowledgeNoteCategory; label: string }> = [
  { value: 'prompt', label: '常用提示词' },
  { value: 'character', label: '人物设定' },
  { value: 'requirement', label: '制作要求' },
  { value: 'style', label: '风格参考' },
  { value: 'workflow', label: '流程规范' },
  { value: 'learning', label: '学习' },
  { value: 'other', label: '其他' },
]

const linkKinds: Array<{ value: KnowledgeNoteLinkKind; label: string }> = [
  { value: 'article', label: '学习链接' },
  { value: 'video', label: '视频教程' },
  { value: 'sample', label: '优秀样片' },
  { value: 'official', label: '官方文档' },
  { value: 'tool', label: '工具/案例' },
]

const learningTags = ['提示词', '学习链接', '视频教程', '优秀样片', '静态分镜', 'Seedance2.0', '官方文档'] as const

const colors = [
  { key: '红色', label: '重点', className: 'red' },
  { key: '黄色', label: '注意', className: 'yellow' },
  { key: '绿色', label: '可用', className: 'green' },
  { key: '蓝色', label: '说明', className: 'blue' },
  { key: '紫色', label: '风格', className: 'purple' },
  { key: '灰色', label: '备注', className: 'gray' },
] as const

type CategoryFilter = KnowledgeNoteCategory | 'all'

interface NoteLibraryProps {
  role?: UserRole
  onClose: () => void
}

interface DraftNote {
  id?: string
  title: string
  category: KnowledgeNoteCategory
  tags: string
  blocks: KnowledgeNoteBlock[]
}

export function NoteLibrary({ role, onClose }: NoteLibraryProps) {
  const queryClient = useQueryClient()
  const textRefs = useRef<Record<string, HTMLTextAreaElement | null>>({})
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [category, setCategory] = useState<CategoryFilter>('all')
  const [keyword, setKeyword] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<DraftNote>(() => emptyDraft())
  const [copyText, setCopyText] = useState('')
  const [learningTag, setLearningTag] = useState<string>('all')

  const notesQuery = useQuery({
    queryKey: ['notes', category, keyword],
    queryFn: () => listNotes({ category: category === 'all' ? undefined : category, q: keyword }),
  })

  const rawNotes = notesQuery.data ?? []
  const notes = useMemo(
    () => category === 'learning' && learningTag !== 'all'
      ? rawNotes.filter((note) => note.tags.includes(learningTag))
      : rawNotes,
    [category, learningTag, rawNotes],
  )
  const selectedNote = useMemo(() => notes.find((note) => note.id === selectedId) ?? notes[0], [notes, selectedId])
  const canCreate = category === 'learning' ? role === 'admin' : Boolean(role)
  const canEditSelected = selectedNote?.category === 'learning' ? role === 'admin' : Boolean(role)
  const canDeleteSelected = canEditSelected

  useEffect(() => {
    if (!selectedNote && selectedId) setSelectedId(undefined)
    if (!selectedId && selectedNote) setSelectedId(selectedNote.id)
  }, [selectedId, selectedNote])

  const saveMutation = useMutation({
    mutationFn: (input: DraftNote) => input.id
      ? updateNote(input.id, { title: input.title, category: input.category, tags: input.tags, blocks: input.blocks })
      : createNote({ title: input.title, category: input.category, tags: input.tags, blocks: input.blocks }),
    onSuccess: (note) => {
      setSelectedId(note.id)
      setEditing(false)
      setCopyText('已保存')
      queryClient.invalidateQueries({ queryKey: ['notes'] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deleteNote,
    onSuccess: () => {
      setSelectedId(undefined)
      queryClient.invalidateQueries({ queryKey: ['notes'] })
    },
  })

  const uploadImageMutation = useMutation({
    mutationFn: uploadNoteImage,
    onSuccess: (image) => {
      setDraft((current) => ({
        ...current,
        blocks: [
          ...current.blocks,
          {
            id: newBlockId(),
            type: 'image',
            image_id: image.image_id,
            url: image.url,
            filename: image.filename,
            original_name: image.original_name,
            mime_type: image.mime_type,
            caption: '',
          },
        ],
      }))
    },
  })

  const beginNew = () => {
    setDraft(emptyDraft(category === 'all' ? undefined : category))
    setEditing(true)
  }

  const beginEdit = (note: KnowledgeNote) => {
    setDraft({
      id: note.id,
      title: note.title,
      category: note.category,
      tags: note.tags.join('，'),
      blocks: note.blocks.map((block) => ({ ...block })),
    })
    setEditing(true)
  }

  const updateBlock = (blockId: string, patch: Partial<KnowledgeNoteBlock>) => {
    setDraft((current) => ({
      ...current,
      blocks: current.blocks.map((block) => block.id === blockId ? { ...block, ...patch } as KnowledgeNoteBlock : block),
    }))
  }

  const moveBlock = (blockId: string, direction: -1 | 1) => {
    setDraft((current) => {
      const idx = current.blocks.findIndex((block) => block.id === blockId)
      const nextIdx = idx + direction
      if (idx < 0 || nextIdx < 0 || nextIdx >= current.blocks.length) return current
      const blocks = [...current.blocks]
      const [block] = blocks.splice(idx, 1)
      blocks.splice(nextIdx, 0, block)
      return { ...current, blocks }
    })
  }

  const removeBlock = (blockId: string) => {
    setDraft((current) => ({
      ...current,
      blocks: current.blocks.filter((block) => block.id !== blockId),
    }))
  }

  const addTextBlock = () => {
    setDraft((current) => ({
      ...current,
      blocks: [...current.blocks, { id: newBlockId(), type: 'text', format: 'rich_text_v1', text: '' }],
    }))
  }

  const addLinkBlock = () => {
    setDraft((current) => ({
      ...current,
      blocks: [...current.blocks, {
        id: newBlockId(),
        type: 'link',
        kind: 'article',
        title: '',
        url: '',
        description: '',
      }],
    }))
  }

  const applyTextFormat = (block: KnowledgeNoteTextBlock, mode: 'bold' | 'clear' | { color: string }) => {
    const textarea = textRefs.current[block.id]
    const start = textarea?.selectionStart ?? 0
    const end = textarea?.selectionEnd ?? block.text.length
    const selected = block.text.slice(start, end) || '文字'
    let nextText = block.text
    let replacement = selected
    if (mode === 'bold') replacement = `**${selected}**`
    else if (mode === 'clear') replacement = selected.replace(/\*\*/g, '').replace(/\[(红色|黄色|绿色|蓝色|紫色|灰色):\s*([^\]]+)\]/g, '$2')
    else replacement = `[${mode.color}: ${selected}]`
    nextText = `${block.text.slice(0, start)}${replacement}${block.text.slice(end)}`
    updateBlock(block.id, { text: nextText })
    requestAnimationFrame(() => {
      textarea?.focus()
      textarea?.setSelectionRange(start, start + replacement.length)
    })
  }

  const copyNote = async (note: KnowledgeNote, mode: 'text' | 'all') => {
    const text = noteToPlainText(note, mode)
    await navigator.clipboard.writeText(text)
    setCopyText(mode === 'text' ? '已复制文字' : '已复制全部')
    window.setTimeout(() => setCopyText(''), 1600)
  }

  const saveDraft = () => {
    if (draft.category === 'learning' && role !== 'admin') return
    const invalidLink = draft.blocks.find((block) => block.type === 'link' && !isHttpUrl(block.url))
    if (invalidLink) {
      window.alert('链接必须以 http:// 或 https:// 开头')
      return
    }
    const blocks = draft.blocks.length ? draft.blocks : [{ id: newBlockId(), type: 'text' as const, format: 'rich_text_v1' as const, text: '' }]
    saveMutation.mutate({ ...draft, title: draft.title.trim() || '未命名资料', blocks })
  }

  return (
    <div className="note-library-backdrop">
      <section className="note-library-shell" aria-label="资料库">
        <header className="note-library-header">
          <div>
            <h1>资料库</h1>
            <p>常用提示词、人物设定、制作要求和风格参考都可以放在这里。</p>
          </div>
          <div className="note-library-header-actions">
            {canCreate && (
              <button className="primary-button" onClick={beginNew}>
                <Plus size={16} />
                新建资料
              </button>
            )}
            <button className="icon-button" onClick={onClose} title="关闭资料库">
              <X size={20} />
            </button>
          </div>
        </header>

        {(saveMutation.error || deleteMutation.error || uploadImageMutation.error) && (
          <div className="error-banner">
            {saveMutation.error?.message || deleteMutation.error?.message || uploadImageMutation.error?.message}
          </div>
        )}
        {copyText && <div className="success-banner">{copyText}</div>}

        <div className="note-library-layout">
          <aside className="note-library-list-pane">
            <div className="note-library-filters">
              <label className="asset-search">
                <Search size={16} />
                <input value={keyword} placeholder="搜索标题、标签、正文" onChange={(event) => setKeyword(event.target.value)} />
              </label>
              <div className="note-category-list">
                <button className={category === 'all' ? 'note-category active' : 'note-category'} onClick={() => setCategory('all')}>
                  全部
                </button>
                {categories.map((item) => (
                  <button
                    key={item.value}
                    className={category === item.value ? 'note-category active' : 'note-category'}
                    onClick={() => {
                      setCategory(item.value)
                      if (item.value !== 'learning') setLearningTag('all')
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {category === 'learning' && (
                <div className="learning-tag-list" aria-label="学习标签筛选">
                  <button className={learningTag === 'all' ? 'learning-tag active' : 'learning-tag'} onClick={() => setLearningTag('all')}>全部</button>
                  {learningTags.map((tag) => (
                    <button key={tag} className={learningTag === tag ? 'learning-tag active' : 'learning-tag'} onClick={() => setLearningTag(tag)}>
                      {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="note-list">
              {notesQuery.isLoading ? (
                <div className="empty-state">读取资料库中</div>
              ) : notes.length ? (
                notes.map((note) => (
                  <button
                    key={note.id}
                    className={selectedNote?.id === note.id && !editing ? 'note-list-item active' : 'note-list-item'}
                    onClick={() => { setSelectedId(note.id); setEditing(false) }}
                  >
                    <strong>{note.title}</strong>
                    <span>{categoryLabel(note.category)} · {note.tags.slice(0, 2).join('、') || '无标签'}</span>
                    <small>{new Date(note.updated_at).toLocaleDateString()}</small>
                  </button>
                ))
              ) : (
                <div className="empty-state">还没有资料。可以先新建一条常用提示词或人物设定。</div>
              )}
            </div>
          </aside>

          <main className="note-library-detail-pane">
            {editing ? (
              <div className="note-editor">
                <div className="note-editor-top">
                  <input
                    className="note-title-input"
                    value={draft.title}
                    placeholder="资料标题"
                    onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
                  />
                  <select value={draft.category} onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value as KnowledgeNoteCategory }))}>
                    {categories.map((item) => <option key={item.value} value={item.value} disabled={item.value === 'learning' && role !== 'admin'}>{item.label}</option>)}
                  </select>
                  <input
                    value={draft.tags}
                    placeholder="标签，用逗号隔开"
                    onChange={(event) => setDraft((current) => ({ ...current, tags: event.target.value }))}
                  />
                </div>

                <div className="note-blocks">
                  {draft.blocks.map((block, index) => (
                    <article key={block.id} className="note-edit-block">
                      <div className="note-block-toolbar">
                        <span>{block.type === 'text' ? '文字块' : block.type === 'image' ? '图片块' : '链接块'} {index + 1}</span>
                        {block.type === 'text' && (
                          <>
                            <button className="icon-button" title="加粗" onClick={() => applyTextFormat(block, 'bold')}><Bold size={15} /></button>
                            <div className="note-color-tools" title="文字颜色">
                              <Palette size={15} />
                              {colors.map((color) => (
                                <button
                                  key={color.key}
                                  className={`note-color-dot ${color.className}`}
                                  title={color.key}
                                  onClick={() => applyTextFormat(block, { color: color.key })}
                                />
                              ))}
                            </div>
                            <button className="icon-button" title="清除格式" onClick={() => applyTextFormat(block, 'clear')}><RotateCcw size={15} /></button>
                          </>
                        )}
                        <button className="secondary-button compact" disabled={index === 0} onClick={() => moveBlock(block.id, -1)}>上移</button>
                        <button className="secondary-button compact" disabled={index === draft.blocks.length - 1} onClick={() => moveBlock(block.id, 1)}>下移</button>
                        <button className="danger-button compact" onClick={() => removeBlock(block.id)}><Trash2 size={14} /></button>
                      </div>
                      {block.type === 'text' ? (
                        <textarea
                          ref={(node) => { textRefs.current[block.id] = node }}
                          value={block.text}
                          placeholder={'写正文。学习资料支持 # 主标题、## 小标题、- 清单、> 重点：内容、**加粗** 和 [红色: 重点文字]'}
                          onChange={(event) => updateBlock(block.id, { text: event.target.value })}
                        />
                      ) : block.type === 'image' ? (
                        <div className="note-image-editor">
                          <NoteImage block={block} />
                          <input value={block.caption} placeholder="图片说明" onChange={(event) => updateBlock(block.id, { caption: event.target.value })} />
                        </div>
                      ) : (
                        <LinkBlockEditor block={block} onChange={(patch) => updateBlock(block.id, patch)} />
                      )}
                    </article>
                  ))}
                </div>

                <div className="note-editor-actions">
                  <button className="secondary-button" onClick={addTextBlock}><Type size={16} />添加文字</button>
                  <button className="secondary-button" onClick={addLinkBlock}><Link2 size={16} />添加链接</button>
                  <button className="secondary-button" onClick={() => fileInputRef.current?.click()} disabled={uploadImageMutation.isPending}>
                    <ImagePlus size={16} />
                    {uploadImageMutation.isPending ? '上传中' : '添加图片'}
                  </button>
                  <input
                    ref={fileInputRef}
                    hidden
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(event: ChangeEvent<HTMLInputElement>) => {
                      const file = event.target.files?.[0]
                      if (file) uploadImageMutation.mutate(file)
                      event.target.value = ''
                    }}
                  />
                  <span className="spacer" />
                  <button className="secondary-button" onClick={() => setEditing(false)}>取消</button>
                  <button className="primary-button" onClick={saveDraft} disabled={saveMutation.isPending}>
                    <Save size={16} />
                    {saveMutation.isPending ? '保存中' : '保存'}
                  </button>
                </div>
              </div>
            ) : selectedNote ? (
              <article className="note-detail">
                <header className="note-detail-header">
                  <div>
                    <span className="note-detail-category">{categoryLabel(selectedNote.category)}</span>
                    <h2>{selectedNote.title}</h2>
                    <p>{selectedNote.tags.length ? selectedNote.tags.join(' / ') : '无标签'} · 更新于 {new Date(selectedNote.updated_at).toLocaleString()}</p>
                  </div>
                  <div className="note-detail-actions">
                    <button className="secondary-button" onClick={() => copyNote(selectedNote, 'text')}><Copy size={15} />复制文字</button>
                    <button className="secondary-button" onClick={() => copyNote(selectedNote, 'all')}><FileText size={15} />复制全部</button>
                    {canEditSelected && <button className="primary-button" onClick={() => beginEdit(selectedNote)}><Pencil size={15} />编辑</button>}
                    {canDeleteSelected && (
                      <button
                        className="danger-button"
                        disabled={deleteMutation.isPending}
                        onClick={() => window.confirm(`删除资料「${selectedNote.title}」？删除后默认列表不会再显示。`) && deleteMutation.mutate(selectedNote.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </header>

                <div className="note-rendered-blocks">
                  {selectedNote.blocks.map((block) => block.type === 'text' ? (
                    <div key={block.id} className={selectedNote.category === 'learning' ? 'note-rich-text learning' : 'note-rich-text'}>{renderRichText(block.text, selectedNote.category === 'learning')}</div>
                  ) : block.type === 'image' ? (
                    <figure key={block.id} className="note-rendered-image">
                      <NoteImage block={block} />
                      {block.caption && <figcaption>{block.caption}</figcaption>}
                    </figure>
                  ) : (
                    <LinkCard key={block.id} block={block} />
                  ))}
                </div>
              </article>
            ) : (
              <div className="note-empty-detail">
                <FileText size={42} />
                <span>选择左侧资料查看内容。</span>
              </div>
            )}
          </main>
        </div>
      </section>
    </div>
  )
}

function emptyDraft(category: KnowledgeNoteCategory = 'prompt'): DraftNote {
  return {
    title: '',
    category,
    tags: '',
    blocks: [{ id: newBlockId(), type: 'text', format: 'rich_text_v1', text: '' }],
  }
}

function newBlockId() {
  return `block_${Date.now()}_${Math.random().toString(16).slice(2)}`
}

function categoryLabel(value: KnowledgeNoteCategory) {
  return categories.find((item) => item.value === value)?.label ?? '其他'
}

function linkKindLabel(value: KnowledgeNoteLinkKind) {
  return linkKinds.find((item) => item.value === value)?.label ?? '学习链接'
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function noteToPlainText(note: KnowledgeNote, mode: 'text' | 'all') {
  const parts: string[] = []
  for (const block of note.blocks) {
    if (block.type === 'text') parts.push(stripMarkup(block.text))
    else if (block.type === 'image' && mode === 'all') parts.push(`[图片：${block.caption || block.original_name}]`)
    else if (block.type === 'link') parts.push(`${linkKindLabel(block.kind)}：${block.title}\n${block.url}${block.description ? `\n${block.description}` : ''}`)
  }
  return parts.filter(Boolean).join('\n\n')
}

function stripMarkup(text: string) {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[(红色|黄色|绿色|蓝色|紫色|灰色):\s*([^\]]+)\]/g, '$2')
    .replace(/^#{1,2}\s+/gm, '')
    .replace(/^>\s*重点[:：]\s*/gm, '重点：')
    .replace(/^-\s+/gm, '· ')
}

function renderRichText(text: string, learning = false) {
  const lines = text.split('\n')
  if (!learning) {
    return lines.map((line, lineIndex) => (
      <Fragment key={lineIndex}>
        {renderInline(line)}
        {lineIndex < lines.length - 1 && <br />}
      </Fragment>
    ))
  }

  const nodes: ReactNode[] = []
  let listItems: string[] = []
  const flushList = (key: string) => {
    if (!listItems.length) return
    const items = listItems
    listItems = []
    nodes.push(
      <ul key={key} className="learning-list">
        {items.map((item, index) => <li key={`${key}-${index}`}>{renderInline(item)}</li>)}
      </ul>
    )
  }

  lines.forEach((line, index) => {
    const trimmed = line.trim()
    if (!trimmed) {
      flushList(`list-${index}`)
      return
    }
    if (trimmed.startsWith('- ')) {
      listItems.push(trimmed.slice(2).trim())
      return
    }
    flushList(`list-${index}`)
    if (trimmed.startsWith('# ')) {
      nodes.push(<h1 key={index} className="learning-title">{renderInline(trimmed.slice(2).trim())}</h1>)
    } else if (trimmed.startsWith('## ')) {
      nodes.push(<h2 key={index} className="learning-section-title">{renderInline(trimmed.slice(3).trim())}</h2>)
    } else if (/^>\s*重点[:：]/.test(trimmed)) {
      nodes.push(<div key={index} className="learning-callout">{renderInline(trimmed.replace(/^>\s*重点[:：]\s*/, ''))}</div>)
    } else {
      nodes.push(<p key={index} className="learning-paragraph">{renderInline(trimmed)}</p>)
    }
  })
  flushList('list-final')
  return nodes
}

function renderInline(text: string) {
  const pattern = /(\*\*([^*]+)\*\*)|\[(红色|黄色|绿色|蓝色|紫色|灰色):\s*([^\]]+)\]/g
  const nodes: ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index))
    if (match[2]) {
      nodes.push(<strong key={`${match.index}-bold`}>{match[2]}</strong>)
    } else {
      const color = colors.find((item) => item.key === match?.[3])
      const signal = match[4] === '有效' || match[4] === '无效'
      nodes.push(<span key={`${match.index}-color`} className={`note-text-color ${color?.className ?? 'gray'}${signal ? ' note-signal-badge' : ''}`}>{match[4]}</span>)
    }
    lastIndex = pattern.lastIndex
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex))
  return nodes
}

function LinkBlockEditor({ block, onChange }: {
  block: KnowledgeNoteLinkBlock
  onChange: (patch: Partial<KnowledgeNoteBlock>) => void
}) {
  return (
    <div className="note-link-editor">
      <select value={block.kind} onChange={(event) => onChange({ kind: event.target.value as KnowledgeNoteLinkKind })}>
        {linkKinds.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
      </select>
      <input value={block.title} placeholder="链接标题" onChange={(event) => onChange({ title: event.target.value })} />
      <input value={block.url} placeholder="https://..." onChange={(event) => onChange({ url: event.target.value })} />
      <textarea value={block.description} placeholder="一句话说明这个链接为什么值得看" onChange={(event) => onChange({ description: event.target.value })} />
    </div>
  )
}

function LinkCard({ block }: { block: KnowledgeNoteLinkBlock }) {
  return (
    <article className={`note-link-card ${block.kind}`}>
      <div>
        <span className="note-link-kind">{linkKindLabel(block.kind)}</span>
        <h3>{block.title}</h3>
        {block.description && <p>{block.description}</p>}
      </div>
      <a href={block.url} target="_blank" rel="noreferrer" className="secondary-button note-link-open">
        <ExternalLink size={15} />
        打开链接
      </a>
    </article>
  )
}

function NoteImage({ block }: { block: KnowledgeNoteImageBlock }) {
  const drag = useImageDragAsset({ url: block.url, mime: block.mime_type, name: block.original_name })
  return (
    <img
      src={block.url}
      alt={block.caption || block.original_name}
      draggable
      onDragStart={drag.onDragStart}
      onPointerEnter={drag.onPointerEnter}
      onPointerDown={drag.onPointerDown}
    />
  )
}
