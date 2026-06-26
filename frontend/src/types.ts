export type UserRole = 'admin' | 'director' | 'artist' | 'asset_artist' | 'producer' | 'boss'

export interface User {
  id: string
  username: string
  name: string
  role: UserRole
  active?: boolean
  can_view_system_prompts?: boolean
  can_edit_system_prompts?: boolean
  created_at?: string
  updated_at?: string
}

export type AssetMentionType = 'character' | 'scene' | 'prop'

export interface AssetMention {
  type: AssetMentionType
  name: string
  note?: string
}

export type GlobalAssetCategory = 'character' | 'scene' | 'prop' | 'reference' | 'ratio' | 'audio'

export type KnowledgeNoteCategory = 'prompt' | 'character' | 'requirement' | 'style' | 'workflow' | 'learning' | 'other'
export type KnowledgeNoteLinkKind = 'article' | 'video' | 'sample' | 'official' | 'tool'

export interface KnowledgeNoteTextBlock {
  id: string
  type: 'text'
  format: 'rich_text_v1'
  text: string
}

export interface KnowledgeNoteImageBlock {
  id: string
  type: 'image'
  image_id: string
  url: string
  filename: string
  original_name: string
  mime_type: string
  caption: string
}

export interface KnowledgeNoteLinkBlock {
  id: string
  type: 'link'
  kind: KnowledgeNoteLinkKind
  title: string
  url: string
  description: string
}

export type KnowledgeNoteBlock = KnowledgeNoteTextBlock | KnowledgeNoteImageBlock | KnowledgeNoteLinkBlock

export interface KnowledgeNote {
  id: string
  title: string
  category: KnowledgeNoteCategory
  tags: string[]
  blocks: KnowledgeNoteBlock[]
  created_by: string
  created_by_id?: string
  updated_by: string
  updated_by_id?: string
  created_at: string
  updated_at: string
  deleted_at?: string
}

export interface GlobalAssetItem {
  id: string
  category: GlobalAssetCategory
  name: string
  description: string
  tags: string[]
  original_name: string
  filename: string
  mime_type: string
  media_type: 'image' | 'audio'
  size: number
  url: string
  thumbnail_url?: string
  thumbnail_filename?: string
  uploaded_by: string
  uploaded_by_id?: string
  uploaded_at: string
  updated_at: string
  width?: number
  height?: number
  source?: string
  source_path?: string
  deleted_at?: string
  deleted_by?: string
  deleted_by_id?: string
}

export interface AuditEvent {
  id: string
  project_id?: string
  actor_id?: string
  actor_name: string
  action: string
  target_type: string
  target_id?: string
  summary: string
  created_at: string
}

export type ReviewStatus = 'todo' | 'submitted' | 'changes_requested' | 'approved'

export interface ShotVersion {
  version: number
  filename: string
  original_name: string
  uploaded_by: string
  uploaded_by_id?: string
  uploaded_at: string
  note?: string
}

export interface Shot {
  id: string
  project_id: string
  shot_code: string
  scene: string
  script_text: string
  description: string
  prompt: string
  asset_mentions: AssetMention[]
  director_note: string
  review_status: ReviewStatus
  prompt_dirty?: boolean
  prompt_dirty_at?: string
  versions: ShotVersion[]
  approved_versions?: number[]
  approved_version?: number
  created_at: string
  updated_at: string
  // 动画增强字段
  shot_type?: string
  camera_angle?: string
  emotion_tag?: string
  comedy_amplify?: boolean
  beat_id?: number
  // 制作等级（AI 自动判定）
  tier?: 'S' | 'A' | 'B' | 'C'
  // 协作颜色标记：只保存颜色值，不绑定固定业务含义。
  marker_color?: string
  // 自定义备注列的单元格内容：key 是项目里的 custom_columns.id。
  custom_cells?: Record<string, string>
}

export interface CustomColumn {
  id: string
  title: string
  after_column: string
  created_at: string
}

export interface ProjectSummary {
  id: string
  title: string
  shot_count: number
  thumbnail?: string
  created_at: string
  updated_at: string
}

export interface DeletedProjectSummary extends ProjectSummary {
  trash_id: string
  deleted_at: string
}

export interface ProjectDetail {
  id: string
  title: string
  script: string
  worldview: string
  shot_order: string[]
  script_split_at?: string
  shots: Shot[]
  // 保存每组多宫格的 AI 润色最终稿。
  prompt_grid_prompts?: Record<string, { prompt: string; updated_at: string }>
  // 审核表格自定义文本反馈列。
  custom_columns?: CustomColumn[]
  created_at: string
  updated_at: string
  // 新增：拆分审核结果
  review_result?: ReviewResult
  beats?: Beat[]
}

export interface PromptGrid {
  grid_id: string
  index: number
  panel_count: 4 | 6 | 9
  layout: '2x2' | '2x3' | '3x3'
  shot_codes: string[]
  scene: string
  summary: string
  prompt: string
  is_polished?: boolean
}

export interface BackupSummary {
  id: string
  created_at: string
  reason: string
  shot_count: number
}

// 动画增强相关类型
export interface ReviewIssue {
  shot_code: string
  field: string
  check_item: string
  reason: string
  suggestion: string
}

export interface ReviewResult {
  status: 'pass' | 'fail'
  issues: ReviewIssue[]
  rounds: number
}

export interface Beat {
  beat_id: number
  para_ids: number[]
  scene: string
  time_of_day: string
  emotion_primary: string
  emotion_intensity: number
  comedy_amplify: boolean
  characters_present: string[]
  summary: string
  animation_note: string
}
