/**
 * tests/core/login-form.test.tsx — LoginPanel 表单行为
 *
 * 单独渲染 LoginPanel（包在 AuthProvider 内）。
 * 重点测校验、模式切换、提交时 fetch 调用与错误显示。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { AuthProvider } from '../../src/context/AuthContext'
import { LoginPanel } from '../../src/components/LoginPanel'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function renderPanel() {
  return render(
    <AuthProvider>
      <LoginPanel />
    </AuthProvider>,
  )
}

describe('LoginPanel', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows validation errors when submitting an empty form', async () => {
    renderPanel()
    await waitFor(() => expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(await screen.findByText(/用户名长度需为/)).toBeInTheDocument()
    expect(screen.getByText(/密码至少/)).toBeInTheDocument()
  })

  it('calls POST /api/login with username + password in login mode', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/login') {
        return jsonResponse(200, {
          token: 't',
          user: { id: 1, username: 'alice' },
        })
      }
      return jsonResponse(500, { error: 'unexpected' })
    })
    vi.stubGlobal('fetch', fetchMock)

    renderPanel()
    await waitFor(() => expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'alice' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'password123' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/login')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(init?.body as string)).toEqual({
      username: 'alice',
      password: 'password123',
    })
  })

  it('calls POST /api/register after switching to register mode', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/register') {
        return jsonResponse(201, {
          token: 't',
          user: { id: 1, username: 'newbie' },
        })
      }
      return jsonResponse(500, { error: 'unexpected' })
    })
    vi.stubGlobal('fetch', fetchMock)

    renderPanel()
    await waitFor(() => expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /没有账号/ }))
    expect(screen.getByRole('button', { name: '注册' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'newbie' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'password123' } })
    fireEvent.click(screen.getByRole('button', { name: '注册' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/register')
  })

  it('shows server error message when login returns 401', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(401, { error: 'Invalid credentials' })),
    )

    renderPanel()
    await waitFor(() => expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'alice' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'wrongpass' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(await screen.findByText('Invalid credentials')).toBeInTheDocument()
  })
})
