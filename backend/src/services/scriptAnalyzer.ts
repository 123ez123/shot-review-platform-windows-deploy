import OpenAI from 'openai'
import { config } from '../config.js'
import type { AnalyzedShot, AssetMention, EmotionTable, BeatAnalysis, ReviewResult } from '../types.js'
import { extractAssetMentions } from './assetMentionExtractor.js'
import { buildPrompt } from './promptBuilder.js'
import {
  defaultScriptAnalyzePrompt,
  readPhase0Prompt,
  readPhaseAPrompt,
  readPhaseBPrompt,
  readReviewPrompt,
} from './promptSettings.js'

// ============================================================
// 工具函数
// ============================================================

function firstMentionName(mentions: AssetMention[], type: AssetMention['type']) {
  return mentions.find((mention) => mention.type === type)?.name
}


// ============================================================
// 从 description 文本中提取景别/角度/情绪（兜底）
// ============================================================
function extractShotMeta(description: string): { shot_type: string; camera_angle: string; emotion_tag: string } {
  const result = { shot_type: '', camera_angle: '', emotion_tag: '' }
  if (!description) return result

  // 景别提取（按优先级从精确到模糊，特写需要排除面部/额头/脸部/极等前缀）
  if (/面部特写|额头特写|脸部特写|嘴唇特写|瞳孔放大/.test(description)) result.shot_type = 'ECU'
  else if (/极特写|ECU/.test(description)) result.shot_type = 'ECU'
  else if (/特写(?!图)|CU(?![a-zA-Z])|近摄/.test(description)) result.shot_type = 'CU'
  else if (/近景|MCU|半身|胸部以上/.test(description)) result.shot_type = 'MCU'
  else if (/中景|MS(?![a-zA-Z])/.test(description)) result.shot_type = 'MS'
  else if (/全景|FS(?![a-zA-Z])|全身/.test(description)) result.shot_type = 'FS'
  else if (/远景|ELS|大远景|远摄|俯视全景/.test(description)) result.shot_type = 'ELS'
  else if (/过肩|OTS/.test(description)) result.shot_type = 'OTS'
  else if (/定格/.test(description)) result.shot_type = 'ECU'
  // 兜底：按镜头常见的描述词推断
  else if (/俯视镜头|俯视/.test(description)) result.shot_type = 'FS'
  else if (/身体弹跳|悬空定格/.test(description)) result.shot_type = 'MS'

  // 拍摄角度提取
  if (/仰角|仰视|从下往上|从下方升起/.test(description)) result.camera_angle = '仰角'
  else if (/俯角|俯视镜头|俯视|俯瞰|俯拍/.test(description)) result.camera_angle = '俯角'
  else if (/鸟瞰|顶视|上帝视角/.test(description)) result.camera_angle = '鸟瞰顶视'
  else if (/虫视|底角|地面仰拍/.test(description)) result.camera_angle = '虫视底角'
  else if (/透视扭曲|广角畸变|鱼眼/.test(description)) result.camera_angle = '透视扭曲'
  else if (/过肩|OTS/.test(description)) result.camera_angle = '过肩'
  else if (/POV|主视角|第一人称|主观视角/.test(description)) result.camera_angle = 'POV'
  else if (/低角度/.test(description)) result.camera_angle = '低角度'
  else if (/平视|平角度|平摄/.test(description)) result.camera_angle = '平视'
  // 兜底：有俯视描述没匹配到上面 → 俯角
  else if (/俯视/.test(description)) result.camera_angle = '俯角'

  // 情绪标签提取（扩展关键词覆盖）
  if (/焦急|慌乱|焦躁|急迫|慌张|急躁|不安/.test(description)) result.emotion_tag = '焦急'
  else if (/惊恐|恐慌|害怕|恐惧|惊吓|悚然/.test(description)) result.emotion_tag = '惊恐'
  else if (/愤怒|暴怒|狂怒|生气|发怒/.test(description)) result.emotion_tag = '愤怒'
  else if (/悲伤|忧伤|难过|绝望|沮丧|哀伤/.test(description)) result.emotion_tag = '悲伤'
  else if (/喜悦|开心|兴奋|狂喜|欢笑|大笑|笑眯眯|笑得|爆笑/.test(description)) result.emotion_tag = '喜悦'
  else if (/困惑|纠结|犹豫|不解|疑惑|迷茫/.test(description)) result.emotion_tag = '困惑'
  else if (/尴尬|害羞|腼腆|脸红|不好意思|窘迫|僵硬/.test(description)) result.emotion_tag = '尴尬'
  else if (/紧张|发抖|颤抖|紧绷|绷紧/.test(description)) result.emotion_tag = '紧张'
  else if (/温情|温柔|浅笑|温暖|柔和|沉静/.test(description)) result.emotion_tag = '温情'
  else if (/不屑|轻蔑|轻视|鄙夷/.test(description)) result.emotion_tag = '不屑'
  else if (/顿悟|恍然|猛然|忽然明白/.test(description)) result.emotion_tag = '顿悟'
  else if (/震惊|瞪大|瞪圆|惊呆|说不出话|张大/.test(description)) result.emotion_tag = '震惊'
  else if (/放松|松弛|舒缓|瘫坐|擦汗/.test(description)) result.emotion_tag = '放松'

  return result
}

