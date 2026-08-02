/**
 * tests/core/auth-context.test.tsx — AuthProvider + App 路由集成
 *
 * 渲染 <App />，验证：
 *   - 无 token → LoginPanel
 *   - token 有效 → DesktopPet
 *   - token 401 → 清 token + LoginPanel
 *   - 登出 → LoginPanel
 *   - 提交登录表单成功 → DesktopPet
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { App } from '../../src/App'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Auth routing', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders LoginPanel when no token is stored', async () => {
    render(<App />)
    await waitFor(() => expect(screen.getByText('Desktop Pet')).toBeInTheDocument())
    expect(screen.queryByLabelText('pet')).not.toBeInTheDocument()
  })

  it('renders DesktopPet when /api/me returns the user', async () => {
    localStorage.setItem('pet_token', 'valid-token')
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/me') {
        return jsonResponse(200, { user: { id: 1, username: 'alice' } })
      }
      if (url === '/api/pet/state') {
        // 阶段 8 起 DesktopPet 在 mount 时会拉初始状态
        return jsonResponse(200, {
          posX: 0,
          posY: 0,
          mood: { value: 100, lastUpdated: 0 },
          serverTime: 0,
        })
      }
      return jsonResponse(404, { error: 'not found' })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<App />)
    await waitFor(() => expect(screen.getByLabelText('pet')).toBeInTheDocument())
    expect(screen.getByText('alice')).toBeInTheDocument()
    // /api/me 必须被调用且仅一次（pet/state 也可能被调用，但不属于本测试关注点）
    const meCalls = fetchMock.mock.calls.filter((c) => c[0] === '/api/me')
    expect(meCalls).toHaveLength(1)
  })

  it('clears token and renders LoginPanel when /api/me returns 401', async () => {
    localStorage.setItem('pet_token', 'expired')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(401, { error: 'Invalid credentials' })),
    )

    render(<App />)
    await waitFor(() => expect(screen.getByText('Desktop Pet')).toBeInTheDocument())
    expect(localStorage.getItem('pet_token')).toBeNull()
    expect(screen.queryByLabelText('pet')).not.toBeInTheDocument()
  })

  it('logout clears user and shows LoginPanel', async () => {
    localStorage.setItem('pet_token', 'valid-token')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/me') {
          return jsonResponse(200, { user: { id: 1, username: 'alice' } })
        }
        return jsonResponse(404, { error: 'not found' })
      }),
    )

    render(<App />)
    await waitFor(() => expect(screen.getByLabelText('pet')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '登出' }))
    await waitFor(() => expect(screen.getByText('Desktop Pet')).toBeInTheDocument())
    expect(screen.queryByLabelText('pet')).not.toBeInTheDocument()
  })

  it('successful login renders DesktopPet', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/login') {
        return jsonResponse(200, {
          token: 'fresh-token',
          user: { id: 7, username: 'bob' },
        })
      }
      if (url === '/api/me') {
        return jsonResponse(401, { error: 'Invalid credentials' })
      }
      return jsonResponse(404, { error: 'not found' })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<App />)
    await waitFor(() => expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'bob' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    await waitFor(() => expect(screen.getByLabelText('pet')).toBeInTheDocument())
    expect(screen.getByText('bob')).toBeInTheDocument()
    expect(localStorage.getItem('pet_token')).toBe('fresh-token')
  })
})
