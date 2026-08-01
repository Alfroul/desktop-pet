/**
 * src/components/LoginPanel.tsx — 登录 / 注册 表单
 *
 * 校验：username 1-32，password >=6。
 * 错误显示：服务端 message 优先；本地校验失败优先于网络请求。
 */
import { useState } from 'react'
import { useAuth } from '../context/AuthContext'

type Mode = 'login' | 'register'

const USERNAME_MIN = 1
const USERNAME_MAX = 32
const PASSWORD_MIN = 6

interface FormErrors {
  username?: string
  password?: string
}

function validate(username: string, password: string): FormErrors {
  const errors: FormErrors = {}
  const trimmed = username.trim()
  if (trimmed.length < USERNAME_MIN || trimmed.length > USERNAME_MAX) {
    errors.username = `用户名长度需为 ${USERNAME_MIN}-${USERNAME_MAX} 字符`
  }
  if (password.length < PASSWORD_MIN) {
    errors.password = `密码至少 ${PASSWORD_MIN} 位`
  }
  return errors
}

export function LoginPanel() {
  const { login, register } = useAuth()
  const [mode, setMode] = useState<Mode>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<FormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const switchMode = (next: Mode) => {
    if (next === mode) return
    setMode(next)
    setErrors({})
    setSubmitError(null)
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitError(null)
    const found = validate(username, password)
    setErrors(found)
    if (Object.keys(found).length > 0) return

    setSubmitting(true)
    try {
      if (mode === 'login') {
        await login(username.trim(), password)
      } else {
        await register(username.trim(), password)
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const toggleModeText =
    mode === 'login' ? '没有账号？去注册' : '已有账号？去登录'
  const submitLabel =
    submitting ? '处理中…' : mode === 'login' ? '登录' : '注册'

  return (
    <form className="login-panel" onSubmit={onSubmit} noValidate>
      <h1 className="login-title">Desktop Pet</h1>
      <p className="login-subtitle">{mode === 'login' ? '欢迎回来' : '创建账号'}</p>

      <label className="field">
        <span className="field-label">用户名</span>
        <input
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          maxLength={USERNAME_MAX}
          aria-invalid={Boolean(errors.username)}
        />
        {errors.username && <span className="field-error">{errors.username}</span>}
      </label>

      <label className="field">
        <span className="field-label">密码</span>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          aria-invalid={Boolean(errors.password)}
        />
        {errors.password && <span className="field-error">{errors.password}</span>}
      </label>

      {submitError && (
        <div className="submit-error" role="alert">{submitError}</div>
      )}

      <button type="submit" className="submit-btn" disabled={submitting}>
        {submitLabel}
      </button>

      <button
        type="button"
        className="mode-switch"
        onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
      >
        {toggleModeText}
      </button>
    </form>
  )
}
