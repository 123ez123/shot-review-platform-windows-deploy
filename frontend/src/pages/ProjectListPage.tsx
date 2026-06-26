import { FormEvent, MouseEvent, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FolderOpen, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { createProject, deleteProject, listDeletedProjects, listProjects, me, mediaUrlWithToken, restoreDeletedProject } from '../api'
import type { ProjectSummary } from '../types'

const coverThemes = ['violet', 'teal', 'amber', 'rose', 'blue'] as const

function projectTheme(project: ProjectSummary) {
  const seed = [...project.id].reduce((sum, char) => sum + char.charCodeAt(0), 0)
  return coverThemes[seed % coverThemes.length]
}

export function ProjectListPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [trashOpen, setTrashOpen] = useState(false)
  const user = useQuery({ queryKey: ['me'], queryFn: me })
  const projects = useQuery({ queryKey: ['projects'], queryFn: listProjects })
  const deletedProjects = useQuery({
    queryKey: ['deleted-projects'],
    queryFn: listDeletedProjects,
    enabled: trashOpen && user.data?.role === 'admin',
  })
  const createMutation = useMutation({
    mutationFn: createProject,
    onSuccess: (project) => {
      setTitle('')
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      navigate(`/projects/${project.id}/script`)
    },
  })
  const deleteMutation = useMutation({
    mutationFn: deleteProject,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['deleted-projects'] })
    },
  })
  const restoreMutation = useMutation({
    mutationFn: restoreDeletedProject,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['deleted-projects'] })
    },
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (title.trim()) createMutation.mutate(title.trim())
  }

  const removeProject = (event: MouseEvent, project: ProjectSummary) => {
    event.preventDefault()
    event.stopPropagation()
    if (window.confirm(`确定将项目「${project.title}」移入回收站吗？镜头和图片会保留，管理员可以恢复。`)) {
      deleteMutation.mutate(project.id)
    }
  }

  return (
    <section className="page-stack">
      <div className="page-heading">
        <div>
          <h1>项目</h1>
        </div>
        <div className="actions">
          {user.data?.role === 'admin' && (
            <button className="secondary-button" type="button" onClick={() => setTrashOpen((open) => !open)}>
              <Trash2 size={16} />
              回收站
            </button>
          )}
          <form className="inline-form" onSubmit={submit}>
            <input required placeholder="新项目名称" value={title} onChange={(event) => setTitle(event.target.value)} />
            <button type="submit" className="primary-button" disabled={createMutation.isPending}>
              <Plus size={16} />
              {createMutation.isPending ? '新建中' : '新建'}
            </button>
          </form>
        </div>
      </div>
      {createMutation.error && <div className="error-banner">{createMutation.error.message}</div>}
      {deleteMutation.error && <div className="error-banner">{deleteMutation.error.message}</div>}
      {restoreMutation.error && <div className="error-banner">{restoreMutation.error.message}</div>}
      {projects.error && <div className="error-banner">项目读取失败：{projects.error.message}</div>}
      {trashOpen && user.data?.role === 'admin' && (
        <div className="backup-panel">
          <div>
            <h2>回收站</h2>
          </div>
          {deletedProjects.isLoading ? (
            <span className="muted">读取回收站中</span>
          ) : deletedProjects.data?.length ? (
            <div className="backup-list">
              {deletedProjects.data.map((project) => (
                <div key={project.trash_id} className="backup-item">
                  <span>{project.title} · {project.shot_count} 个镜头</span>
                  <small>原更新时间：{new Date(project.updated_at).toLocaleString()}</small>
                  <button
                    className="secondary-button"
                    disabled={restoreMutation.isPending}
                    onClick={() => restoreMutation.mutate(project.trash_id)}
                  >
                    <RotateCcw size={15} />
                    恢复
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <span className="muted">回收站为空。</span>
          )}
        </div>
      )}
      <div className="project-grid">
        {projects.isLoading && <div className="empty-state">读取项目中</div>}
        {projects.data?.map((project) => (
          <Link key={project.id} className="project-card" to={project.shot_count > 0 ? `/projects/${project.id}/workspace` : `/projects/${project.id}/script`}>
            <button className="project-delete-button" title="移入回收站" onClick={(event) => removeProject(event, project)}>
              <Trash2 size={16} />
            </button>
            {project.thumbnail ? (
              <div className="project-cover with-image">
                <img src={mediaUrlWithToken(project.thumbnail)} alt="" />
              </div>
            ) : (
              <div className={`project-cover empty-thumb theme-${projectTheme(project)}`}>
                <div className="project-cover-icon">
                  <FolderOpen size={34} />
                </div>
                <span className="project-cover-tile tile-a" />
                <span className="project-cover-tile tile-b" />
                <span className="project-cover-spark spark-a" />
                <span className="project-cover-spark spark-b" />
              </div>
            )}
            <div className="project-card-body">
              <h2>{project.title}</h2>
              <div className="project-meta-row">
                <span>{project.shot_count} 镜头</span>
                <small>{new Date(project.updated_at).toLocaleDateString()}</small>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  )
}
