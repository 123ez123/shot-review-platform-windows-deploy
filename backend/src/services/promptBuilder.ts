import type { AnalyzedShot, AssetMention } from '../types.js'

type PromptShot = Pick<
  AnalyzedShot,
  'description' | 'scene' | 'script_text' | 'asset_mentions' | 'shot_type' | 'camera_angle' | 'emotion_tag' | 'comedy_amplify'
>

const SHOT_TYPE_CN: Record<string, string> = {
  ELS: '大远景',
  FS: '全景',
  MS: '中景',
  MCU: '近景',
  CU: '特写',
  OTS: '过肩',
  ECU: '极特写',
}

function label(type: AssetMention['type']) {
  if (type === 'character') return '角色'
  if (type === 'scene') return '场景'
  return '道具'
}

function compact(value?: string) {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function visibleScaleRule(shotType?: string) {
  if (shotType === 'ELS' || shotType === 'FS') {
    return '远景/全景只写画面里能清楚看见的大关系：场景范围、主体位置、整体动作和主要光色；不要写人物表情、手指、门窗纹理等细节。'
  }
  if (shotType === 'MS' || shotType === 'MCU') {
    return '中景/近景可以写主体动作、身体姿态和清楚可见的表情，但不要补充镜头内容里没有的细节。'
  }
  if (shotType === 'CU' || shotType === 'ECU') {
    return '特写只写当前特写主体能看见的局部，不补充画外场景和其他角色动作。'
  }
  return '只描述画面中能看见的主体、动作、构图和光线，不补充看不到的细节。'
}

export function buildPrompt(shot: PromptShot) {
  const description = compact(shot.description) || compact(shot.script_text) || '当前镜头画面'
  const scene = compact(shot.scene)
  const shotType = shot.shot_type ? (SHOT_TYPE_CN[shot.shot_type] || shot.shot_type) : ''
  const camera = [shotType, shot.camera_angle].filter(Boolean).join('，')
  const assetText = (shot.asset_mentions ?? [])
    .map((item) => `@${label(item.type)}:${item.name}${item.note ? `(${item.note})` : ''}`)
    .join(' ')

  return [
    `【画面】${camera ? `${camera}。` : ''}${description}`,
    scene ? `【场景】${scene}。` : '',
    `【可见范围】${visibleScaleRule(shot.shot_type)}`,
    assetText ? `【资产】${assetText}。只沿用这些已给定资产，不重新设计外观。` : '',
    '【限制】画面无文字、无编号、无漫画符号；不要写镜头中看不到的表情、道具、门窗、纹理或复杂背景细节。',
  ].filter(Boolean).join('\n')
}

export function buildPrompts(shots: PromptShot[]) {
  return shots.map((shot) => buildPrompt(shot))
}
