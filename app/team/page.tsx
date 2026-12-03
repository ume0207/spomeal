'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { getSelectedTeamId, setSelectedTeamId, teamFetch, useTeamSession } from '@/lib/team-api'

interface MemberRow {
  id: string
  name: string
  furigana: string
  lastMealDate: string | null
  lastBodyDate: string | null
  joinedAt: string
}

// 読み込んだ一覧は、どのチームのものかと一緒に持つ（切り替えた直後に前のチームの一覧を出さないため）
type ListState = { teamId: string; members: MemberRow[] | null; error: string }

const cardStyle: React.CSSProperties = {
  background: 'white', borderRadius: '16px', border: '1px solid #e5e7eb',
  boxShadow: '0 1px 6px rgba(0,0,0,0.06)',
}

const messageStyle: React.CSSProperties = {
  ...cardStyle, padding: '36px 20px', textAlign: 'center',
  fontSize: '14px', color: '#6b7280', lineHeight: 1.7,
}

const selectStyle: React.CSSProperties = {
  width: '100%', minHeight: '48px', padding: '10px 40px 10px 14px', boxSizing: 'border-box',
  backgroundColor: 'white', border: '1.5px solid #e5e7eb', borderRadius: '12px',
  fontSize: '16px', fontWeight: 700, color: '#111827', fontFamily: 'inherit', outline: 'none',
  appearance: 'none', WebkitAppearance: 'none',
  backgroundImage: 'url("data:image/svg+xml;charset=UTF-8,%3csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 12 12\'%3e%3cpath fill=\'%236b7280\' d=\'M6 9L1 4h10z\'/%3e%3c/svg%3e")',
  backgroundRepeat: 'no-repeat', backgroundPosition: 'right 14px center',
}

function dateValue(value: string | null) {
  if (!value) return <span style={{ color: '#9ca3af' }}>まだありません</span>
  return <span style={{ color: '#374151', fontWeight: 700 }}>{value.slice(0, 10).replace(/-/g, '/')}</span>
}

export default function TeamHomePage() {
  const session = useTeamSession()
  const teams = session?.teams ?? []

  // 保存された選択が担当チームに無ければ（担当から外れた等）、最初のチームを出す
  const [chosenId, setChosenId] = useState<string | null>(() => getSelectedTeamId())
  const team = teams.find((t) => t.id === chosenId) ?? teams[0] ?? null
  const teamId = team?.id ?? null

  const [list, setList] = useState<ListState | null>(null)

  useEffect(() => {
    if (!teamId) return
    let cancelled = false
    const load = async () => {
      let next: ListState
      try {
        const res = await teamFetch(`/api/team/members?teamId=${encodeURIComponent(teamId)}`)
        if (res.status === 401) return // teamFetch がログイン画面へ移す
        const data = await res.json().catch(() => null) as { success?: boolean; error?: string; members?: MemberRow[] } | null
        next = res.ok && data?.success
          ? { teamId, members: data.members ?? [], error: '' }
          : { teamId, members: null, error: data?.error || '選手の一覧を読み込めませんでした' }
      } catch {
        next = { teamId, members: null, error: '通信エラーが発生しました。電波の良い所でもう一度お試しください' }
      }
      if (!cancelled) setList(next)
    }
    load()
    return () => { cancelled = true }
  }, [teamId])

  const handleChangeTeam = (id: string) => {
    setChosenId(id)
    setSelectedTeamId(id)
  }

  if (!session) return null

  if (!team) {
    return <div style={messageStyle}>担当のチームがありません。本部にお問い合わせください。</div>
  }

  const current = list && list.teamId === team.id ? list : null

  return (
    <div>
      {teams.length > 1 ? (
        <div style={{ marginBottom: '14px' }}>
          <label htmlFor="team-select" style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#6b7280', margin: '0 0 6px 4px' }}>
            表示するチーム
          </label>
          <select
            id="team-select"
            value={team.id}
            onChange={(e) => handleChangeTeam(e.target.value)}
            style={selectStyle}
          >
            {teams.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
      ) : (
        <h1 style={{
          margin: '4px 4px 14px', fontSize: '20px', fontWeight: 900, color: '#111827',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {team.name}
        </h1>
      )}

      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', margin: '0 4px 8px' }}>
        <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#374151' }}>選手一覧</h2>
        {current?.members && (
          <span style={{ fontSize: '13px', color: '#6b7280' }}>{current.members.length}人</span>
        )}
      </div>

      {!current ? (
        <div style={messageStyle}>読み込み中...</div>
      ) : current.error ? (
        <div style={{ ...messageStyle, color: '#dc2626', fontWeight: 600 }}>{current.error}</div>
      ) : !current.members || current.members.length === 0 ? (
        <div style={messageStyle}>
          まだ選手が参加していません。<br />
          選手がチームコードを入力すると、ここに表示されます。
        </div>
      ) : (
        <div style={{ ...cardStyle, overflow: 'hidden' }}>
          {current.members.map((m, idx) => (
            <Link
              key={m.id}
              href={`/team/member/?teamId=${encodeURIComponent(team.id)}&id=${encodeURIComponent(m.id)}`}
              style={{
                display: 'flex', alignItems: 'center', gap: '12px',
                padding: '14px 16px', minHeight: '72px', boxSizing: 'border-box',
                borderTop: idx > 0 ? '1px solid #f3f4f6' : 'none',
                color: 'inherit', textDecoration: 'none',
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0 }}>
                  <span style={{
                    fontSize: '16px', fontWeight: 800, color: '#111827', flexShrink: 0, maxWidth: '100%',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                    {m.name}
                  </span>
                  {m.furigana && (
                    <span style={{
                      fontSize: '11px', color: '#9ca3af', minWidth: 0,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      {m.furigana}
                    </span>
                  )}
                </div>
                <div style={{
                  display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: '10px', rowGap: '2px',
                  marginTop: '6px', fontSize: '12px',
                }}>
                  <span style={{ color: '#6b7280' }}>最後の食事記録</span>
                  {dateValue(m.lastMealDate)}
                  <span style={{ color: '#6b7280' }}>最後の体組成記録</span>
                  {dateValue(m.lastBodyDate)}
                </div>
              </div>
              <span aria-hidden="true" style={{ color: '#d1d5db', fontSize: '22px', flexShrink: 0 }}>›</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
