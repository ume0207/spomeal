'use client'

import { useState } from 'react'
import { setTeamToken } from '@/lib/team-api'

const FONT = "'Helvetica Neue', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', sans-serif"

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: '13px', fontWeight: 700, color: '#4b5563', marginBottom: '6px',
}

const inputStyle: React.CSSProperties = {
  width: '100%', minHeight: '48px', padding: '10px 14px', boxSizing: 'border-box',
  background: '#f9fafb', border: '1.5px solid #e5e7eb', borderRadius: '12px',
  fontSize: '16px', color: '#111827', outline: 'none', fontFamily: 'inherit',
}

export default function TeamLoginPage() {
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return
    setError('')

    // パスワードは本部が自動で作るもので空白を含まない。コピー時に付いた前後の空白だけ落とす
    const id = loginId.trim()
    const pw = password.trim()
    if (!id || !pw) {
      setError('ログインIDとパスワードを入力してください')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/team/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginId: id, password: pw }),
      })
      const data = await res.json().catch(() => null) as { success?: boolean; token?: string; error?: string } | null

      if (!res.ok || !data?.success || !data.token) {
        setError(data?.error || 'ログインに失敗しました。時間をおいてもう一度お試しください')
        setLoading(false)
        return
      }

      setTeamToken(data.token)
      // ページごと読み込み直して、前にログインしていた人の情報を画面に残さない。
      // 切り替わるまでボタンは押せないままにする
      window.location.replace('/team/')
    } catch {
      setError('通信エラーが発生しました。電波の良い所でもう一度お試しください')
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh', background: '#f3f4f6', fontFamily: FONT, color: '#1a1a1a',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px',
    }}>
      <div style={{
        background: 'white', borderRadius: '20px', border: '1px solid #e5e7eb',
        boxShadow: '0 1px 6px rgba(0,0,0,0.06)', padding: '32px 20px',
        maxWidth: '400px', width: '100%',
      }}>
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <div style={{ fontSize: '28px', fontWeight: 900, letterSpacing: '-0.5px', color: '#1a1a1a' }}>
            スポ<span style={{ color: '#22c55e' }}>ミル</span>
            <span style={{
              fontSize: '13px', fontWeight: 700, color: '#16a34a', background: '#f0fdf4',
              border: '1px solid #bbf7d0', padding: '2px 8px', borderRadius: '6px',
              marginLeft: '8px', verticalAlign: 'middle', letterSpacing: 0,
            }}>
              チーム
            </span>
          </div>
          <p style={{ margin: '10px 0 0', fontSize: '13px', color: '#6b7280' }}>
            監督・管理栄養士の方のログイン
          </p>
        </div>

        <form onSubmit={handleLogin}>
          <div style={{ marginBottom: '16px' }}>
            <label htmlFor="team-login-id" style={labelStyle}>ログインID</label>
            <input
              id="team-login-id"
              type="text"
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              placeholder="ログインIDを入力"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              style={inputStyle}
            />
          </div>

          <div style={{ marginBottom: '20px' }}>
            <label htmlFor="team-login-password" style={labelStyle}>パスワード</label>
            <input
              id="team-login-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="パスワードを入力"
              autoComplete="current-password"
              style={inputStyle}
            />
          </div>

          {error && (
            <div role="alert" style={{
              background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px',
              padding: '10px 14px', marginBottom: '16px',
              fontSize: '13px', color: '#dc2626', fontWeight: 600, lineHeight: 1.6,
            }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              width: '100%', minHeight: '50px', borderRadius: '14px',
              background: loading ? '#86efac' : 'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
              color: 'white', fontSize: '16px', fontWeight: 700, fontFamily: 'inherit',
              cursor: loading ? 'wait' : 'pointer',
              boxShadow: loading ? 'none' : '0 4px 14px rgba(34,197,94,0.3)',
            }}
          >
            {loading ? 'ログイン中...' : 'ログイン'}
          </button>
        </form>

        <p style={{ margin: '22px 0 0', fontSize: '12px', color: '#9ca3af', textAlign: 'center', lineHeight: 1.7 }}>
          ログインIDとパスワードは本部から発行されます。<br />
          わからない場合は本部にお問い合わせください。
        </p>
      </div>
    </div>
  )
}
