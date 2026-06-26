import { FormEvent, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { login } from '../api'

export function LoginPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const mutation = useMutation({
    mutationFn: () => login(username, password),
    onSuccess: (data) => {
      localStorage.setItem('shot_review_token', data.token)
      queryClient.setQueryData(['me'], data.user)
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      navigate('/')
    },
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    mutation.mutate()
  }

  return (
    <main className="login-page">
      <form className="login-panel" onSubmit={submit}>
        <h1>星卡梦分镜台</h1>
        <p>请使用管理员分配的账号登录。</p>
        <label>
          账号
          <input value={username} onChange={(event) => setUsername(event.target.value)} />
        </label>
        <label>
          密码
          <input value={password} type="password" onChange={(event) => setPassword(event.target.value)} />
        </label>
        {mutation.error && <div className="error-text">{mutation.error.message}</div>}
        <button className="primary-button" disabled={mutation.isPending}>
          {mutation.isPending ? '登录中' : '登录'}
        </button>
      </form>
    </main>
  )
}