type Tier = 'S' | 'A' | 'B' | 'C'

function normalizeBeatId(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value.trim())
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function visibleCharacterCount(text: string, mentions: AssetMention[]) {
  const names = mentions
    .filter((mention) => mention.type === 'character')
    .map((mention) => mention.name.trim())
    .filter(Boolean)
  return new Set(names.filter((name) => {
    const shortName = name.replace(/精灵$/g, '')
    return text.includes(name) || (!!shortName && text.includes(shortName))
  })).size
}

function beatCharacterCount(beatId: number | undefined, beatAnalysis?: BeatAnalysis | null) {
  if (!beatId || !beatAnalysis?.beats?.length) return 0
  return beatAnalysis.beats.find((beat) => beat.beat_id === beatId)?.characters_present?.length ?? 0
}

// ============================================================
// 制作等级复核：模型给 tier 后，代码按既定规则再纠偏
// ============================================================
function normalizeTierByRules(shot: AnalyzedShot, mentions: AssetMention[], beatAnalysis?: BeatAnalysis | null): Tier {
  // 分级只看剧本文本和导演画面描述；prompt 里有通用制作规则，混进去会误判。
  const text = `${shot.script_text ?? ''}\n${shot.description ?? ''}`
  const beatChars = beatCharacterCount(shot.beat_id, beatAnalysis)
  const visibleChars = visibleCharacterCount(text, mentions)
  const charCount = Math.max(beatChars, visibleChars)
  const shotType = shot.shot_type ?? ''
  const isDetailShot = /(屏幕|按钮|手指|手部|指尖|通讯卡|道具|齿轮|星灯|裂纹|倒影|嘴唇|眼睛|瞳孔|头顶|花瓣|光标)/.test(text)
  const isEmptyOrSetting = /(空镜|定场|外景|花店外景|无角色|尚未出现)/.test(text)
  const isKeyEmotion = /(关键|转折|高潮|冲突|对峙|爆发|崩溃|决裂|重逢|离别|释然|告别|成长|修复完成)/.test(text)
  const isActionDense = /(打斗|碰撞|弹射|飞溅|追逐|冲刺|攻击|拳|踢|战斗|爆炸|剧烈|高速|群体|风暴|覆盖|扩散)/.test(text)

  // S 级：大量角色同场，通常需要人工制作兜底。
  if (charCount >= 5) return 'S'

  // C 级：空镜、定场、屏幕/手部/道具/局部特写，低优先级。
  if (visibleChars === 0 || isEmptyOrSetting) return 'C'
  if ((shotType === 'ECU' || shotType === 'CU') && isDetailShot && visibleChars <= 1 && !isActionDense) return 'C'

  // A 级：多人复杂关键情绪/戏剧转折。普通单人特写不能升 A。
  if (charCount >= 4 && isKeyEmotion) return 'A'

  // B 级：常规 AI 生成镜头，包括双人表演、单人表演和动态动作。
  if (isActionDense) return 'B'
  return 'B'
}


