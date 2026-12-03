'use client'

import { useEffect, useState } from 'react'
import { apiFetch } from '@/lib/api'

type Team = { id: string; name: string }

/** チームに参加する前に見せる同意文（登録画面とプロフィールで同じ文を使う） */
export function teamConsentText(teamName: string): string {
  return `${teamName}の監督・管理栄養士が、あなたの食事（写真を含む）・体組成・目標の記録を見られるようになります。プロフィールからいつでも抜けられます。18歳未満の方は、保護者の方の同意を得てから参加してください。`
}

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string }

// 会員のログイン（Supabase JWT）を付けて API を呼ぶ。失敗した時は API が返した error を使う
async function callApi<T = unknown>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  let res: Response
  try {
    res = await apiFetch(url, init)
  } catch {
    return { ok: false, error: '通信に失敗しました。電波の良いところでもう一度お試しください' }
  }
  const json = (await res.json().catch(() => null)) as (T & { success?: boolean; error?: string }) | null
  if (!res.ok || !json || json.success !== true) {
    return { ok: false, error: json?.error || 'エラーが発生しました。時間をおいてもう一度お試しください' }
  }
  return { ok: true, data: json }
}

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: '12px', fontWeight: 700, color: '#6b7280', marginBottom: '6px',
}

const noteStyle: React.CSSProperties = { fontSize: '13px', color: '#9ca3af', margin: '0 0 10px' }

const grayButtonStyle: React.CSSProperties = {
  padding: '10px 16px', background: '#f3f4f6', color: '#374151',
  border: 'none', borderRadius: '10px', fontSize: '14px',
  fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  flexShrink: 0, whiteSpace: 'nowrap',
}

