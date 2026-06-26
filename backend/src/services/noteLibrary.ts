import fs from 'fs/promises'
import path from 'path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import type {
  KnowledgeNote,
  KnowledgeNoteBlock,
  KnowledgeNoteCategory,
  KnowledgeNoteImageBlock,
  KnowledgeNoteLinkBlock,
  KnowledgeNoteLinkKind,
  KnowledgeNoteTextBlock,
  User,
} from '../types.js'

type NoteIndex = {
  version: number
  updated_at: string
  notes: KnowledgeNote[]
}

const imageExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const allowedCategories: KnowledgeNoteCategory[] = ['prompt', 'character', 'requirement', 'style', 'workflow', 'learning', 'other']
const allowedLinkKinds: KnowledgeNoteLinkKind[] = ['article', 'video', 'sample', 'official', 'tool']
let writeQueue = Promise.resolve()

function nowIso() {
  return new Date().toISOString()
}

function libraryRoot() {
  return path.join(config.assetsDir, 'note-library')
}

function filesRoot() {
  return path.join(libraryRoot(), 'files')
}

function indexFile() {
  return path.join(libraryRoot(), 'index.json')
}

function atomicWriteJson(filePath: string, value: unknown) {
  return fs.mkdir(path.dirname(filePath), { recursive: true }).then(async () => {
    const tmpPath = `${filePath}.${nanoid(6)}.tmp`
    await fs.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    await fs.rename(tmpPath, filePath)
  })
}

function enqueueWrite<T>(task: () => Promise<T>) {
  const run = writeQueue.then(task, task)
  // 中文说明：资料库是一个 JSON 索引。多人同时保存时必须排队，否则后保存的人可能覆盖前一个人的内容。
  writeQueue = run.then(() => undefined, () => undefined)
  return run
}

function safeId(value: string, label: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error(`INVALID_${label}`)
  return value
}

function safeName(value: string, fallback = 'note-image') {
  const cleaned = value.replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '')
  return cleaned.slice(0, 90) || fallback
}

function normalizeCategory(value: unknown): KnowledgeNoteCategory {
  return allowedCategories.includes(value as KnowledgeNoteCategory) ? value as KnowledgeNoteCategory : 'other'
}

function parseTags(value?: string | string[]) {
  if (Array.isArray(value)) return value.map((item) => item.trim()).filter(Boolean)
  return (value ?? '').split(/[,\n，、]/).map((item) => item.trim()).filter(Boolean)
}

function mimeFromExt(filename: string) {
  const ext = path.extname(filename).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.gif') return 'image/gif'
  return 'image/png'
}

function imageUrl(imageId: string, filename: string) {
  return `/media/notes/${encodeURIComponent(imageId)}/${encodeURIComponent(filename)}`
}

function normalizeTextBlock(block: Partial<KnowledgeNoteTextBlock>): KnowledgeNoteTextBlock {
  return {
    id: typeof block.id === 'string' && block.id ? block.id : `block_${nanoid(10)}`,
    type: 'text',
    format: 'rich_text_v1',
    text: typeof block.text === 'string' ? block.text : '',
  }
}

function normalizeImageBlock(block: Partial<KnowledgeNoteImageBlock>): KnowledgeNoteImageBlock | null {
  if (!block.image_id || !block.filename) return null
  const imageId = safeId(block.image_id, 'NOTE_IMAGE_ID')
  const filename = path.basename(block.filename)
  return {
    id: typeof block.id === 'string' && block.id ? block.id : `block_${nanoid(10)}`,
    type: 'image',
    image_id: imageId,
    url: imageUrl(imageId, filename),
    filename,
    original_name: block.original_name || filename,
    mime_type: block.mime_type || mimeFromExt(filename),
    caption: typeof block.caption === 'string' ? block.caption : '',
  }
}

function normalizeUrl(value: unknown) {
  if (typeof value !== 'string') return ''
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : ''
  } catch {
    return ''
  }
}

