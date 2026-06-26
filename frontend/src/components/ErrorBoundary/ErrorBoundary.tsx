import { Component, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <main className="login-page">
          <div className="login-panel" style={{ textAlign: 'center' }}>
            <h1>⚠️ 页面错误</h1>
            <p style={{ color: '#ff8a8a' }}>{this.state.error.message}</p>
            <p>请尝试刷新页面，或联系管理员。</p>
            <button
              className="primary-button"
              style={{ justifySelf: 'center' }}
              onClick={() => window.location.reload()}
            >
              刷新页面
            </button>
          </div>
        </main>
      )
    }
    return this.props.children
  }
}