function fallbackDescription(text: string, scene: string, mentions: AssetMention[]) {
  const character = firstMentionName(mentions, 'character') || '人物'
  const place = scene || firstMentionName(mentions, 'scene') || '场景中'
  return `中景，白天，平视角度拍摄，${character}在${place}根据剧本内容行动：${text}，静态3D动画分镜图，构图清晰。`
}

function fallbackAnalyze(script: string): AnalyzedShot[] {
  const chunks = script
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
  const rows = chunks.length ? chunks : [script.trim()]
  return rows.map((text, index) => {
    const mentions = extractAssetMentions(text)
    const scene = firstMentionName(mentions, 'scene') || ''
    const shot: AnalyzedShot = {
      shot_code: String((index + 1) * 10).padStart(4, '0'),
      scene,
      script_text: text,
      description: fallbackDescription(text, scene, mentions),
      prompt: '',
      shot_type: 'MS',
      camera_angle: '平视',
      asset_mentions: mentions,
    }
    shot.prompt = buildPrompt(shot)
    shot.tier = normalizeTierByRules(shot, mentions)
    return shot
  })
}

function parseJsonFromModel(content: string) {
  const trimmed = content.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim()
  const candidate = fenced || trimmed
  try {
    return JSON.parse(candidate)
  } catch {
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1))
    throw new Error('模型没有返回合法 JSON')
  }
}

function normalizeAssetMention(value: unknown): AssetMention | null {
  const item = value as { type?: string; name?: string; note?: string }
  const type: AssetMention['type'] =
    item.type === 'scene' || item.type === 'prop' || item.type === 'character' ? item.type : 'prop'
  const name = String(item.name ?? '').trim()
  if (!name) return null
  return { type, name, note: item.note?.trim() || undefined }
}

function sanitizeFilmPromptText(value: string) {
  return value
    .replace(/头顶(冒出|出现|升出|飘出|弹出)?[^，。；\n]*(问号|感叹号|灯泡|气泡|文字泡|省略号|弹幕|黑线|星星|爱心)[^，。；\n]*/g, '用面部表情和身体反应表现情绪')
    .replace(/（?代替(问号|感叹号|灯泡|文字泡|气泡|弹幕|星星)[^，。；\n）]*）?/g, '以抽象光影脉冲表现情绪')
    .replace(/(问号|感叹号|灯泡|文字泡|省略号气泡|气泡|弹幕|黑线|漫画速度线|爱心眼|星星符号)/g, '电影化情绪光影')
    .replace(/(脚底发力|落地|地面脚印)/g, '悬浮姿态变化')
    .replace(/(然后|接着|随后|与此同时|同时)/g, '，')
}

function normalizeShots(value: unknown, script: string, beatAnalysis?: BeatAnalysis | null): AnalyzedShot[] {
  const maybeArray = Array.isArray(value)
    ? value
    : typeof value === 'object' && value && Array.isArray((value as { shots?: unknown }).shots)
      ? (value as { shots: unknown[] }).shots
      : null
  if (!maybeArray) return fallbackAnalyze(script)
  const shots = maybeArray.map((item, index) => {
    const raw = item as Partial<AnalyzedShot>
    const scriptText = String(raw.script_text || raw.description || '').trim() || `镜头 ${index + 1}`
    const rawMentions = Array.isArray(raw.asset_mentions) ? raw.asset_mentions : []
    const modelMentions = rawMentions
      .map(normalizeAssetMention)
      .filter((mention): mention is NonNullable<typeof mention> => Boolean(mention))
    const mentions = modelMentions.length
      ? modelMentions
      : extractAssetMentions(`${raw.scene ?? ''}\n${scriptText}\n${raw.description ?? ''}`)
    const scene = String(raw.scene || firstMentionName(mentions, 'scene') || '').trim()
    const description = sanitizeFilmPromptText(
      String(raw.description || '').trim() || fallbackDescription(scriptText, scene, mentions)
    )
    const shot: AnalyzedShot = {
      shot_code: raw.shot_code || String((index + 1) * 10).padStart(4, '0'),
      scene,
      script_text: scriptText,
      description,
      prompt: raw.prompt ? sanitizeFilmPromptText(raw.prompt) : '',
      shot_type: raw.shot_type || '',
      camera_angle: raw.camera_angle || '',
      emotion_tag: raw.emotion_tag || '',
      comedy_amplify: raw.comedy_amplify ?? false,
      beat_id: normalizeBeatId(raw.beat_id),
      tier: (raw.tier as Tier) || '',
      asset_mentions: mentions,
    }
        // 如果 LLM 没填结构化字段，从 description 文本中提取
    if (!shot.shot_type || !shot.camera_angle || !shot.emotion_tag) {
      const meta = extractShotMeta(shot.description)
      shot.shot_type = shot.shot_type || meta.shot_type
      shot.camera_angle = shot.camera_angle || meta.camera_angle
      shot.emotion_tag = shot.emotion_tag || meta.emotion_tag
    }
    // tier 不直接相信模型，统一按制作规则复核，避免普通特写被误标成 A。
    shot.tier = normalizeTierByRules(shot, mentions, beatAnalysis)
    shot.prompt = shot.prompt || buildPrompt(shot)
    return shot
  })
  return ensureCameraVariation(shots)
}

