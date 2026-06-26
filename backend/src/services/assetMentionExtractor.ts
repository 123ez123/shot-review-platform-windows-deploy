import type { AssetMention } from '../types.js'

const characterHints = ['角色', '人物', '主人公', '男孩', '女孩', '老师', '导演', '铁面', '小朋友']
const sceneHints = ['场景', '室内', '室外', '厨房', '教室', '街道', '房间', '门口', '大厅']
const propHints = ['道具', '面团', '书包', '手机', '门', '桌子', '椅子', '护腕', '灯']

function uniqMentions(items: AssetMention[]) {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = `${item.type}:${item.name}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function collectByHints(text: string, hints: string[], type: AssetMention['type']) {
  return hints
    .filter((hint) => text.includes(hint))
    .map((name) => ({ type, name }))
}

export function extractAssetMentions(text: string): AssetMention[] {
  const tagMatches = [...text.matchAll(/[@＠](角色|人物|场景|道具|prop|scene|character)[:：]?\s*([\p{L}\p{N}_-]{1,24})/giu)]
  const tagged = tagMatches.map((match): AssetMention => {
    const rawType = match[1].toLowerCase()
    const type = rawType.includes('场景') || rawType === 'scene'
      ? 'scene'
      : rawType.includes('道具') || rawType === 'prop'
        ? 'prop'
        : 'character'
    return { type, name: match[2] }
  })
  return uniqMentions([
    ...tagged,
    ...collectByHints(text, characterHints, 'character'),
    ...collectByHints(text, sceneHints, 'scene'),
    ...collectByHints(text, propHints, 'prop'),
  ])
}
