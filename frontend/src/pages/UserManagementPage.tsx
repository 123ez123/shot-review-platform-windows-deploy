import { FormEvent, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createUser, listUsers, me, updateUser } from '../api'
import type { User, UserRole } from '../types'

const roleOptions: Array<{ value: UserRole; label: string }> = [
  { value: 'admin', label: '管理员' },
  { value: 'director', label: '导演' },
  { value: 'artist', label: '制作人员' },
  { value: 'asset_artist', label: '美术' },
  { value: 'producer', label: '制片人（只读）' },
  { value: 'boss', label: '老板（只读）' },
]

const emptyForm = {
  username: '',
  name: '',
  password: '',
  role: 'artist' as UserRole,
  active: true,
  can_view_system_prompts: true,
  can_edit_system_prompts: false,
}

export function UserManagementPage() {
  const queryClient = useQueryClient()
  const currentUser = useQuery({ queryKey: ['me'], queryFn: me })
  const usersQuery = useQuery({ queryKey: ['users'], queryFn: listUsers })
  const [editing, setEditing] = useState<User | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [dialogOpen, setDialogOpen] = useState(false)

  const createMutation = useMutation({
    mutationFn: createUser,
    onSuccess: closeAndRefresh,
  })
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<typeof emptyForm> }) => updateUser(id, data),
    onSuccess: closeAndRefresh,
  })

  function closeAndRefresh() {
    setDialogOpen(false)
    setEditing(null)
    setForm(emptyForm)
    queryClient.invalidateQueries({ queryKey: ['users'] })
    queryClient.invalidateQueries({ queryKey: ['me'] })
  }

  function startCreate() {
    setEditing(null)
    setForm(emptyForm)
    setDialogOpen(true)
  }

  function startEdit(user: User) {
    setEditing(user)
    setForm({
      username: user.username,
      name: user.name,
      password: '',
      role: user.role,
      active: user.active !== false,
      can_view_system_prompts: user.can_view_system_prompts !== false,
      can_edit_system_prompts: user.can_edit_system_prompts === true,
    })
    setDialogOpen(true)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const payload = {
      username: form.username.trim(),
      name: form.name.trim(),
      password: form.password,
      role: form.role,
      active: form.active,
      can_view_system_prompts: form.can_view_system_prompts,
      can_edit_system_prompts: form.can_edit_system_prompts,
    }
    if (!payload.username || !payload.name) return
    if (editing) {
      const { password, ...rest } = payload
      updateMutation.mutate({
        id: editing.id,
        data: {
          ...rest,
          password: password || undefined,
        },
      })
    } else {
      if (!payload.password) return
      createMutation.mutate(payload)
    }
  }

  const error = usersQuery.error || createMutation.error || updateMutation.error

  return (
    <section className="admin-page">
      <div className="workspace-header">
        <div>
          <h1>用户管理</h1>
          <span>账号、角色、启停和提示词权限</span>
        </div>
        <button className="primary-button" onClick={startCreate}>新增用户</button>
      </div>

      {error && <div className="error-banner">{error.message}</div>}

      <div className="admin-card">
        {usersQuery.isLoading ? (
          <div className="empty-state">读取用户中</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>姓名</th>
                  <th>账号</th>
                  <th>角色</th>
                  <th>状态</th>
                  <th>提示词权限</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {(usersQuery.data ?? []).map((user) => (
                  <tr key={user.id}>
                    <td>{user.name}</td>
                    <td className="mono">{user.username}</td>
                    <td>{roleLabel(user.role)}</td>
                    <td>{user.active === false ? '停用' : '启用'}</td>
                    <td>
                      {user.can_view_system_prompts === false ? '不可查看' : user.can_edit_system_prompts ? '可查看 / 可修改' : '可查看'}
                    </td>
                    <td>
                      <button className="secondary-button compact" onClick={() => startEdit(user)}>
                        编辑
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {dialogOpen && (
        <div className="modal-backdrop" onClick={() => setDialogOpen(false)}>
          <form className="user-dialog" onSubmit={submit} onClick={(event) => event.stopPropagation()}>
            <div className="prompt-settings-header">
              <strong>{editing ? '编辑用户' : '新增用户'}</strong>
              <button type="button" className="icon-button" onClick={() => setDialogOpen(false)}>×</button>
            </div>
            <div className="user-dialog-body">
              <label>
                姓名
                <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
              </label>
              <label>
                账号
                <input value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} />
              </label>
              <label>
                {editing ? '重置密码（不填则不改）' : '密码'}
                <input type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
              </label>
              <label>
                角色
                <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as UserRole })}>
                  {roleOptions.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
                </select>
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={form.active}
                  disabled={editing?.id === currentUser.data?.id}
                  onChange={(event) => setForm({ ...form, active: event.target.checked })}
                />
                启用账号
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={form.can_view_system_prompts}
                  onChange={(event) => setForm({ ...form, can_view_system_prompts: event.target.checked })}
                />
                可以查看系统提示词
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={form.can_edit_system_prompts}
                  onChange={(event) => setForm({ ...form, can_edit_system_prompts: event.target.checked, can_view_system_prompts: event.target.checked ? true : form.can_view_system_prompts })}
                />
                可以修改系统提示词
              </label>
            </div>
            <div className="settings-actions">
              <button type="button" className="secondary-button" onClick={() => setDialogOpen(false)}>取消</button>
              <button className="primary-button" disabled={createMutation.isPending || updateMutation.isPending}>
                {createMutation.isPending || updateMutation.isPending ? '保存中' : '保存'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}

export function roleLabel(role?: string) {
  if (role === 'admin') return '管理员'
  if (role === 'director') return '导演'
  if (role === 'artist') return '制作'
  if (role === 'asset_artist') return '美术'
  if (role === 'producer') return '制片人'
  if (role === 'boss') return '老板'
  return ''
}
