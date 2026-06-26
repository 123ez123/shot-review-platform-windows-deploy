import type { FastifyInstance } from 'fastify'
import { requirePromptEdit, requirePromptView } from '../services/authStore.js'
import {
  readAllPrompts,
  writePhase0Prompt,
  writePhaseAPrompt,
  writePhaseBPrompt,
  writeReviewPrompt,
  writeScriptAnalyzePrompt,
} from '../services/promptSettings.js'

export async function settingsRoutes(fastify: FastifyInstance) {
  // GET：返回所有 5 个提示词
  fastify.get('/settings/script-analyze-prompt', async (request, reply) => {
    if (!requirePromptView(request, reply)) return reply
    return await readAllPrompts()
  })

  // PATCH：支持更新 5 个提示词中的任意组合（哪个传了就更新哪个）
  fastify.patch<{ Body: {
    script_analyze_system_prompt?: string
    phase0_prompt?: string
    phaseA_prompt?: string
    phaseB_prompt?: string
    review_prompt?: string
  } }>('/settings/script-analyze-prompt', async (request, reply) => {
    if (!requirePromptEdit(request, reply)) return reply
    const b = request.body
    if (b.script_analyze_system_prompt !== undefined) await writeScriptAnalyzePrompt(b.script_analyze_system_prompt)
    if (b.phase0_prompt !== undefined) await writePhase0Prompt(b.phase0_prompt)
    if (b.phaseA_prompt !== undefined) await writePhaseAPrompt(b.phaseA_prompt)
    if (b.phaseB_prompt !== undefined) await writePhaseBPrompt(b.phaseB_prompt)
    if (b.review_prompt !== undefined) await writeReviewPrompt(b.review_prompt)
    return await readAllPrompts()
  })
}
