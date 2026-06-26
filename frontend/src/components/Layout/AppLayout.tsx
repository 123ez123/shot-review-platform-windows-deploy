import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpenText, Images, LogOut, Menu, RotateCw, Settings, Shield, TableProperties, Users, X } from 'lucide-react'
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  getScriptAnalyzePrompt,
  getSystemControlStatus,
  logout as logoutRequest,
  me,
  requestBackendRestart,
  resetScriptAnalyzePrompts,
  saveScriptAnalyzePrompt,
} from '../../api'
import type { AllPrompts } from '../../api'
import { type PromptTab, PROMPT_TABS } from '../../constants'
import { GlobalAssetLibrary } from '../GlobalAssetLibrary/GlobalAssetLibrary'
import { NoteLibrary } from '../NoteLibrary/NoteLibrary'
import { roleLabel } from '../../pages/UserManagementPage'

export function AppLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const token = localStorage.getItem('shot_review_token')
  const queryClient = useQueryClient()
  const userQuery = useQuery({ queryKey: ['me'], queryFn: me, enabled: Boolean(token), retry: false })

  // ---- 全局提示词设置 ----
  const [promptOpen, setPromptOpen] = useState(false)
  const [assetLibraryOpen, setAssetLibraryOpen] = useState(false)
  const [noteLibraryOpen, setNoteLibraryOpen] = useState(false)
  const [adminMenuOpen, setAdminMenuOpen] = useState(false)
  const [systemOpen, setSystemOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<PromptTab['key']>('phaseB_prompt')
  const [drafts, setDrafts] = useState<Partial<AllPrompts>>({})
  const [promptSavedText, setPromptSavedText] = useState('')
  const canViewPrompts = userQuery.data?.role === 'admin' || userQuery.data?.can_view_system_prompts
  const canEditPrompts = userQuery.data?.role === 'admin' || userQuery.data?.can_edit_system_prompts
  const currentProjectId = location.pathname.match(/\/projects\/([^/]+)\//)?.[1]

  const promptsQuery = useQuery({
    queryKey: ['script-analyze-prompt'],
    queryFn: getScriptAnalyzePrompt,
    enabled: promptOpen, // 只在弹窗打开时请求
    staleTime: 30_000,
  })

  useEffect(() => {
    if (promptsQuery.data) {
      setDrafts({ ...promptsQuery.data })
    }
  }, [promptsQuery.data])

  const savePromptMutation = useMutation({
    mutationFn: () => saveScriptAnalyzePrompt(drafts),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['script-analyze-prompt'] })
      setPromptSavedText('已保存')
      setPromptOpen(false)
    },
  })
  const resetPromptMutation = useMutation({
    mutationFn: resetScriptAnalyzePrompts,
    onSuccess: (data) => {
      setDrafts({ ...data })
      queryClient.invalidateQueries({ queryKey: ['script-analyze-prompt'] })
      setPromptSavedText('已恢复系统默认')
    },
  })
  const systemStatusQuery = useQuery({
    queryKey: ['admin-system-status'],
    queryFn: getSystemControlStatus,
    enabled: systemOpen,
    refetchInterval: systemOpen ? 3000 : false,
  })
  const restartMutation = useMutation({
    mutationFn: requestBackendRestart,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-system-status'] }),
  })

  if (!token) return <Navigate to="/login" replace />
  if (userQuery.isError) {
    localStorage.removeItem('shot_review_token')
    return <Navigate to="/login" replace />
  }

  const logout = async () => {
    try {
      await logoutRequest()
    } finally {
      localStorage.removeItem('shot_review_token')
      queryClient.clear()
      navigate('/login')
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link to="/" className="brand">
          <TableProperties size={20} />
          <span>星卡梦分镜台</span>
        </Link>
        <div className="topbar-right">
          <span className="route-chip">{location.pathname === '/' ? '项目' : '工作区'}</span>
          <span>{userQuery.data?.name ?? '加载中'} · {roleLabel(userQuery.data?.role)}</span>
          <button className="secondary-button topbar-asset-button" onClick={() => setAssetLibraryOpen(true)} title="打开全局资产库">
            <Images size={16} />
            资产库
          </button>
          <button className="secondary-button topbar-asset-button" onClick={() => setNoteLibraryOpen(true)} title="打开资料库">
            <BookOpenText size={16} />
            资料库
          </button>
          <div className="account-menu-wrap">
            <button className="icon-button" onClick={() => setAdminMenuOpen((open) => !open)} title="账号菜单">
              <Menu size={18} />
            </button>
            {adminMenuOpen && (
              <div className="account-menu">
                {canViewPrompts && (
                  <button onClick={() => { setPromptOpen(true); setAdminMenuOpen(false) }}>
                    <Settings size={15} />
                    提示词设置
                  </button>
                )}
                {userQuery.data?.role === 'admin' && (
                  <>
                    <button onClick={() => { navigate('/admin/users'); setAdminMenuOpen(false) }}>
                      <Users size={15} />
                      用户管理
                    </button>
                    <button onClick={() => { setSystemOpen(true); setAdminMenuOpen(false) }}>
                      <Shield size={15} />
                      系统控制
                    </button>
                  </>
                )}
                <button onClick={logout}>
                  <LogOut size={15} />
                  退出登录
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="app-main">
        <Outlet />
      </main>

      {assetLibraryOpen && (
        <GlobalAssetLibrary role={userQuery.data?.role} currentProjectId={currentProjectId} onClose={() => setAssetLibraryOpen(false)} />
      )}

      {noteLibraryOpen && (
        <NoteLibrary role={userQuery.data?.role} onClose={() => setNoteLibraryOpen(false)} />
      )}

      {systemOpen && (
        <SystemControlDialog
          loading={systemStatusQuery.isLoading}
          error={systemStatusQuery.error?.message || restartMutation.error?.message}
          status={systemStatusQuery.data}
          restarting={restartMutation.isPending}
          onClose={() => setSystemOpen(false)}
          onRefresh={() => systemStatusQuery.refetch()}
          onRestart={() => {
            if (window.confirm('请求重启后端？正在使用平台的人会短暂断开。')) restartMutation.mutate()
          }}
        />
      )}

      {/* 提示词设置弹窗（全局） */}
      {promptOpen && (
        <div className="modal-backdrop" onClick={() => setPromptOpen(false)}>
          <div className="prompt-settings-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="prompt-settings-header">
              <strong>拆镜提示词设置</strong>
              <button className="icon-button" onClick={() => setPromptOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="prompt-tabs" role="tablist">
              {PROMPT_TABS.map((tab) => (
                <button
                  key={tab.key}
                  className={`prompt-tab ${activeTab === tab.key ? 'active' : ''}`}
                  onClick={() => setActiveTab(tab.key)}
                  title={tab.description}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="prompt-tab-panel">
              {PROMPT_TABS.map((tab) =>
                activeTab === tab.key ? (
                  <div key={tab.key} className="prompt-tab-content">
                    <p className="prompt-tab-desc">{tab.description}</p>
                    <textarea
                      className="settings-textarea"
                      readOnly={!canEditPrompts}
                      value={drafts[tab.key] ?? ''}
                      onChange={(e) => {
                        if (!canEditPrompts) return
                        setPromptSavedText('有未保存修改')
                        setDrafts((d) => ({ ...d, [tab.key]: e.target.value }))
                      }}
                    />
                  </div>
                ) : null,
              )}
            </div>

            <div className="settings-actions">
              {canEditPrompts && (
                <button
                  className="secondary-button"
                  onClick={() => {
                    if (window.confirm('恢复系统默认提示词？当前自定义提示词会被覆盖。')) {
                      resetPromptMutation.mutate()
                    }
                  }}
                  disabled={resetPromptMutation.isPending}
                >
                  {resetPromptMutation.isPending ? '恢复中' : '恢复系统默认'}
                </button>
              )}
              {promptSavedText && <span className="save-hint">{promptSavedText}</span>}
              {canEditPrompts && (
                <button
                  className="primary-button"
                  onClick={() => savePromptMutation.mutate()}
                  disabled={savePromptMutation.isPending}
                >
                  {savePromptMutation.isPending ? '保存中' : '保存全部提示词'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function SystemControlDialog(props: {
  loading: boolean
  error?: string
  status?: Awaited<ReturnType<typeof getSystemControlStatus>>
  restarting: boolean
  onClose: () => void
  onRefresh: () => void
  onRestart: () => void
}) {
  const launcher = props.status?.launcher
  const status = launcher?.status
  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="system-dialog" onClick={(event) => event.stopPropagation()}>
        <div className="prompt-settings-header">
          <strong>系统控制</strong>
          <button className="icon-button" onClick={props.onClose}><X size={18} /></button>
        </div>
        <div className="system-dialog-body">
          {props.error && <div className="error-banner">{props.error}</div>}
          <div className="system-status-row">
            <span>启动器</span>
            <strong className={launcher?.online ? 'status-good' : 'status-warn'}>
              {launcher?.online ? '在线' : props.loading ? '读取中' : '未连接'}
            </strong>
          </div>
          <div className="system-status-row">
            <span>后端 PID</span>
            <strong>{status?.backend_pid ?? '未知'}</strong>
          </div>
          <div className="system-status-row">
            <span>前端 PID</span>
            <strong>{status?.frontend_pid ?? '未知'}</strong>
          </div>
          <div className="system-status-row">
            <span>上次重启</span>
            <strong>{status?.last_restart_at ? new Date(status.last_restart_at).toLocaleString() : '暂无'}</strong>
          </div>
          <p className="muted">
            网页不会直接关闭服务，只会发送请求；真正重启由 start.bat 启动的 launcher 执行。
          </p>
        </div>
        <div className="settings-actions">
          <button className="secondary-button" onClick={props.onRefresh}>刷新</button>
          <button className="primary-button" disabled={props.restarting} onClick={props.onRestart}>
            <RotateCw size={16} />
            {props.restarting ? '请求中' : '请求重启后端'}
          </button>
        </div>
      </div>
    </div>
  )
}