function nextCameraAngle(index: number) {
  return ['俯角', '仰角', '过肩', '低角度'][index % 4]
}

function rewriteCameraText(text: string | undefined, nextAngle: string) {
  if (!text) return text
  return text
    .replace(/(平视|仰角|俯角|过肩|POV|低角度|鸟瞰顶视|虫视底角|透视扭曲)(机位|角度)?/, `${nextAngle}$2`)
}

function ensureCameraVariation(shots: AnalyzedShot[]) {
  const result = [...shots]
  for (let i = 2; i < result.length; i++) {
    const a = result[i - 2]
    const b = result[i - 1]
    const c = result[i]
    if (a.beat_id !== b.beat_id || b.beat_id !== c.beat_id) continue
    if (!a.camera_angle || !b.camera_angle || !c.camera_angle) continue
    if (a.camera_angle === b.camera_angle && b.camera_angle === c.camera_angle) {
      const nextAngle = nextCameraAngle(i)
      b.camera_angle = nextAngle
      b.description = rewriteCameraText(b.description, nextAngle) || b.description
      b.prompt = rewriteCameraText(b.prompt, nextAngle) || b.prompt
    }
  }
  return result
}

function issueShotCodes(review: ReviewResult, shots: AnalyzedShot[]) {
  const known = new Set(shots.map((shot) => String(shot.shot_code ?? '').trim()).filter(Boolean))
  const codes = new Set<string>()
  for (const issue of review.issues ?? []) {
    const code = String(issue.shot_code ?? '').trim()
    if (known.has(code)) codes.add(code)
  }
  return [...codes]
}

function mergeRepairedShots(current: AnalyzedShot[], repaired: AnalyzedShot[], allowedCodes: string[]) {
  const allowed = new Set(allowedCodes)
  const repairedByCode = new Map<string, AnalyzedShot>()
  for (const shot of repaired) {
    const code = String(shot.shot_code ?? '').trim()
    if (allowed.has(code)) repairedByCode.set(code, shot)
  }

  // 只替换审核点名的问题镜头，其他镜头保持原样，避免好镜头被重新生成带偏。
  return current.map((shot) => {
    const code = String(shot.shot_code ?? '').trim()
    return repairedByCode.get(code) ?? shot
  })
}

function buildTargetedRepairPrompt(params: {
  phaseBPrompt: string
  issuesText: string
  targetCodes: string[]
}) {
  return [
    params.phaseBPrompt,
    '',
    '【局部修复模式：最高优先级】',
    '上一轮自动审核没有通过，但这次禁止重新生成整套分镜。',
    `你只能修改这些有问题的镜头：${params.targetCodes.join('、')}。`,
    '没有列出的镜头必须保持不变，因此不要在输出里返回它们。',
    '输出 JSON 格式仍然是 {"shots":[...]}，但 shots 数组只允许包含上述镜头号。',
    '每个返回镜头必须保留原 shot_code、beat_id、scene、script_text 的对应关系，只修正审核指出的问题字段。',
    '',
    '【上一轮审核问题（必须逐条修正）】',
    params.issuesText,
  ].join('\n')
}