function normalizeLinkBlock(block: Partial<KnowledgeNoteLinkBlock>): KnowledgeNoteLinkBlock | null {
  const url = normalizeUrl(block.url)
  if (!url) return null
  return {
    id: typeof block.id === 'string' && block.id ? block.id : `block_${nanoid(10)}`,
    type: 'link',
    kind: allowedLinkKinds.includes(block.kind as KnowledgeNoteLinkKind) ? block.kind as KnowledgeNoteLinkKind : 'article',
    title: typeof block.title === 'string' && block.title.trim() ? block.title.trim() : url,
    url,
    description: typeof block.description === 'string' ? block.description.trim() : '',
  }
}

function normalizeBlocks(blocks: unknown): KnowledgeNoteBlock[] {
  if (!Array.isArray(blocks)) return []
  return blocks.flatMap<KnowledgeNoteBlock>((raw) => {
    const block = raw as Partial<KnowledgeNoteBlock>
    if (block.type === 'text') return [normalizeTextBlock(block as Partial<KnowledgeNoteTextBlock>)]
    if (block.type === 'image') {
      const image = normalizeImageBlock(block as Partial<KnowledgeNoteImageBlock>)
      return image ? [image] : []
    }
    if (block.type === 'link') {
      const link = normalizeLinkBlock(block as Partial<KnowledgeNoteLinkBlock>)
      return link ? [link] : []
    }
    return []
  })
}

const defaultLearningNotes: KnowledgeNote[] = [
  {
    id: 'note_learning_static_storyboard',
    title: '静态分镜提示词速查',
    category: 'learning',
    tags: ['提示词', '静态分镜'],
    blocks: [
      {
        id: 'block_learning_static_text',
        type: 'text',
        format: 'rich_text_v1',
        text: [
          '# 静态分镜提示词速查',
          '> 重点：一条分镜只解决一个画面，不要把剧情说明写成小说。',
          '## 有效写法',
          '- 主体 + 动作 + 场景 + 景别 + 镜头角度 + 构图 + 光线',
          '- 明确角色位置：前景/中景/背景，左侧/右侧/居中',
          '- 用可见画面语言，不写模型看不见的心理活动',
          '## 无效写法',
          '- 只写“电影感、高级、震撼”，缺少具体画面',
          '- 一个镜头塞多个连续动作',
          '- 风格互相冲突：写实、Q版、赛博、国风同时出现',
          '## 模板',
          '- [绿色: 有效] 中景，主角站在雨夜街口回头，霓虹灯从右侧打亮侧脸，低角度，三分法构图，电影动画风格',
        ].join('\n'),
      },
    ],
    created_by: '系统',
    updated_by: '系统',
    created_at: '2026-06-26T00:00:00.000Z',
    updated_at: '2026-06-26T00:00:00.000Z',
  },
  {
    id: 'note_learning_seedance_video',
    title: 'Seedance 2.0 视频提示词速查',
    category: 'learning',
    tags: ['提示词', 'Seedance2.0', '视频教程'],
    blocks: [
      {
        id: 'block_learning_seedance_text',
        type: 'text',
        format: 'rich_text_v1',
        text: [
          '# Seedance 2.0 视频提示词速查',
          '> 重点：视频提示词要把“人物动作”和“镜头运动”分开写。',
          '## 有效写法',
          '- 主体动作：角色做什么，动作快慢如何',
          '- 镜头运动：推近、拉远、环绕、横移、手持感',
          '- 节奏：开始/中段/结尾各发生什么',
          '- 约束：保持脸部稳定、无字幕、无水印、动作自然',
          '## 谨慎使用',
          '- 负面提示资料来源不一致，优先写正向约束',
          '- 不要同时要求复杂动作和复杂运镜',
          '## 模板',
          '- [绿色: 有效] 角色缓慢抬头看向镜头，风吹动头发；镜头轻微推近，背景灯光柔和闪烁，3秒，保持脸部稳定，无字幕无水印',
        ].join('\n'),
      },
    ],
    created_by: '系统',
    updated_by: '系统',
    created_at: '2026-06-26T00:00:00.000Z',
    updated_at: '2026-06-26T00:00:00.000Z',
  },
  {
    id: 'note_learning_links',
    title: '学习链接',
    category: 'learning',
    tags: ['学习链接', '官方文档', '提示词'],
    blocks: [
      {
        id: 'block_learning_links_text',
        type: 'text',
        format: 'rich_text_v1',
        text: [
          '# 学习链接',
          '> 重点：长教程不复制进资料库，只保留可信链接和一句话用途。',
          '## 推荐用法',
          '- 官方文档优先',
          '- 好案例放到“优秀样片”标签',
          '- 只保存团队真的会反复打开的资料',
        ].join('\n'),
      },
      {
        id: 'block_learning_link_byteplus_prompt',
        type: 'link',
        kind: 'official',
        title: 'BytePlus Seedance 2.0 Prompt Guide',
        url: 'https://docs.byteplus.com/en/docs/ModelArk/2222480',
        description: 'Seedance 2.0 官方提示词指南入口。',
      },
      {
        id: 'block_learning_link_openai_image',
        type: 'link',
        kind: 'official',
        title: 'OpenAI Image Prompting Guide',
        url: 'https://developers.openai.com/cookbook/examples/multimodal/image-gen-models-prompting-guide',
        description: '图像生成提示词结构、构图和风格表达参考。',
      },
    ],
    created_by: '系统',
    updated_by: '系统',
    created_at: '2026-06-26T00:00:00.000Z',
    updated_at: '2026-06-26T00:00:00.000Z',
  },
  {
    id: 'note_learning_samples',
    title: '优秀样片收藏',
    category: 'learning',
    tags: ['优秀样片', '视频教程'],
    blocks: [
      {
        id: 'block_learning_samples_text',
        type: 'text',
        format: 'rich_text_v1',
        text: [
          '# 优秀样片收藏',
          '> 重点：这里专门放平时看到的好案例链接，方便团队复盘镜头、节奏和提示词表达。',
          '## 添加标准',
          '- 画面清楚，有可学习的镜头设计',
          '- 动作自然，能说明提示词有效',
          '- 链接稳定，打开后能直接观看',
        ].join('\n'),
      },
    ],
    created_by: '系统',
    updated_by: '系统',
    created_at: '2026-06-26T00:00:00.000Z',
    updated_at: '2026-06-26T00:00:00.000Z',
  },
]

