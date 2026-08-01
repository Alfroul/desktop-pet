import { useEffect, useState } from 'react'

interface ApiMeResult {
  status: number | null
  body: unknown
  error: string | null
}

export function App() {
  const [result, setResult] = useState<ApiMeResult>({
    status: null,
    body: null,
    error: null,
  })

  useEffect(() => {
    let cancelled = false
    fetch('/api/me')
      .then(async (res) => {
        const text = await res.text()
        let body: unknown = text
        try {
          body = JSON.parse(text)
        } catch {
          // 保留纯文本
        }
        if (!cancelled) setResult({ status: res.status, body, error: null })
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setResult({
            status: null,
            body: null,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="app-root">
      <h1>Desktop Pet — 阶段 1 Spike</h1>
      <p>验证前后端联通：GET /api/me 应返回 501 Not implemented。</p>
      <pre className="api-debug">{JSON.stringify(result, null, 2)}</pre>
    </div>
  )
}
