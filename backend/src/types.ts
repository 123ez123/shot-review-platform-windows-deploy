// ============================================================
// 基础类型
// ============================================================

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

export type KnowledgeNoteTextBlock = {
  id: string
  type: 'text'
  format: 'rich_text_v1'
  text: string
}

export type KnowledgeNoteImageBlock = {
  id: string
  type: 'image'
  image_id: string
  url: string
  filename: string
  original_name: string
  mime_type: string
  caption: string
}

export type KnowledgeNoteLinkBlock = {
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

export interface Project {
  id: string
  title: string
  script: string
  worldview: string
  shot_order: string[]
  script_split_at?: string
  // 保存每组多宫格的 AI 润色最终稿，避免每次打开项目都看到基础拆分稿。
  prompt_grid_prompts?: Record<string, { prompt: string; updated_at: string }>
  // 用户在审核表格中临时增加的文本反馈列。
  custom_columns?: CustomColumn[]
  created_at: string
  updated_at: string
}

export interface ProjectSummary {
  id: string
  title: string
  shot_count: number
  thumbnail?: string
  updated_at: string
  created_at: string
}

export interface ProjectDetail extends Project {
  shots: Shot[]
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

export interface AnalyzedShot {
  shot_code?: string
  scene?: string
  script_text?: string
  description: string
  prompt: string
  asset_mentions?: AssetMention[]
  // 新增可选字段（动画增强）
  shot_type?: string      // 景别：ELS/FS/MS/MCU/CU/OTS/ECU
  camera_angle?: string   // 拍摄角度
  emotion_tag?: string    // 情绪标签
  comedy_amplify?: boolean // 是否喜剧放大
  beat_id?: number        // 所属节拍ID
  tier?: 'S' | 'A' | 'B' | 'C' // 制作等级
}

// ============================================================
// 新增：情感线 / 节拍 / 审核结果
// ============================================================

/** Phase 0 输出：单个段落的情感标注 */
export interface EmotionParagraph {
  para_id: number
  text: string
  emotion_primary: string
  emotion_tone: string
  comedy_potential: 'none' | 'low' | 'medium' | 'high'
  intensity: number // 1-5
}

export interface EmotionTable {
  paragraphs: EmotionParagraph[]
}

/** Phase A 输出：单个故事节拍（beat = 一组共享同一情绪/场景的段落） */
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

export interface BeatAnalysis {
  beats: Beat[]
  emotion_curve_summary: string
  comedy_beats: number[]
}

/** Phase C 输出：审核问题 */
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