async function readIndex(): Promise<NoteIndex> {
  await fs.mkdir(filesRoot(), { recursive: true })
  try {
    const raw = JSON.parse(await fs.readFile(indexFile(), 'utf8')) as NoteIndex
    return {
      version: raw.version || 1,
      updated_at: raw.updated_at || nowIso(),
      notes: Array.isArray(raw.notes)
        ? raw.notes.map((note) => ({
          ...note,
          category: normalizeCategory(note.category),
          tags: Array.isArray(note.tags) ? note.tags : [],
          blocks: normalizeBlocks(note.blocks),
        }))
        : [],
    }
  } catch {
    return { version: 1, updated_at: nowIso(), notes: [] }
  }
}

async function writeIndex(index: NoteIndex) {
  await atomicWriteJson(indexFile(), {
    ...index,
    updated_at: nowIso(),
  })
}

function noteMatches(note: KnowledgeNote, input: { category?: string; q?: string }) {
  if (note.deleted_at) return false
  if (input.category && normalizeCategory(input.category) !== note.category) return false
  const q = input.q?.trim().toLowerCase()
  if (!q) return true
  const blockText = note.blocks.map((block) => {
    if (block.type === 'text') return block.text
    if (block.type === 'image') return block.caption
    return `${block.kind} ${block.title} ${block.url} ${block.description}`
  }).join('\n')
  return [
    note.title,
    note.category,
    note.created_by,
    note.updated_by,
    ...note.tags,
    blockText,
  ].some((value) => value.toLowerCase().includes(q))
}

export async function ensureNoteLibrary() {
  await fs.mkdir(filesRoot(), { recursive: true })
  await enqueueWrite(async () => {
    const index = await readIndex()
    let changed = false
    const knownIds = new Set(index.notes.map((note) => note.id))
    for (const note of defaultLearningNotes) {
      if (knownIds.has(note.id)) continue
      index.notes.push(note)
      changed = true
    }
    if (changed) await writeIndex(index)
  })
}

