/**
 * src/App.tsx — 路由（登录页 vs 主页）
 *
 * AuthProvider 最外层；user=null→LoginPanel，user!=null→DesktopPet。
 * loading 中显示极简 spinner，避免 LoginPanel 闪现。
 */
import { AuthProvider, useAuth } from './context/AuthContext'
import { LoginPanel } from './components/LoginPanel'
import { DesktopPet } from './components/DesktopPet'

function Header() {
  const { user, logout } = useAuth()
  if (!user) return null
  return (
    <header className="app-header">
      <span className="app-user">{user.username}</span>
      <button type="button" className="logout-btn" onClick={logout}>
        登出
      </button>
    </header>
  )
}

function Root() {
  const { user, loading } = useAuth()
  if (loading) {
    return (
      <div className="app-loading" role="status" aria-live="polite">
        <div className="spinner" aria-hidden="true" />
      </div>
    )
  }
  return (
    <div className="app-shell">
      <Header />
      {user ? <DesktopPet /> : <LoginPanel />}
    </div>
  )
}

export function App() {
  return (
    <AuthProvider>
      <Root />
    </AuthProvider>
  )
}
