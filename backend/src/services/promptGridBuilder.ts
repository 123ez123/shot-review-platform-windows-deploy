import OpenAI from 'openai'
import { config } from '../config.js'
import type { PromptGrid, Shot } from '../types.js'

const openai = new OpenAI({ apiKey: config.llm.apiKey, baseURL: config.llm.baseUrl })

function compact(value?: string) {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function removeComicLanguage(value: string) {
  return value
    .replace(/头顶(冒出|出现|升出|飘出|弹出)?[^，。；\n]*(问号|感叹号|灯泡|气泡|文字泡|省略号|弹幕|黑线|星星|爱心)[^，。；\n]*/g, '通过面部和身体反应表达情绪')
    .replace(/(问号|感叹号|灯泡|文字泡|省略号气泡|气泡|弹幕|黑线|漫画速度线|速度线|爱心眼|星星符号)/g, '电影化表演细节')
}

function sanitizePolishedPrompt(value: string) {
  return removeComicLanguage(value)
    .replace(/镜头号\s*[=:：]\s*[^\n。；]*/g, '')
    .replace(/(?:shot[_\s-]?code|shot\s*code)\s*[=:：]\s*[^\n。；]*/gi, '')
    .replace(/(?:镜头|Shot)\s*[#＃]?\s*\d{1,4}\s*[：:、.-]?/gi, '')
    .replace(/为\s*Nano Banana\s*\/\s*GPT Image 2\s*生成/g, '')
    .replace(/生成时/g, '画面中')
    .replace(/请你/g, '')
    .replace(/模型/g, '画面')
    .replace(/Panel\s*(\d{1,2})\s*[：:、.-]?/gi, '第 $1 格')
    .replace(/禁止任何漫画符号[^。；\n]*(。|；)?/g, '情绪只通过真实 3D 表演、镜头、光影、粒子和道具反应传达。')
    .replace(/禁止出现任何漫画符号[^。；\n]*(。|；)?/g, '所有情绪都用真实 3D 表演、镜头运动、光影变化和粒子效果传达。')
    .replace(/不要出现[^。；\n]*(漫画|符号|文字)[^。；\n]*(。|；)?/g, '情绪只通过真实 3D 表演、镜头、光影、粒子和道具反应传达。')
    .replace(/不出现编号、电影化表演细节、拟声字、漫画标记/g, '不出现编号文字、拟声字或二维漫画标记')
    .replace(/不出现任何编号文字、电影化表演细节、拟声字或二维漫画标记/g, '不出现任何编号文字、拟声字或二维漫画标记')
    .replace(/无任何漫画符号（[^）]*电影化表演细节[^）]*）/g, '无任何二维漫画符号')
    .replace(/电影化表演细节(?:、电影化表演细节){2,}/g, '二维漫画符号')
    .replace(/文字电影化表演细节(?:、电影化表演细节)*/g, '文字泡')
    .replace(/不带漫画符号、文字泡、拟声字/g, '不带漫画符号、文字泡、气泡、拟声字')
    .replace(/与\s*Panel\s*\d+\s*连续/g, '与相邻画面连续')
    .replace(/与Panel\s*\d+连续/g, '与相邻画面连续')
    .replace(/不接触地面[^。；\n]*(。|；)?/g, '所有精灵全程保持离地悬浮。')
    .replace(/不站立、?行走、?跑步[^。；\n]*(。|；)?/g, '运动方式仅为漂浮、绕飞、空中停顿和空中转身。')
    .replace(/不站地或走路/g, '保持离地悬浮')
    .replace(/不走路/g, '保持漂浮移动')
    .replace(/不站立/g, '保持悬浮姿态')
    .replace(/站立/g, '悬浮')
    .replace(/行走|走路|跑步/g, '漂浮移动')
    .replace(/落地/g, '悬浮停顿')
    .replace(/脚底发力/g, '悬浮轨迹变化')
    .replace(/(不能|不得|不可|禁止)站地、?漂浮移动或漂浮移动或悬浮停顿/g, '始终离地悬浮')
    .replace(/(不能|不得|不可|禁止)站地、?漂浮移动、?漂浮移动或悬浮停顿/g, '始终离地悬浮')
    .replace(/(不能|不得|不可|禁止)站地、?漂浮移动、?漂浮移动、?悬浮停顿/g, '始终离地悬浮')
    .replace(/(不能|不得|不可|禁止)[^。；\n]*(悬浮停顿|漂浮移动)[^。；\n]*(。|；)?/g, '始终离地悬浮，用漂移、绕飞、空中停顿表达运动。')
    .replace(/禁止悬浮、?漂浮移动(?:或|、)漂浮移动/g, '禁止站地、走路或跑步')
    .replace(/不能悬浮、?漂浮移动(?:或|、)漂浮移动/g, '不能站地、走路或跑步')
    .replace(/不可悬浮、?漂浮移动(?:或|、)漂浮移动/g, '不可站地、走路或跑步')
    .replace(/不能站地、?漂浮移动(?:或|、)漂浮移动/g, '不能站地、走路或跑步')
    .replace(/不可站地、?漂浮移动(?:或|、)漂浮移动/g, '不可站地、走路或跑步')
    .replace(/不能有[^。；\n]*(漂浮移动|悬浮停顿)[^。；\n]*姿态/g, '不能站地、走路、跑步、落地或接触地面')
    .replace(/不得有[^。；\n]*(漂浮移动|悬浮停顿)[^。；\n]*姿态/g, '不得站地、走路、跑步、落地或接触地面')
    .replace(/不得出现站地[^。；\n]*(漂浮移动|悬浮轨迹变化)[^。；\n]*/g, '不得出现站地、走路、跑步、落地或接触地面')
    .replace(/不能出现站地[^。；\n]*(漂浮移动|悬浮轨迹变化)[^。；\n]*/g, '不能出现站地、走路、跑步、落地或接触地面')
    .replace(/所有精灵必须离地悬浮/g, '所有精灵离地悬浮')
    .replace(/不站地、?不?漂浮移动、?不?漂浮移动/g, '不站地、不走路、不跑步')
    .replace(/不站地、?保持漂浮移动、?不漂浮移动/g, '不站地、不走路、不跑步')
    .replace(/不能站地、?不能?漂浮移动、?不能?漂浮移动/g, '不能站地、不能走路、不能跑步')
    .replace(/不能站地、?保持漂浮移动、?不能漂浮移动/g, '不能站地、不能走路、不能跑步')
    .replace(/不可站地、?不可?漂浮移动、?不可?漂浮移动/g, '不可站地、不可走路、不可跑步')
    .replace(/不可站地、?保持漂浮移动、?不可漂浮移动/g, '不可站地、不可走路、不可跑步')
    .replace(/(禁止|不得|不能)([^。；\n]*(?:漫画|文字|符号|编号|拟声字|字幕)[^。；\n]*)/g, '画面无$2')
    .replace(/电影化表演细节(?:、电影化表演细节)*/g, '文字标记')
}

function cleanWorldview(value?: string) {
  return compact(value)
    .replace(/问号|感叹号|灯泡|文字气泡|文字泡|气泡|弹幕|星星|漂浮文字|内心小剧场/g, '漫画化符号')
}

function shotTypeName(value?: string) {
  const map: Record<string, string> = {
    ELS: '大远景',
    FS: '全景',
    MS: '中景',
    MCU: '近景',
    CU: '特写',
    OTS: '过肩',
    ECU: '极特写',
  }
  return value ? `${map[value] ?? value}(${value})` : '中景(MS)'
}

function worldviewForPanel(worldview?: string) {
  const text = cleanWorldview(worldview)
  if (!text) return '遵循项目世界观和用户参考图。'
  if (/悬浮|漂浮|飞/.test(text)) return `${text} 本格中出现的精灵必须保持离地悬浮，用空中停顿、漂移、绕飞表达运动，不能站地或走路。`
  return text
}

function sameScene(a?: Shot, b?: Shot) {
  if (!a || !b) return false
  return compact(a.scene) && compact(a.scene) === compact(b.scene)
}

function sameBeat(a?: Shot, b?: Shot) {
  if (!a || !b) return false
  return a.beat_id !== undefined && a.beat_id === b.beat_id
}

function sameEmotion(a?: Shot, b?: Shot) {
  if (!a || !b) return false
  return compact(a.emotion_tag) && compact(a.emotion_tag) === compact(b.emotion_tag)
}

function targetPanelCount(count: number): 4 | 6 | 9 {
  if (count <= 4) return 4
  if (count <= 6) return 6
  return 9
}

function layoutFor(count: 4 | 6 | 9): '2x2' | '2x3' | '3x3' {
  if (count === 4) return '2x2'
  if (count === 6) return '2x3'
  return '3x3'
}

function sceneForGroup(shots: Shot[]) {
  const scenes = shots.map((shot) => compact(shot.scene)).filter(Boolean)
  return scenes[0] || '连续剧情片段'
}

function summaryForGroup(shots: Shot[]) {
  const start = compact(shots[0]?.script_text || shots[0]?.description)
  const end = compact(shots[shots.length - 1]?.script_text || shots[shots.length - 1]?.description)
  if (!start && !end) return '一段连续表演分镜'
  if (start === end || !end) return start.slice(0, 80)
  return `${start.slice(0, 44)} → ${end.slice(0, 44)}`
}

function assetNames(shots: Shot[], type: 'character' | 'scene' | 'prop') {
  const names = new Set<string>()
  for (const shot of shots) {
    for (const mention of shot.asset_mentions ?? []) {
      if (mention.type === type && compact(mention.name)) names.add(compact(mention.name))
    }
  }
  return [...names]
}

function coreCharacterRule(characters: string[]) {
  if (characters.length <= 1) return ''
  return `本组核心角色：${characters.join('、')}。全景、中景、过肩和多人镜头要保持核心角色可追踪；脸部特写、手部特写、道具特写只描述画面真实看得到的主体，不硬塞其他角色。若某格是单主体特写，相邻格必须交代其他核心角色的位置或反应，保证连续性。`
}

function characterPositionContract(characters: string[]) {
  if (characters.length <= 1) return ''
  return [
    `核心角色站位追踪：${characters.join('、')} 是本组连续画面的核心角色。`,
    '每一格都要让观众知道这些角色在空间中的关系：多人镜头写清左/中/右、前景/中景/背景、朝向和视线；单主体特写只写画面真实可见的人或道具，但相邻格要用过肩、边缘剪影、倒影、虚化背景或下一格反应重新交代其他核心角色。',
    '角色离开画面必须有动作原因；没有离开原因时，不能让核心角色在连续格中凭空消失。',
  ].join(' ')
}

function cameraVarietyPlan(panelIndex: number, panelCount: 4 | 6 | 9) {
  const plans: Record<4 | 6 | 9, string[]> = {
    4: [
      '镜头变化建议：定场远/全景，根据场景需要用平视、轻微俯角或斜向纵深交代空间方向。',
      '镜头变化建议：过肩中景，前景保留另一角色肩颈或剪影，形成视线关系。',
      '镜头变化建议：近景或桌面高度特写，用前景遮挡和透视突出剧情动作；只有需要力量/压迫时才用低角度。',
      '镜头变化建议：拉回中远景或宽景收束，让所有核心角色和关键道具同框；高角度只在需要总览或弱势感时使用。',
    ],
    6: [
      '镜头变化建议：远景/全景定场，按空间需求选择平视或轻微俯拍，建立角色距离。',
      '镜头变化建议：过肩中景，前景虚化一个角色，焦点给另一角色动作。',
      '镜头变化建议：近景，从桌面、地面或道具高度拍摄，强化道具和动作；低角度只用于压迫、仰望或力量变化。',
      '镜头变化建议：斜向侧拍中景，角色形成前后景错位，不能平铺站一排。',
      '镜头变化建议：特写或极特写，但用倒影/边缘轮廓保留其他核心角色。',
      '镜头变化建议：宽一些的收束镜头，后拉或稳定平视，所有核心角色同框；高角度仅在需要空间总览时使用。',
    ],
    9: [
      '镜头变化建议：远景/全景定场，用平视、轻微俯角或斜向纵深建立场景方向，选择必须符合剧情视点。',
      '镜头变化建议：过肩中景，前景虚化一个角色，焦点给另一角色反应。',
      '镜头变化建议：近景，从柜台/地面/道具高度拍摄，压出透视；只有角色被压迫、鼓起勇气或力量变化时才用低角度。',
      '镜头变化建议：中远景或高角度总览，展示道具位置和角色距离；如果只是平等交流，保持自然平视或斜侧视。',
      '镜头变化建议：手部动作近景或道具特写，浅景深，只拍画面真实可见主体，不硬塞其他角色。',
      '镜头变化建议：侧向跟拍/横向中景，表现角色位置变化和运动轨迹。',
      '镜头变化建议：前景微距、道具特写或环境留白镜头，用光影和空间压力承接情绪。',
      '镜头变化建议：双人/多人中景，稳定对视关系，情绪留停顿。',
      '镜头变化建议：宽景收束，可用后拉、稳定平视或轻微鸟瞰；鸟瞰只用于空间余韵、距离感或命运感。',
    ],
  }
  return plans[panelCount][panelIndex - 1] ?? '镜头变化建议：与相邻格明显不同，避免重复平视中景。'
}

function shotLine(shot: Shot, panelIndex: number, characters: string[], worldview?: string) {
  const camera = `景别 ${shotTypeName(shot.shot_type)}，机位 ${shot.camera_angle || '平视'}`
  const emotion = shot.emotion_tag ? `情绪 ${shot.emotion_tag}` : '情绪按剧本自然推进'
  const action = removeComicLanguage(compact(shot.prompt || shot.description || shot.script_text))
  const scene = compact(shot.scene) || '当前场景'
  const characterContinuity = coreCharacterRule(characters)
  // “第几格”只帮助模型理解九宫格阅读顺序，不允许变成画面里的编号文字。
  return [
    `第 ${panelIndex} 格（只表示阅读顺序，不要画出编号）：${camera}。`,
    `构图与站位：角色放在画面三分线或视觉中心；明确左/中/右、前景/中景/背景关系；前景保留少量${scene}环境遮挡形成纵深，中景交代人物相对距离和朝向，背景保持连续。`,
    characterContinuity,
    `表演动作：${action}`,
    `表情与情绪：${emotion}，用眼神、眉毛、嘴角、肩颈、手指、身体重心和悬浮轨迹表达，不使用任何漫画符号或文字气泡。`,
    `电影镜头：透视关系准确，镜头高度和角度严格服务剧情；需要时使用过肩、低角度、前景遮挡或压缩空间制造电影感，不要像平面海报。`,
    `光线：主光方向明确，角色脸部可读，背景轻微景深。`,
    `世界观：${worldviewForPanel(worldview)}`,
  ].join(' ')
}

function fillerLine(panelIndex: number, kind: '定场' | '反应' | '过渡', shots: Shot[], characters: string[], worldview?: string) {
  const scene = sceneForGroup(shots)
  const characterContinuity = coreCharacterRule(characters)
  if (kind === '定场') return `第 ${panelIndex} 格（只表示阅读顺序，不要画出编号）：远景或全景(FS/ELS)，机位根据剧情视点选择平视、轻微俯角或斜向纵深。${scene}的清晰定场画面，交代角色站位/悬浮位置、人物距离和空间方向，为后续动作建立连续性；前景、中景、背景层次清楚。${characterContinuity} 世界观：${worldviewForPanel(worldview)}`
  if (kind === '反应') return `第 ${panelIndex} 格（只表示阅读顺序，不要画出编号）：特写(CU)或中近景(MCU)，轻微推近。角色对上一格动作做出明确面部反应，用眼神、呼吸、嘴角和肩颈表现情绪，不新增资产和剧情；若是单主体特写，只描述画面真实可见主体，其他核心角色由相邻格交代位置或反应。${characterContinuity} 世界观：${worldviewForPanel(worldview)}`
  return `第 ${panelIndex} 格（只表示阅读顺序，不要画出编号）：中景(MS)，顺接上一格运动方向。用一个连贯过渡动作连接前后格，保持同一场景、同一角色、同一悬浮高度和同一表演节奏；透视和站位不能跳变。${characterContinuity} 世界观：${worldviewForPanel(worldview)}`
}

function buildPrompt(group: Shot[], index: number, worldview?: string): PromptGrid {
  const panelCount = targetPanelCount(group.length)
  const layout = layoutFor(panelCount)
  const scene = sceneForGroup(group)
  const summary = summaryForGroup(group)
  const characters = assetNames(group, 'character')
  const scenes = assetNames(group, 'scene')
  const props = assetNames(group, 'prop')
  const panelLines = group.map((shot, shotIndex) => {
    const line = shotLine(shot, shotIndex + 1, characters, worldview)
    return `${line} ${cameraVarietyPlan(shotIndex + 1, panelCount)}`
  })
  const fillers: Array<'定场' | '过渡' | '反应'> = ['定场', '过渡', '反应']

  // 镜头不足 4/6/9 格时，补的是连续性格，不补新剧情。
  while (panelLines.length < panelCount) {
    panelLines.push(fillerLine(panelLines.length + 1, fillers[panelLines.length % fillers.length], group, characters, worldview))
  }

  const assetGuide = [
    characters.length ? `角色参考图：${characters.join('、')}` : '角色参考图：使用用户上传的人物设计图',
    scenes.length ? `场景参考图：${scenes.join('、')}` : '场景参考图：使用用户上传的场景设计图',
    props.length ? `道具参考图：${props.join('、')}` : '道具参考图：使用用户上传的道具设计图',
  ].join('；')
  const worldGuide = worldview?.trim()
    ? `世界观约束：${cleanWorldview(worldview)}`
    : '世界观约束：遵循剧本已有设定，不额外发明资产外观。'
  const positionGuide = characterPositionContract(characters)

  const prompt = [
    `第 ${index} 组，${panelCount} 格连续分镜表，${layout} grid，场景：${scene}。专业 3D 动画电影 storyboard sheet，表现这一段连续剧情：${summary}。每一格都是独立 16:9 横向电影画幅。`,
    '',
    '风格声明：电影级 3D 动画分镜，镜头语言清晰，表演动作可读，情绪逐格递进。画面不要像单张海报，要像专业动画制作中的连续分镜板。',
    '',
    `资产引用说明：${assetGuide}。不要重新设计角色、场景和道具，不要编造资产外观细节；所有格都必须严格沿用用户提供的参考图作为唯一视觉资产依据。`,
    '',
    `视觉基调：${worldGuide} 色彩、光线和构图服务于剧本情绪，保持同一空间方向、角色站位和道具连续性。`,
    positionGuide,
    characters.length > 1 ? `核心角色连续性：本组核心角色是 ${characters.join('、')}。全景、中景、过肩和多人镜头要保持角色位置、朝向和视线关系可追踪；脸部特写、手部特写、道具特写只描述画面真实可见主体，不要为了凑人数硬塞其他角色。若某格只拍单主体特写，相邻格必须交代其他核心角色的位置或反应，保证观众知道他们仍在同一空间。` : '',
    '',
    `叙事节奏：按 storyboard sheet 的连续阅读方式组织，前段建立空间和人物关系，中段推进动作和冲突，后段给情绪峰值、反应或余韵。不要九格都同样密度；动作格更紧，情绪格允许留白、空镜、道具特写或背影停顿。`,
    '',
    `镜头设计规则：整组要混合远景/全景/中景/近景/特写，但每个选择都要服务剧情。远景交代空间，中景交代动作关系，近景和特写交代表情/手部/道具细节；平视用于自然交流，过肩用于视线关系，俯角用于空间总览或弱势压力，低角度/仰角用于力量、压迫或仰望。不要为了丰富而乱用角度。`,
    '',
    `Storyboard layout：整张图是 ${layout} 多宫格，清晰黑色细边框分隔；每一格都是独立 16:9 横向电影画幅，不能压成方图、竖图或窄条。整张图保持无字，只画电影画面；格内和格外都不要放任何可读文字或符号。`,
    '',
    '电影化要求：剧本里的漫画化符号和漂浮文字都要转译为真实 3D 表演、镜头、光线、粒子和道具反应，不添加任何二维贴纸式标记。',
    '',
    'Scene breakdown：',
    ...panelLines,
    '',
    'Art direction footer：相邻画面要在景别、动作、视线、前景遮挡、空间纵深或表演节奏上形成清晰差异；角度变化服务剧情，不为炫技乱用俯拍、低角度或鸟瞰。近景强调表情，远景强调空间关系，中景强调动作和肢体表演；所有角色脸、服装轮廓和道具跨格一致。',
    '',
    'Rendering footer：professional storyboard sheet, production-ready, clean readable grid frames, consistent characters, consistent environment, no extra characters, no redesigned props, no unrelated captions, aspect ratio 16:9.',
  ].join('\n')

  return {
    grid_id: `grid_${index}_${group.map((shot, shotIndex) => compact(shot.id || shot.shot_code || String(shotIndex + 1)).slice(-4)).join('_')}`,
    index,
    panel_count: panelCount,
    layout,
    shot_codes: group.map((shot) => shot.shot_code),
    scene,
    summary,
    prompt,
  }
}

function groupShots(shots: Shot[]) {
  const groups: Shot[][] = []
  let current: Shot[] = []

  for (const shot of shots) {
    const prev = current[current.length - 1]
    const keepsContinuity =
      current.length === 0 ||
      sameBeat(prev, shot) ||
      (sameScene(prev, shot) && current.length < 4) ||
      (sameScene(prev, shot) && sameEmotion(prev, shot))
    const shouldSplit = current.length >= 9 || (current.length >= 4 && !keepsContinuity)

    if (shouldSplit) {
      groups.push(current)
      current = []
    }
    current.push(shot)
  }
  if (current.length) groups.push(current)
  return groups
}

export function buildPromptGrids(
  shots: Shot[],
  worldview?: string,
  polishedPrompts: Record<string, { prompt: string; updated_at: string }> = {},
): PromptGrid[] {
  return groupShots(shots).map((group, index) => {
    const grid = buildPrompt(group, index + 1, worldview)
    const polished = polishedPrompts[grid.grid_id]?.prompt?.trim()
    // 已有润色稿时，前端只拿到最终稿；基础拆分稿不再暴露给用户。
    return polished ? { ...grid, prompt: polished, is_polished: true } : { ...grid, is_polished: false }
  })
}

export function findPromptGridSource(shots: Shot[], gridId: string, worldview?: string) {
  const groups = groupShots(shots)
  for (const [index, group] of groups.entries()) {
    const grid = buildPrompt(group, index + 1, worldview)
    if (grid.grid_id === gridId) return { grid, shots: group }
  }
  return null
}

function parsePolishedText(content: string) {
  const trimmed = content.trim()
  const fenced = trimmed.match(/```(?:text|prompt)?\s*([\s\S]*?)```/i)?.[1]?.trim()
  return fenced || trimmed
}

function buildPolishSystemPrompt() {
  return [
    '你是 3D 动画电影分镜提示词总监，负责把一组规则拼接的多宫格提示词润色成更专业、自然、可复制到 Nano Banana / GPT Image 2 的 storyboard sheet prompt。',
    '',
    '重要：不要照抄通用 storyboard skill 模板。你只参考专业 storyboard sheet 的组织方式，必须结合本项目流程：导演审核表格、单镜头详细 prompt、世界观、角色/场景/道具参考图、多张 4/6/9 宫格连续分镜。',
    '',
    '硬性约束：',
    '1. 不改变宫格数量、layout、画面阅读顺序和剧情顺序。',
    '2. 不新增剧情，不删除关键动作，不新增角色。',
    '3. 不重新设计角色、场景、道具外观；只引用用户上传的参考图。',
    '4. 必须遵守世界观。若世界观写精灵悬浮，所有精灵都必须离地悬浮，不能站地、走路、跑步、落地、脚底发力。',
    '5. 通讯工具如果设定为通讯卡，就不能写成智能手机。',
    '6. 禁止任何漫画符号或漂浮文字：问号、感叹号、灯泡、文字泡、气泡、弹幕、黑线、漫画速度线、爱心眼、星星符号、拟声字漂浮。',
    '7. 最终输出绝对不能出现原始后台排序编号或英文编号字样，也不能要求画面里显示编号。只能用“第一格、第二格……”表达九宫格阅读顺序。',
    '8. 每一格都必须像一个单独可生成的电影画面：剧情承接前后格，表演有起势/停顿/反应，人物站位稳定，不能写成镜头清单。',
    '9. 多人物必须写清左/中/右、前景/中景/背景、距离、朝向、视线关系；同一人物跨格位置变化必须有动作原因。',
    '10. 构图必须电影级：明确景别、机位高度、透视、前景遮挡、纵深、镜头角度、光线方向；节奏有快有慢，动作格更紧，情绪格留停顿；所有景别和角度都要有剧情理由。',
    '11. 九宫格成图必须是纯画面分镜，整张图无字；格内和格外都不要放任何可读文字或符号。',
    '12. 每一格都必须是独立 16:9 横向电影画幅，不能出现方形格、竖图格或被挤压的窄条画面。',
    '13. 多人物连续场景中，角色连续性靠镜头组维持：全景、中景、过肩和多人镜头要交代全部核心角色位置；脸部特写、手部特写、道具特写只描述真实可见主体，不硬塞其他角色；单主体特写的前后格必须补足其他核心角色的位置或反应。',
    '14. 景别和拍摄方式必须明显但合理：整组通常混合远景/全景/中景/近景/特写；角度根据故事功能选择，不能为了凑变化强行使用低角度、俯拍或鸟瞰。相邻格如果都是平视中近景，必须有明确的对白/反应逻辑，否则要改为更合适的构图。',
    '15. 参考 storyboard-prompt-builder 的节奏：前几格建立空间，中间格推进冲突或动作，后几格给情绪峰值、角色反应和余韵；根据情绪插入空间镜头、道具特写、背影、环境留白，但不能新增剧情。',
    '16. prompt 要适合直接给 Nano Banana / GPT Image 2：输出自然连续的图像描述，少写后台解释，不要出现“请你、必须、禁止、模型、生成时”等命令口吻。',
    '',
    '输出要求：只输出润色后的完整 prompt 文本，不要 JSON，不要解释，不要 Markdown 标题。',
  ].join('\n')
}

function buildPolishUserPrompt(input: { grid: PromptGrid; shots: Shot[]; worldview?: string }) {
  const characters = assetNames(input.shots, 'character')
  const shotText = input.shots.map((shot, index) => ({
    grid_order: index + 1,
    scene: shot.scene,
    script_text: shot.script_text,
    description: shot.description,
    prompt: shot.prompt,
    shot_type: shot.shot_type,
    camera_angle: shot.camera_angle,
    emotion_tag: shot.emotion_tag,
    asset_mentions: shot.asset_mentions,
  }))

  return [
    `【项目世界观】\n${cleanWorldview(input.worldview) || '未提供，按剧本和参考图执行。'}`,
    '',
    `【多宫格规格】\n第 ${input.grid.index} 组；${input.grid.panel_count} 宫格；layout=${input.grid.layout}。注意：原始后台排序编号只供系统内部使用，禁止写入最终 prompt，也禁止出现在画面中。`,
    characters.length > 1
      ? `【核心角色站位追踪】\n${characterPositionContract(characters)}`
      : '',
    '',
    `【基础多宫格提示词（可参考但需要重写得更自然）】\n${input.grid.prompt}`,
    '',
    `【组内镜头资料】\n${JSON.stringify(shotText, null, 2)}`,
    '',
    '【请输出的结构】',
    '开头：一句说明这是第几组、几宫格、什么 layout 的 3D 动画电影 storyboard sheet。',
    '然后依次写：项目世界观硬约束、资产引用说明、3D 动画电影风格、多宫格版式说明、九宫格逐格画面、生成质量要求。',
    '逐格画面只能用“第一格、第二格……”表达阅读顺序，不要写任何后台排序编号或英文编号字样。',
    '每一格都必须是独立 16:9 横向电影画幅，不能压成方图、竖图或窄条。',
    '景别和拍摄方式要先做整体编排：远景/全景负责空间，中景负责动作，近景/特写负责情绪；过肩、俯角、低角度、POV、斜向纵深、前景遮挡或微距特写都要按剧情功能使用，不能为了多样性瞎编。',
    '逐格节奏按三段组织：开头建立空间和人物关系，中段推进动作/冲突/对白，结尾保留情绪峰值、反应或余韵。根据情绪适当加入空镜、道具特写、背影停顿或环境留白，但只能服务当前故事。',
    '逐格画面要比基础版更顺畅，减少重复字段，但每格必须保留景别、机位、构图、站位/悬浮位置、动作、表情、光线、连续关系。',
    '每格都要像单个镜头的完整图像提示词：剧情不断、表演丰富、站位稳定、透视准确、前景/中景/背景清楚。',
    '如果本组有多个核心角色，不要让观众丢失角色位置：全景/中景/过肩/多人镜头要交代全部核心角色；脸部、手部、道具特写可以只拍一个主体，但前后格必须补足其他角色的位置或反应。',
    '版式必须是纯九宫格电影画面，整张图无字；格内和格外都不要放任何可读文字或符号。',
  ].join('\n\n')
}

export async function polishPromptGrid(input: { grid: PromptGrid; shots: Shot[]; worldview?: string }) {
  if (!config.llm.apiKey) {
    throw new Error('没有配置 LLM_API_KEY，无法 AI 润色')
  }
  const response = await openai.chat.completions.create({
    model: config.llm.model,
    temperature: 0.25,
    max_tokens: 8192,
    messages: [
      { role: 'system', content: buildPolishSystemPrompt() },
      { role: 'user', content: buildPolishUserPrompt(input) },
    ],
  })
  const content = response.choices[0]?.message?.content ?? ''
  return sanitizePolishedPrompt(parsePolishedText(content))
}