export async function listNotes(input: { category?: string; q?: string } = {}) {
  const index = await readIndex()
  return index.notes
    .filter((note) => noteMatches(note, input))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

export async function getNote(noteId: string) {
  safeId(noteId, 'NOTE_ID')
  const index = await readIndex()
  return index.notes.find((note) => note.id === noteId && !note.deleted_at) ?? null
}

export async function createNote(input: {
  title?: string
  category?: string
  tags?: string | string[]
  blocks?: unknown
  user: User
}) {
  return enqueueWrite(async () => {
    const index = await readIndex()
    const timestamp = nowIso()
    const note: KnowledgeNote = {
      id: `note_${nanoid(12)}`,
      title: input.title?.trim() || '未命名资料',
      category: normalizeCategory(input.category),
      tags: parseTags(input.tags),
      blocks: normalizeBlocks(input.blocks),
      created_by: input.user.name,
      created_by_id: input.user.id,
      updated_by: input.user.name,
      updated_by_id: input.user.id,
      created_at: timestamp,
      updated_at: timestamp,
    }
    if (!note.blocks.length) {
      note.blocks = [{ id: `block_${nanoid(10)}`, type: 'text', format: 'rich_text_v1', text: '' }]
    }
    index.notes.unshift(note)
    await writeIndex(index)
    return note
  })
}

export async function updateNote(noteId: string, input: {
  title?: string
  category?: string
  tags?: string | string[]
  blocks?: unknown
  user: User
}) {
  safeId(noteId, 'NOTE_ID')
  return enqueueWrite(async () => {
    const index = await readIndex()
    const idx = index.notes.findIndex((note) => note.id === noteId && !note.deleted_at)
    if (idx < 0) return null
    const current = index.notes[idx]
    index.notes[idx] = {
      ...current,
      title: input.title === undefined ? current.title : input.title.trim() || '未命名资料',
      category: input.category === undefined ? current.category : normalizeCategory(input.category),
      tags: input.tags === undefined ? current.tags : parseTags(input.tags),
      blocks: input.blocks === undefined ? current.blocks : normalizeBlocks(input.blocks),
      updated_by: input.user.name,
      updated_by_id: input.user.id,
      updated_at: nowIso(),
    }
    await writeIndex(index)
    return index.notes[idx]
  })
}

export async function softDeleteNote(noteId: string, user: User) {
  safeId(noteId, 'NOTE_ID')
  return enqueueWrite(async () => {
    const index = await readIndex()
    const idx = index.notes.findIndex((note) => note.id === noteId && !note.deleted_at)
    if (idx < 0) return null
    index.notes[idx] = {
      ...index.notes[idx],
      updated_by: user.name,
      updated_by_id: user.id,
      updated_at: nowIso(),
      deleted_at: nowIso(),
    }
    await writeIndex(index)
    return index.notes[idx]
  })
}

export async function saveNoteImage(input: { buffer: Buffer; originalName: string }) {
  const ext = path.extname(input.originalName).toLowerCase()
  if (!imageExts.has(ext)) throw new Error('INVALID_NOTE_IMAGE')
  const imageId = `nimg_${nanoid(12)}`
  const filename = `${imageId}_${safeName(path.basename(input.originalName, ext))}${ext}`
  const filePath = path.join(filesRoot(), filename)
  await fs.writeFile(filePath, input.buffer)
  return {
    image_id: imageId,
    url: imageUrl(imageId, filename),
    filename,
    original_name: input.originalName,
    mime_type: mimeFromExt(filename),
  }
}

export async function resolveNoteImagePath(imageId: string, filename: string) {
  safeId(imageId, 'NOTE_IMAGE_ID')
  const safeFile = path.basename(filename)
  if (!safeFile.startsWith(`${imageId}_`)) throw new Error('NOTE_IMAGE_NOT_FOUND')
  const filePath = path.join(filesRoot(), safeFile)
  // 中文说明：只允许访问资料库目录里、文件名匹配当前图片 id 的文件，防止用路径参数读到系统其他文件。
  await fs.access(filePath)
  return { filePath, mime_type: mimeFromExt(safeFile) }
}
