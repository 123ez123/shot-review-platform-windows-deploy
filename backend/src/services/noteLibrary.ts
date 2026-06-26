import fs from 'fs/promises'
import path from 'path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'
import type {
  KnowledgeNote,
  KnowledgeNoteBlock,
  KnowledgeNoteCategory,
  KnowledgeNoteImageBlock,
  KnowledgeNoteTextBlock,
  User,
} from '../types.js'

type NoteIndex = {
  version: number
  updated_at: string
  notes: KnowledgeNote[]
}

const imageExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const allowedCategories: KnowledgeNoteCategory[] = ['prompt', 'character', 'requirement', 'style', 'workflow', 'other']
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

function normalizeBlocks(blocks: unknown): KnowledgeNoteBlock[] {
  if (!Array.isArray(blocks)) return []
  return blocks.flatMap<KnowledgeNoteBlock>((raw) => {
    const block = raw as Partial<KnowledgeNoteBlock>
    if (block.type === 'text') return [normalizeTextBlock(block as Partial<KnowledgeNoteTextBlock>)]
    if (block.type === 'image') {
      const image = normalizeImageBlock(block as Partial<KnowledgeNoteImageBlock>)
      return image ? [image] : []
    }
    return []
  })
}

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
  const blockText = note.blocks.map((block) => block.type === 'text' ? block.text : block.caption).join('\n')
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
  await readIndex()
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
