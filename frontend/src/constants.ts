import type { AllPrompts } from './api'

export interface PromptTab {
  key: keyof AllPrompts
  label: string
  description: string
}

export const PROMPT_TABS: PromptTab[] = [
  {
    key: 'script_analyze_system_prompt',
    label: '系统提示词',
    description: '全局系统提示词，定义分镜导演的角色和输出格式（单步分析模式）',
  },
  {
    key: 'phase0_prompt',
    label: 'Phase 0 情感',
    description: '分析每段剧本的情感走向和喜剧潜质',
  },
  {
    key: 'phaseA_prompt',
    label: 'Phase A 节拍',
    description: '将情感分析合并为故事节拍表 + 角色场景清单',
  },
  {
    key: 'phaseB_prompt',
    label: 'Phase B 分镜',
    description: '核心拆镜提示词：12条动画原则、表情体系、肢体表演',
  },
  {
    key: 'review_prompt',
    label: 'Phase C 审核',
    description: '10 项自动化审核规则，检查分镜质量',
  },
]