/** プロフィール設定の「チーム」欄（参加中のチーム・抜ける・チームコードで参加） */
export default function TeamJoinSection() {
  const [teams, setTeams] = useState<Team[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [code, setCode] = useState('')
  // 「確認」で見つかったチームと、その時のコード（参加にはこのコードを使う）
  const [found, setFound] = useState<{ team: Team; code: string } | null>(null)
  // 実行中の操作: 'lookup'・'join'・抜けるチームの id。null なら何もしていない
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const loadTeams = async () => {
    const r = await callApi<{ teams: Team[] }>('/api/user/team')
    if (r.ok) {
      setTeams(r.data.teams || [])
      setListError('')
    } else {
      setListError(r.error)
    }
    setListLoading(false)
  }

  useEffect(() => { loadTeams() }, [])

  const handleLookup = async () => {
    const trimmed = code.trim()
    if (!trimmed) return
    setBusy('lookup')
    setMessage(null)
    const r = await callApi<{ team: Team }>(`/api/user/team/lookup?code=${encodeURIComponent(trimmed)}`)
    if (r.ok) {
      setFound({ team: r.data.team, code: trimmed })
    } else {
      setMessage({ type: 'error', text: r.error })
    }
    setBusy(null)
  }

  const handleJoin = async () => {
    if (!found) return
    setBusy('join')
    setMessage(null)
    const r = await callApi('/api/user/team/join', {
      method: 'POST',
      body: JSON.stringify({ code: found.code }),
    })
    if (r.ok) {
      setMessage({ type: 'success', text: `「${found.team.name}」に参加しました` })
      setFound(null)
      setCode('')
      await loadTeams()
    } else {
      setMessage({ type: 'error', text: r.error })
    }
    setBusy(null)
  }

  const handleLeave = async (team: Team) => {
    if (!confirm(`「${team.name}」から抜けますか？\n抜けると、このチームの監督・管理栄養士はあなたの記録を見られなくなります。`)) return
    setBusy(team.id)
    setMessage(null)
    const r = await callApi(`/api/user/team?teamId=${encodeURIComponent(team.id)}`, { method: 'DELETE' })
    if (r.ok) {
      setMessage({ type: 'success', text: `「${team.name}」から抜けました` })
      await loadTeams()
    } else {
      setMessage({ type: 'error', text: r.error })
    }
    setBusy(null)
  }

  const lookupDisabled = busy !== null || !code.trim()

  return (
    <div style={{ borderTop: '1px solid #f3f4f6', marginTop: '20px', paddingTop: '20px' }}>
      <div style={labelStyle}>チーム</div>

      {/* 参加中のチーム */}
      {listLoading ? (
        <p style={noteStyle}>読み込み中...</p>
      ) : listError ? (
        <p style={{ ...noteStyle, color: '#991b1b' }}>⚠ {listError}</p>
      ) : teams.length === 0 ? (
        <p style={noteStyle}>参加しているチームはありません</p>
      ) : (
        teams.map((t) => (
          <div
            key={t.id}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              background: '#f9fafb', borderRadius: '10px',
              padding: '8px 8px 8px 12px', marginBottom: '8px',
            }}
          >
            <span
              style={{
                flex: 1, minWidth: 0, fontSize: '14px', fontWeight: 700, color: '#111827',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}
            >
              {t.name}
            </span>
            <button
              type="button"
              onClick={() => handleLeave(t)}
              disabled={busy !== null}
              style={{
                padding: '6px 12px', background: '#fff', color: '#dc2626',
                border: '1px solid #fecaca', borderRadius: '8px', fontSize: '12px',
                fontWeight: 700, cursor: busy !== null ? 'wait' : 'pointer',
                fontFamily: 'inherit', flexShrink: 0, whiteSpace: 'nowrap',
              }}
            >
              {busy === t.id ? '処理中...' : '抜ける'}
            </button>
          </div>
        ))
      )}

      {found ? (
        /* 同意の確認 */
        <div
          style={{
            background: '#f0fdf4', border: '1px solid #bbf7d0',
            borderRadius: '10px', padding: '12px 14px',
          }}
        >
          <div style={{ fontSize: '15px', fontWeight: 800, color: '#111827', marginBottom: '6px' }}>
            {found.team.name}
          </div>
          <p style={{ fontSize: '12px', lineHeight: 1.7, color: '#374151', margin: '0 0 12px' }}>
            {teamConsentText(found.team.name)}
          </p>
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => { setFound(null); setMessage(null) }}
              disabled={busy !== null}
              style={grayButtonStyle}
            >
              やめる
            </button>
            <button
              type="button"
              onClick={handleJoin}
              disabled={busy !== null}
              style={{
                padding: '10px 18px',
                background: busy === 'join' ? '#86efac' : 'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
                color: '#fff', border: 'none', borderRadius: '10px', fontSize: '14px',
                fontWeight: 700, cursor: busy !== null ? 'wait' : 'pointer',
                fontFamily: 'inherit', whiteSpace: 'nowrap',
                boxShadow: '0 4px 12px rgba(34,197,94,0.3)',
              }}
            >
              {busy === 'join' ? '参加中...' : '同意して参加'}
            </button>
          </div>
        </div>
      ) : (
        /* チームコードの入力 */
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            readOnly={busy !== null}
            placeholder="チームコード"
            autoCapitalize="characters"
            autoComplete="off"
            style={{
              flex: 1, minWidth: 0, padding: '10px 12px', border: '1.5px solid #e5e7eb',
              borderRadius: '10px', fontSize: '14px', fontFamily: 'inherit',
              outline: 'none', boxSizing: 'border-box', letterSpacing: '0.05em',
            }}
          />
          <button
            type="button"
            onClick={handleLookup}
            disabled={lookupDisabled}
            style={{
              ...grayButtonStyle,
              opacity: lookupDisabled && busy !== 'lookup' ? 0.5 : 1,
              cursor: busy === 'lookup' ? 'wait' : lookupDisabled ? 'not-allowed' : 'pointer',
            }}
          >
            {busy === 'lookup' ? '確認中...' : '確認'}
          </button>
        </div>
      )}

      {message && (
        <div
          style={{
            fontSize: '13px', padding: '10px 12px', borderRadius: '8px', marginTop: '12px',
            background: message.type === 'success' ? '#dcfce7' : '#fee2e2',
            color: message.type === 'success' ? '#166534' : '#991b1b',
          }}
        >
          {message.type === 'success' ? '✅ ' : '⚠ '}{message.text}
        </div>
      )}
    </div>
  )
}
