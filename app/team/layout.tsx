'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import {
  getTeamToken,
  setTeamToken,
  setSelectedTeamId,
  teamFetch,
  TeamSessionContext,
  type TeamSession,
} from '@/lib/team-api'

const FONT = "'Helvetica Neue', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', sans-serif"

const ROLE_LABELS: Record<string, string> = {
  coach: '監督',
  dietitian: '管理栄養士',
}

export default function TeamLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [session, setSession] = useState<TeamSession | null>(null)
  const [error, setError] = useState('')

  // ログイン画面だけは確認をしない
  const isLoginPage = pathname === '/team/login' || pathname === '/team/login/'

  useEffect(() => {
    if (isLoginPage) return

    if (!getTeamToken()) {
      router.replace('/team/login/')
      return
    }

    // 担当者と担当チームは毎回サーバーに確かめる（止めたIDや外した担当がすぐ効くように）
    let cancelled = false
    const load = async () => {
      try {
        const res = await teamFetch('/api/team/auth')
        if (res.status === 401) return // teamFetch がログイン画面へ移す
        const data = await res.json().catch(() => null) as {
          success?: boolean
          error?: string
          staff?: TeamSession['staff']
          teams?: TeamSession['teams']
        } | null
        if (cancelled) return
        if (!res.ok || !data?.success || !data.staff) {
          setError(data?.error || '読み込みに失敗しました。時間をおいてもう一度お試しください')
          return
        }
        setSession({ staff: data.staff, teams: data.teams || [] })
      } catch {
        if (!cancelled) setError('通信エラーが発生しました。電波の良い所でもう一度お試しください')
      }
    }
    load()
    return () => { cancelled = true }
  }, [isLoginPage, router])

  const handleLogout = () => {
    setTeamToken(null)
    setSelectedTeamId(null)
    setSession(null)
    router.replace('/team/login/')
  }

  if (isLoginPage) {
    return <>{children}</>
  }

  // 確認中・失敗（担当者の情報が無いうちは子のページを描かない）
  if (!session) {
    return (
      <div style={{
        minHeight: '100vh', background: '#f3f4f6', fontFamily: FONT,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px',
      }}>
        {error ? (
          <div style={{
            background: 'white', borderRadius: '16px', border: '1px solid #e5e7eb',
            boxShadow: '0 1px 6px rgba(0,0,0,0.06)', padding: '28px 20px',
            maxWidth: '360px', width: '100%', textAlign: 'center',
          }}>
            <p style={{ margin: '0 0 18px', fontSize: '14px', color: '#374151', lineHeight: 1.7 }}>{error}</p>
            <button
              onClick={() => window.location.reload()}
              style={{
                width: '100%', minHeight: '48px', borderRadius: '12px',
                background: 'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
                color: 'white', fontSize: '15px', fontWeight: 700, fontFamily: 'inherit',
              }}
            >
              再読み込み
            </button>
          </div>
        ) : (
          <div style={{ color: '#6b7280', fontSize: '14px' }}>読み込み中...</div>
        )}
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f3f4f6', fontFamily: FONT, color: '#1a1a1a' }}>
      <header style={{ background: '#1a1a1a', color: 'white' }}>
        <div style={{
          maxWidth: '720px', margin: '0 auto', padding: '0 16px', height: '56px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
        }}>
          <Link
            href="/team/"
            style={{
              fontSize: '17px', fontWeight: 900, color: 'white', textDecoration: 'none',
              display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, whiteSpace: 'nowrap',
            }}
          >
            <span>スポ<span style={{ color: '#22c55e' }}>ミル</span></span>
            <span style={{
              fontSize: '11px', color: '#d1d5db', fontWeight: 700,
              background: 'rgba(255,255,255,0.1)', padding: '2px 7px', borderRadius: '4px',
            }}>
              チーム
            </span>
          </Link>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <div style={{ minWidth: 0, textAlign: 'right', lineHeight: 1.3 }}>
              <div style={{
                fontSize: '13px', fontWeight: 700, color: '#f3f4f6',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {session.staff.displayName}
              </div>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#86efac', whiteSpace: 'nowrap' }}>
                {ROLE_LABELS[session.staff.role] || session.staff.role}
              </div>
            </div>
            <button
              onClick={handleLogout}
              style={{
                flexShrink: 0, minHeight: '40px', padding: '0 12px', borderRadius: '8px',
                fontSize: '12px', fontWeight: 700, color: '#fca5a5', fontFamily: 'inherit',
                background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)',
                whiteSpace: 'nowrap',
              }}
            >
              ログアウト
            </button>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: '720px', margin: '0 auto', padding: '16px 16px 48px' }}>
        <TeamSessionContext.Provider value={session}>
          {children}
        </TeamSessionContext.Provider>
      </main>
    </div>
  )
}
