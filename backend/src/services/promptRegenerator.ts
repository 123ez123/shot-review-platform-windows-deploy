import OpenAI from 'openai'
import { config } from '../config.js'
import type { AssetMention, Shot } from '../types.js'

function mentionLabel(type: AssetMention['type']) {
  if (type === 'character') return '角色'
  if (type === 'scene') return '场景'
  return '道具'
}

function compact(value?: string) {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function shotSummary(shot?: Shot) {
  if (!shot) return '无'
  return [
    `镜头号：${shot.shot_code}`,
    shot.scene ? `场景：${shot.scene}` : '',
    shot.description ? `镜头内容：${compact(shot.description)}` : '',
  ].filter(Boolean).join('\n')
}

function assetText(mentions: AssetMention[] = []) {
  if (!mentions.length) return '无'
  return mentions
    .map((item) => `@${mentionLabel(item.type)}:${item.name}${item.note ? `(${item.note})` : ''}`)
    .join(' ')
}

function scaleRule(shot: Shot) {
  const text = `${shot.shot_type ?? ''} ${shot.description ?? ''}`
  if (/ELS|大远景|远景|全景|FS/.test(text)) {
    return '这是远景/全景：只描述场景范围、主体大位置、整体动作、主要光色。禁止写人物表情、眉眼、手指、衣料纹理、门窗细节、室内小物件等远景看不清的内容。'
  }
  if (/CU|ECU|特写|极特写/.test(text)) {
    return '这是特写：只描述特写里出现的主体局部，不补画外场景、其他角色或远处背景。'
  }
  return '只写当前景别能清楚看见的内容；看不清或镜头内容未提到的细节一律不写。'
}

function parsePrompt(content: string) {
  const trimmed = content.trim()
  const fenced = trimmed.match(/```(?:text|prompt)?\s*([\s\S]*?)```/i)?.[1]?.trim()
  return (fenced || trimmed).replace(/^["'`]+|["'`]+$/g, '').trim()
}

export async function regenerateShotPromptWithLLM(input: {
  shot: Shot
  previousShot?: Shot
  nextShot?: Shot
  worldview?: string
}) {
  if (!config.llm.apiKey) throw new Error('LLM_API_KEY is not configured')

  const client = new OpenAI({
    baseURL: config.llm.baseUrl,
    apiKey: config.llm.apiKey,
  })

  const systemPrompt = [
    '你是分镜画面提示词编辑，不是扩写小说的人。',
    '只根据导演修改后的“镜头内容 description”重写单镜头图像提示词。',
    '核心原则：画面里能看到什么就写什么；看不到、看不清、description 没有提到的内容不要补。',
    '远景和全景不能写人物表情、眉眼、手指动作、衣服纹理、门窗小细节、复杂室内摆设。',
    '不要为了显得专业而自动添加门、窗、桌椅、花架、玻璃、反光、空气颗粒、复杂阴影，除非 description 明确写了。',
    '不要改剧情，不要新增角色，不要新增道具，不要新增场景元素。',
    '输出要短，优先 3 到 5 行，每行一句；不要长篇分段，不要解释，不要 JSON。',
    '允许保留简短标签：【画面】【构图】【光线】【资产】【限制】。',
  ].join('\n')

  const userPrompt = [
    `【当前镜头号】\n${input.shot.shot_code}`,
    `【场景】\n${input.shot.scene || '未填写'}`,
    `【景别/可见范围规则】\n${scaleRule(input.shot)}`,
    `【导演修改后的镜头内容 description，必须以它为准】\n${input.shot.description || '未填写'}`,
    `【剧本原文，仅用于理解，不要把看不见的信息塞进画面】\n${input.shot.script_text || '未填写'}`,
    `【旧 prompt，仅供反面参考；如果它太复杂就舍弃】\n${input.shot.prompt || '无'}`,
    `【资产引用】\n${assetText(input.shot.asset_mentions)}`,
    `【项目世界观，仅保留画面中可见的硬约束】\n${input.worldview?.trim() || '无'}`,
    `【上一镜头上下文，只用于连续性，不要照抄细节】\n${shotSummary(input.previousShot)}`,
    `【下一镜头上下文，只用于连续性，不要照抄细节】\n${shotSummary(input.nextShot)}`,
    [
      '【输出格式】',
      '输出 3 到 5 行中文 prompt。',
      '每行尽量短。',
      '只写可见画面。',
      '如果是远景/全景，不写表情和小物件细节。',
      '最后一行可写：无文字、无编号、无漫画符号。',
    ].join('\n'),
  ].join('\n\n')

  const response = await client.chat.completions.create({
    model: config.llm.model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
  })

  const prompt = parsePrompt(response.choices[0]?.message?.content ?? '')
  if (!prompt) throw new Error('LLM returned an empty prompt')
  return prompt
}