// ============================================================
// LLM 调用封装
// ============================================================

type PipelineCallback = (phase: string, detail?: string) => void

const openai = new OpenAI({ apiKey: config.llm.apiKey, baseURL: config.llm.baseUrl })
const PHASE_B_BEATS_PER_CALL = 2
const MAX_REPAIR_TARGETS = 12

async function callLLM(systemPrompt: string, userContent: string, responseFormat: 'json_object' | 'text' = 'json_object') {
  const response = await openai.chat.completions.create({
    model: config.llm.model,
    temperature: 0.2,
    max_tokens: 16384,
    response_format: { type: responseFormat },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
  })
  return response.choices[0]?.message?.content ?? ''
}

async function parseJsonWithRepair(content: string, label: string, onProgress?: PipelineCallback) {
  try {
    return parseJsonFromModel(content)
  } catch (err) {
    onProgress?.('json_repair', `${label} JSON 解析失败，正在修复格式...`)
    const repaired = await callLLM(
      [
        '你是严格的 JSON 修复器。',
        '只修复用户提供内容里的 JSON 语法错误，例如缺逗号、缺括号、尾逗号、被 Markdown 包住、字符串引号错误。',
        '不要重写内容，不要增删镜头，不要改字段含义，不要解释。',
        '输出必须是一个合法 JSON object。',
      ].join('\n'),
      [
        `【需要修复的内容类型】${label}`,
        '【原始内容】',
        content,
      ].join('\n\n')
    )
    return parseJsonFromModel(repaired)
  }
}

function chunkBeats(beatAnalysis: BeatAnalysis, size = PHASE_B_BEATS_PER_CALL): BeatAnalysis[] {
  const chunks: BeatAnalysis[] = []
  for (let index = 0; index < beatAnalysis.beats.length; index += size) {
    const beats = beatAnalysis.beats.slice(index, index + size)
    chunks.push({
      beats,
      emotion_curve_summary: beatAnalysis.emotion_curve_summary,
      comedy_beats: (beatAnalysis.comedy_beats ?? []).filter((beatId) => beats.some((beat) => beat.beat_id === beatId)),
    })
  }
  return chunks
}

function renumberShots(shots: AnalyzedShot[]) {
  return shots.map((shot, index) => ({
    ...shot,
    shot_code: String((index + 1) * 10).padStart(4, '0'),
  }))
}

function splitCoverageUnits(text: string) {
  return text
    .split(/(?:\n+|[。！？!?；;]+|(?=△))/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 8)
}

