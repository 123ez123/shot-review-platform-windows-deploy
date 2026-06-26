import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardList, Film, Zap, ScanEye, SearchCheck, CheckCircle2, Loader2, Globe, ChevronDown, ChevronRight } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { analyzeScriptStream, getProject, saveScript } from '../api'
import type { ProjectDetail } from '../types'

// ---- 流水线阶段定义 ----
const PHASES = [
  { key: 'phase_0', label: '提取情感线', icon: Zap },
  { key: 'phase_a', label: '构建节拍表', icon: Film },
  { key: 'phase_b', label: '生成分镜', icon: ScanEye },
  { key: 'review', label: '自审核对', icon: SearchCheck },
] as const

const PHASE_LABELS: Record<string, string> = {
  phase_0: '📖 正在提取情感线...',
  phase_a: '🎬 正在构建故事节拍...',
  phase_b: '🎥 正在生成动画分镜...',
  review: '🔍 正在自审核对...',
  fallback: '⚠️ 降级到基础拆分模式',
  heartbeat: '⏳ 系统仍在处理...',
}

export function ScriptPage() {
  const { projectId = '' } = useParams()
  const queryClient = useQueryClient()
  const project = useQuery({ queryKey: ['project', projectId], queryFn: () => getProject(projectId), enabled: Boolean(projectId) })

  const [script, setScript] = useState('')
  const [worldview, setWorldview] = useState('')
  const [worldviewOpen, setWorldviewOpen] = useState(false)

  // 拆分状态
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activePhase, setActivePhase] = useState<string | null>(null)
  const [phaseDetail, setPhaseDetail] = useState('')
  const [completedPhases, setCompletedPhases] = useState<Set<string>>(new Set())
  const [progressLogs, setProgressLogs] = useState<string[]>([])
  const [analyzeDone, setAnalyzeDone] = useState(false)
  const [analyzeWarning, setAnalyzeWarning] = useState<string | null>(null)

  useEffect(() => {
    if (project.data) {
      setScript(project.data.script)
      setWorldview(project.data.worldview || '')
    }
  }, [project.data])

  const saveMutation = useMutation({
    mutationFn: () => saveScript(projectId, script, worldview),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
  })

  // SSE 流式拆分
  const handleAnalyze = () => {
    if (!script.trim() || running) return
    setRunning(true)
    setError(null)
    setActivePhase('phase_0')
    setPhaseDetail('')
    setCompletedPhases(new Set())
    setProgressLogs(['开始拆分剧本，系统会按阶段逐步处理。'])
    setAnalyzeDone(false)
    setAnalyzeWarning(null)

    analyzeScriptStream(
      projectId,
      script,
      worldview,
      (phase, detail) => {
        const label = PHASE_LABELS[phase] || phase
        setProgressLogs((logs) => [...logs.slice(-7), `${label}${detail ? ` ${detail}` : ''}`])
        if (phase === 'heartbeat') return
        setActivePhase((prev) => {
          if (prev && prev !== phase) {
            setCompletedPhases((c) => {
              const newSet = new Set(c)
              const prevIdx = PHASES.findIndex(p => p.key === prev)
              const phaseIdx = PHASES.findIndex(p => p.key === phase)
              if (phaseIdx >= 0) {
                // 清除当前阶段及之后所有阶段的完成状态（处理审核回退重试）
                for (let i = phaseIdx; i < PHASES.length; i++) {
                  newSet.delete(PHASES[i].key)
                }
              }
              // 只有向前推进时才把上一阶段标记为完成
              if (prevIdx < 0 || phaseIdx > prevIdx) {
                newSet.add(prev)
              }
              return newSet
            })
          }
          return phase
        })
        setPhaseDetail(detail || '')
      },
    )
      .then((detail: ProjectDetail) => {
        const review = detail.review_result
        if (review?.status === 'fail') {
          const issueCount = review.issues?.length ?? 0
          setAnalyzeWarning(`拆分已生成 ${detail.shots.length} 个镜头，但自审核发现 ${issueCount} 个问题，系统已保留初稿，请到审核表格里人工检查。`)
        }
        setCompletedPhases((c) => new Set([...c, activePhase!]))
        setActivePhase(null)
        setRunning(false)
        setAnalyzeDone(true)
        setProgressLogs((logs) => [...logs.slice(-7), `拆分完成：生成 ${detail.shots.length} 个镜头，可以去审核表格或提示词面板查看。`])
        queryClient.invalidateQueries({ queryKey: ['project', projectId] })
      })
      .catch((err: Error) => {
        const message = err.message || '拆分失败，请检查模型配置或稍后重试'
        setError(message)
        setAnalyzeWarning(null)
        setProgressLogs((logs) => [...logs.slice(-7), `拆分失败：${message}`])
        setRunning(false)
        setActivePhase(null)
      })
  }

  const progressText = activePhase ? (PHASE_LABELS[activePhase] || phaseDetail || activePhase) : null

  return (
    <section className="script-page">
      <div className="page-heading">
        <div>
          <h1>{project.data?.title ?? '剧本'}</h1>
        </div>
        <div className="actions">
          <Link className="secondary-button" to={`/projects/${projectId}/workspace`}>
            <ClipboardList size={16} />
            审核表格
          </Link>
          <button className="secondary-button" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
            保存剧本
          </button>
          <button className="primary-button" onClick={handleAnalyze} disabled={running || !script.trim()}>
            {running ? <Loader2 size={16} className="spin-icon" /> : <Film size={16} />}
            {running ? '拆分中...' : '智能拆分分镜'}
          </button>
        </div>
      </div>

      {/* ---- 胶片帧进度条 ---- */}
      {running && (
        <div className="filmstrip-progress">
          <div className="filmstrip-frames">
            {PHASES.map((p, i) => {
              const done = completedPhases.has(p.key)
              const active = activePhase === p.key
              return (
                <div key={p.key} className={`film-frame ${done ? 'done' : ''} ${active ? 'active' : ''}`}>
                  <div className="frame-number">{String(i + 1).padStart(2, '0')}</div>
                  <div className="frame-icon">
                    {done ? <CheckCircle2 size={20} /> : active ? <Loader2 size={20} className="spin-icon" /> : <p.icon size={20} />}
                  </div>
                  <div className="frame-label">{p.label}</div>
                  {i < PHASES.length - 1 && <div className={`frame-connector ${done ? 'done' : ''}`} />}
                </div>
              )
            })}
          </div>
          {progressText && <div className="filmstrip-status">{progressText}</div>}
          <div className="progress-log">
            {progressLogs.map((log, index) => (
              <div key={`${log}-${index}`}>{log}</div>
            ))}
          </div>
        </div>
      )}

      {analyzeDone && (
        <div className="success-banner">
          <span>拆分完成，已保存到项目。旧镜头图片会归档保留，不会直接删除。</span>
          <Link className="secondary-button" to={`/projects/${projectId}/workspace`}>查看审核表格</Link>
          <Link className="secondary-button" to={`/projects/${projectId}/workspace?tab=prompt`}>查看提示词面板</Link>
        </div>
      )}

      {analyzeWarning && <div className="error-banner">{analyzeWarning}</div>}
      {error && <div className="error-banner">{error}</div>}

      {/* ---- 世界观设定 ---- */}
      <details className="worldview-section" open={worldviewOpen} onToggle={(e) => setWorldviewOpen((e.target as HTMLDetailsElement).open)}>
        <summary className="worldview-summary">
          <Globe size={16} />
          <span>世界观</span>
          <span style={{ marginLeft: 'auto' }}>
            {worldviewOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
        </summary>
        <textarea
          className="worldview-input"
          value={worldview}
          onChange={(e) => setWorldview(e.target.value)}
          placeholder="补充角色、场景、画风、世界规则。"
          disabled={running}
          rows={5}
        />
      </details>

      <textarea
        className="script-input"
        value={script}
        onChange={(e) => setScript(e.target.value)}
        placeholder="粘贴剧本内容。"
        disabled={running}
      />
    </section>
  )
}