function normalizeCoverageText(text: string) {
  return text.replace(/[\s，,。！？!?；;：:“”"'‘’（）()【】《》、…—\-]+/g, '')
}

function hasCoverageOverlap(source: string, rendered: string) {
  const renderedText = normalizeCoverageText(rendered)
  return splitCoverageUnits(source).some((unit) => {
    const normalized = normalizeCoverageText(unit)
    if (!normalized) return false
    if (renderedText.includes(normalized)) return true
    return normalized.length >= 18 && renderedText.includes(normalized.slice(0, 18))
  })
}

function enrichChunkWithSourceText(chunk: BeatAnalysis, emotionTable?: EmotionTable | null) {
  if (!emotionTable?.paragraphs?.length) return chunk
  const paragraphTextById = new Map(
    emotionTable.paragraphs.map((paragraph) => [paragraph.para_id, paragraph.text])
  )
  return {
    ...chunk,
    beats: chunk.beats.map((beat) => ({
      ...beat,
      source_texts: beat.para_ids
        .map((paraId) => paragraphTextById.get(paraId)?.trim())
        .filter((text): text is string => Boolean(text)),
    })),
  }
}

function ensureSourceCoverage(
  shots: AnalyzedShot[],
  emotionTable?: EmotionTable | null,
  beatAnalysis?: BeatAnalysis | null,
  onProgress?: PipelineCallback
) {
  if (!emotionTable?.paragraphs?.length) return shots
  const renderedScript = shots.map((shot) => shot.script_text ?? '').join('\n')
  const missingParagraphs = emotionTable.paragraphs.filter((paragraph) => {
    const text = paragraph.text?.trim()
    return text && !hasCoverageOverlap(text, renderedScript)
  })
  if (!missingParagraphs.length) return shots

  onProgress?.('coverage_repair', `检测到 ${missingParagraphs.length} 段原剧本文字未进入镜头列表，已用基础拆分补齐。`)
  const beatByParaId = new Map<number, number>()
  for (const beat of beatAnalysis?.beats ?? []) {
    for (const paraId of beat.para_ids ?? []) beatByParaId.set(paraId, beat.beat_id)
  }
  const fallbackShots = missingParagraphs.flatMap((paragraph) =>
    fallbackAnalyze(paragraph.text).map((shot) => ({
      ...shot,
      beat_id: beatByParaId.get(paragraph.para_id) ?? shot.beat_id,
    }))
  )
  return renumberShots([...shots, ...fallbackShots])
}

async function generateShotsByBeatChunks(params: {
  script: string
  worldContext: string
  beatAnalysis: BeatAnalysis
  emotionTable?: EmotionTable | null
  onProgress?: PipelineCallback
}) {
  const phaseBPrompt = await readPhaseBPrompt()
  const allShots: AnalyzedShot[] = []
  const chunks = chunkBeats(params.beatAnalysis)

  for (const [index, chunk] of chunks.entries()) {
    const beatIds = chunk.beats.map((beat) => beat.beat_id).join('、')
    params.onProgress?.('phase_b', `正在生成动画分镜...（beat ${beatIds}，${index + 1}/${chunks.length}）`)
    const raw = await callLLM(
      phaseBPrompt,
      [
        params.worldContext,
        `【剧本】\n${params.script}`,
        `【当前只生成这些故事节拍】\n${JSON.stringify(enrichChunkWithSourceText(chunk, params.emotionTable), null, 2)}`,
        '【重要】只返回上述 beat_id 对应的 shots，不要返回其他 beat。shot_code 可临时填写，系统会统一重排。',
      ].join('\n\n')
    )
    const parsed = await parseJsonWithRepair(raw, `Phase B 分镜镜头 beat ${beatIds}`, params.onProgress)
    const shots = normalizeShots(parsed, params.script, params.beatAnalysis)
      .filter((shot) => chunk.beats.some((beat) => beat.beat_id === shot.beat_id))
    allShots.push(...shots)
  }

  return renumberShots(allShots)
}

// ============================================================
// 四阶段流水线
// ============================================================

export async function analyzeScriptPipeline(
  script: string,
  worldview?: string,
  onProgress?: PipelineCallback
): Promise<{
  shots: AnalyzedShot[]
  review: ReviewResult | null
  beats: BeatAnalysis | null
}> {
  // 无 API Key → 降级
  if (!config.llm.apiKey) {
    onProgress?.('fallback')
    return {
      shots: fallbackAnalyze(script),
      review: { status: 'fail', issues: [], rounds: 0 },
      beats: null,
    }
  }

  // 世界观上下文（注入到各阶段 user content）
  const worldContext = worldview?.trim()
    ? `\n【世界观设定（必须严格遵守）】\n${worldview.trim()}\n`
    : ''

  try {
    // ---- Phase 0: 情感线提取 ----
    onProgress?.('phase_0', '正在提取情感线...')
    const emotionRaw = await callLLM(await readPhase0Prompt(), script)
    const emotionTable = await parseJsonWithRepair(emotionRaw, 'Phase 0 情感线', onProgress) as EmotionTable
    const emotionText = JSON.stringify(emotionTable, null, 2)

    // ---- Phase A: 故事节拍 ----
    onProgress?.('phase_a', '正在构建故事节拍...')
    const beatRaw = await callLLM(
      await readPhaseAPrompt(),
      `【剧本】\n${script}\n\n【情感分析表】\n${emotionText}${worldContext}`
    )
    const beatAnalysis = await parseJsonWithRepair(beatRaw, 'Phase A 故事节拍', onProgress) as BeatAnalysis
    const beatText = JSON.stringify(beatAnalysis, null, 2)

    // ---- Phase B: 动画分镜生成 ----
    // 新手友好说明：这里不再一次性让模型生成全片。分块生成更稳定，
    // 某一段出错时也更容易修复，不会把前面已经好的镜头一起带乱。
    let shots: AnalyzedShot[] = await generateShotsByBeatChunks({ script, worldContext, beatAnalysis, emotionTable, onProgress })
    shots = ensureSourceCoverage(shots, emotionTable, beatAnalysis, onProgress)

    // ---- Phase C: 审核 + 最多 3 轮重试 ----
    const reviewPrompt = await readReviewPrompt()
    let reviewResult: ReviewResult = { status: 'fail', issues: [], rounds: 0 }

    for (let round = 1; round <= 3; round++) {
      onProgress?.('review', `正在自审核对（第 ${round} 轮）...`)
      try {
        const reviewRaw = await callLLM(
          reviewPrompt,
          `【故事节拍表】\n${beatText}\n\n【分镜镜头列表】\n${JSON.stringify({ shots }, null, 2)}`
        )
        reviewResult = await parseJsonWithRepair(reviewRaw, `Phase C 第 ${round} 轮审核`, onProgress) as ReviewResult
        reviewResult.rounds = round

        if (reviewResult.status === 'pass') break

        // 重试：只修审核点名的问题镜头，不再重生成整套分镜。
        if (round < 3) {
          const targetCodes = issueShotCodes(reviewResult, shots)
          if (!targetCodes.length) {
            onProgress?.('review', '审核未通过，但没有定位到具体镜头号，保留当前结果等待人工修改。')
            break
          }
          if (targetCodes.length > MAX_REPAIR_TARGETS) {
            onProgress?.('review', `审核定位到 ${targetCodes.length} 个问题镜头，超过自动局部修复上限 ${MAX_REPAIR_TARGETS}；为避免大面积重写，保留当前结果等待人工确认。`)
            break
          }

          const issuesText = JSON.stringify(reviewResult.issues, null, 2)
          onProgress?.('phase_b', `审核未通过，正在局部修复 ${targetCodes.length} 个问题镜头（第 ${round} 轮）...`)
          const shotsRaw = await callLLM(
            buildTargetedRepairPrompt({
              phaseBPrompt: await readPhaseBPrompt(),
              issuesText,
              targetCodes,
            }),
            [
              worldContext,
              `【剧本】\n${script}`,
              `【故事节拍表】\n${beatText}`,
              `【当前完整分镜列表（只能参考，不能整套重写）】\n${JSON.stringify({ shots }, null, 2)}`,
              `【本轮只允许返回这些镜头号】\n${targetCodes.join('、')}`,
            ].join('\n\n')
          )
          const repairedShots = normalizeShots(await parseJsonWithRepair(shotsRaw, `局部修复第 ${round} 轮`, onProgress), script, beatAnalysis)
          shots = ensureCameraVariation(mergeRepairedShots(shots, repairedShots, targetCodes))
        }
      } catch (reviewErr) {
        // review JSON 解析失败不降级，保留 Phase B 的结果
        console.warn('[analyzeScriptPipeline] 审核阶段解析失败，跳过审核:', (reviewErr as Error).message)
        reviewResult = { status: 'fail' as const, issues: [], rounds: round }
        break
      }
    }

    return { shots, review: reviewResult, beats: beatAnalysis }
  } catch (err) {
    // 任何异常降级到 fallback
    console.error('[analyzeScriptPipeline] error:', err)
    onProgress?.('fallback', '流水线异常，降级到基础拆分')
    return {
      shots: fallbackAnalyze(script),
      review: { status: 'fail', issues: [], rounds: 0 },
      beats: null,
    }
  }
}

// ============================================================
// 保留旧接口（向后兼容），内部调用四阶段流水线
// ============================================================

export async function analyzeScript(script: string): Promise<AnalyzedShot[]> {
  // 如果没有 API Key，走原单步 fallback（保持旧行为）
  if (!config.llm.apiKey) return fallbackAnalyze(script)
  
  try {
    // 有 API Key 则走四阶段流水线
    const { shots } = await analyzeScriptPipeline(script)
    return shots
  } catch {
    return fallbackAnalyze(script)
  }
}
