'use client'

import { useCallback, useEffect, useState } from 'react'
import { apiFetch } from '@/lib/api'

// ===== 型（/api/admin/teams・/api/admin/team-staff・/api/admin/team-members の応答） =====
interface Team {
  id: string
  name: string
  joinCode: string
  isActive: boolean
  createdAt: string
  memberCount: number
  staffCount: number
}

type StaffRole = 'coach' | 'dietitian'

interface TeamStaff {
  id: string
  loginId: string
  displayName: string
  role: StaffRole
  isActive: boolean
  createdAt: string
  lastLoginAt: string | null
  teamIds: string[]
}

interface TeamMember {
  userId: string
  name: string
  email: string
  joinedAt: string
}

// 発行・再発行したパスワード。画面の state にだけ持ち、閉じたら消す（どこにも保存しない）
interface IssuedPassword {
  title: string
  displayName: string
  loginId: string
  password: string
}

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string }

const ROLE_LABELS: Record<string, string> = { coach: '監督', dietitian: '管理栄養士' }
const TEAM_LOGIN_URL = 'https://spomeal.jp/team/login/'
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

/** 失敗したときは API の error をそのまま返す（JSON でない応答はステータスで知らせる） */
async function callApi<T>(url: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  let res: Response
  try {
    res = await apiFetch(url, init)
  } catch {
    return { ok: false, error: '通信エラーが発生しました。もう一度お試しください' }
  }
  const body: unknown = await res.json().catch(() => null)
  const obj = body !== null && typeof body === 'object' ? (body as { success?: unknown; error?: unknown }) : null
  if (!res.ok || !obj || obj.success === false) {
    const error = typeof obj?.error === 'string' && obj.error ? obj.error : `処理に失敗しました（${res.status}）`
    return { ok: false, error }
  }
  return { ok: true, data: body as T }
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' })
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  })
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

// ===== スタイル（既存の管理画面に合わせる） =====
const inputStyle: React.CSSProperties = {
  width: '100%',
  background: '#f9fafb',
  border: '1.5px solid #e5e7eb',
  borderRadius: '10px',
  padding: '10px 14px',
  color: '#111827',
  fontSize: '13px',
  outline: 'none',
  fontFamily: 'inherit',
  boxSizing: 'border-box',
}
const labelStyle: React.CSSProperties = { fontSize: '11px', fontWeight: 700, color: '#6b7280', display: 'block', marginBottom: '4px' }
const hintStyle: React.CSSProperties = { fontSize: '11px', color: '#9ca3af', margin: '4px 0 0' }
const sectionTitleStyle: React.CSSProperties = { fontSize: '16px', fontWeight: 900, margin: '0 0 10px', color: '#111827' }
const countStyle: React.CSSProperties = { fontSize: '12px', fontWeight: 600, color: '#6b7280', marginLeft: '8px' }
const panelStyle: React.CSSProperties = {
  background: 'white', border: '1px solid #e5e7eb', borderRadius: '16px', padding: '16px',
  boxShadow: '0 1px 6px rgba(0,0,0,0.06)', marginBottom: '12px',
}
const cardStyle: React.CSSProperties = {
  background: 'white', border: '1px solid #f0f0f0', borderRadius: '14px', padding: '14px 16px',
  boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
}
const emptyStyle: React.CSSProperties = {
  textAlign: 'center', padding: '28px 16px', color: '#9ca3af', fontSize: '13px',
  background: 'white', borderRadius: '16px', border: '1px solid #f0f0f0',
}
const errorStyle: React.CSSProperties = {
  padding: '10px 12px', background: '#fee2e2', borderRadius: '8px', fontSize: '12px',
  color: '#dc2626', fontWeight: 600, marginBottom: '10px',
}
const smallBtn: React.CSSProperties = {
  fontSize: '11px', padding: '5px 10px', borderRadius: '7px', border: '1px solid #e5e7eb',
  color: '#374151', fontWeight: 600, background: 'white', fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap',
}
const dangerBtn: React.CSSProperties = { ...smallBtn, border: '1px solid #fca5a5', color: '#ef4444' }
const greenBtn: React.CSSProperties = { ...smallBtn, border: '1px solid #22c55e', color: '#16a34a', background: '#f0fdf4' }
const blueSmallBtn: React.CSSProperties = { ...smallBtn, border: 'none', background: '#2563eb', color: 'white' }
const primaryBtn: React.CSSProperties = {
  padding: '10px 16px', borderRadius: '10px', border: 'none', background: '#2563eb', color: 'white',
  fontSize: '13px', fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap',
}
const codePillStyle: React.CSSProperties = {
  fontFamily: MONO, fontSize: '14px', fontWeight: 700, letterSpacing: '0.12em', color: '#111827',
  background: '#f3f4f6', border: '1px solid #e5e7eb', borderRadius: '999px', padding: '4px 12px', userSelect: 'all',
}

function withDisabled(style: React.CSSProperties, disabled: boolean): React.CSSProperties {
  return disabled ? { ...style, opacity: 0.5, cursor: 'not-allowed' } : style
}

function badge(bg: string, color: string): React.CSSProperties {
  return { fontSize: '10px', fontWeight: 700, padding: '2px 8px', borderRadius: '20px', background: bg, color, whiteSpace: 'nowrap' }
}

function TeamCheckboxes({ teams, selected, onChange, disabled }: {
  teams: Team[]
  selected: string[]
  onChange: (ids: string[]) => void
  disabled: boolean
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
      {teams.map((t) => {
        const checked = selected.includes(t.id)
        return (
          <label
            key={t.id}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '6px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 600,
              border: checked ? '1.5px solid #2563eb' : '1.5px solid #e5e7eb',
              background: checked ? '#eff6ff' : 'white',
              color: checked ? '#1d4ed8' : '#374151',
              cursor: disabled ? 'not-allowed' : 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              onChange={() => onChange(checked ? selected.filter((id) => id !== t.id) : [...selected, t.id])}
            />
            {t.name}
            {!t.isActive && <span style={{ color: '#9ca3af' }}>（無効）</span>}
          </label>
        )
      })}
    </div>
  )
}

export default function AdminTeamsPage() {
  const [teams, setTeams] = useState<Team[] | null>(null)
  const [teamsError, setTeamsError] = useState('')
  const [staff, setStaff] = useState<TeamStaff[] | null>(null)
  const [staffError, setStaffError] = useState('')

  // 実行中の操作。1つ動いている間は、ほかの操作ボタンも押せない
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const isBusy = busyKey !== null
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [issued, setIssued] = useState<IssuedPassword | null>(null)

  // チーム
  const [newTeamName, setNewTeamName] = useState('')
  const [teamFormError, setTeamFormError] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')

  // 担当者
  const [fDisplayName, setFDisplayName] = useState('')
  const [fRole, setFRole] = useState<StaffRole | ''>('')
  const [fLoginId, setFLoginId] = useState('')
  const [fTeamIds, setFTeamIds] = useState<string[]>([])
  const [staffFormError, setStaffFormError] = useState('')
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null)
  const [editTeamIds, setEditTeamIds] = useState<string[]>([])

  // 選手
  const [selectedTeamId, setSelectedTeamId] = useState('')
  const [members, setMembers] = useState<TeamMember[] | null>(null)
  const [membersError, setMembersError] = useState('')

  const loadTeams = useCallback(async () => {
    const r = await callApi<{ teams?: Team[] }>('/api/admin/teams')
    if (!r.ok) { setTeamsError(r.error); return }
    setTeams(Array.isArray(r.data.teams) ? r.data.teams : [])
    setTeamsError('')
  }, [])

  const loadStaff = useCallback(async () => {
    const r = await callApi<{ staff?: TeamStaff[] }>('/api/admin/team-staff')
    if (!r.ok) { setStaffError(r.error); return }
    const list = Array.isArray(r.data.staff) ? r.data.staff : []
    setStaff(list.map((s) => ({ ...s, teamIds: Array.isArray(s.teamIds) ? s.teamIds : [] })))
    setStaffError('')
  }, [])

  useEffect(() => {
    loadTeams()
    loadStaff()
  }, [loadTeams, loadStaff])

  useEffect(() => {
    if (!selectedTeamId) return
    let cancelled = false
    callApi<{ members?: TeamMember[] }>(`/api/admin/team-members?${new URLSearchParams({ teamId: selectedTeamId })}`)
      .then((r) => {
        if (cancelled) return
        if (r.ok) setMembers(Array.isArray(r.data.members) ? r.data.members : [])
        else setMembersError(r.error)
      })
    return () => { cancelled = true }
  }, [selectedTeamId])

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusyKey(key)
    try {
      await fn()
    } finally {
      setBusyKey(null)
    }
  }

  const copy = async (key: string, text: string) => {
    if (await copyToClipboard(text)) {
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500)
    } else {
      alert('コピーできませんでした。表示されている文字を選んでコピーしてください')
    }
  }

  const teamNamesOf = (s: TeamStaff): string => {
    if (s.teamIds.length === 0) return '担当チームなし'
    if (teams === null) return teamsError ? '取得できませんでした' : '読み込み中...'
    return s.teamIds
      .map((id) => {
        const t = teams.find((x) => x.id === id)
        if (!t) return '不明なチーム'
        return t.isActive ? t.name : `${t.name}（無効）`
      })
      .join('、')
  }

  // ===== チーム =====
  const createTeam = (e: React.FormEvent) => {
    e.preventDefault()
    const name = newTeamName.trim()
    if (!name) { setTeamFormError('チーム名を入力してください'); return }
    run('team-create', async () => {
      setTeamFormError('')
      const r = await callApi('/api/admin/teams', { method: 'POST', body: JSON.stringify({ name }) })
      if (!r.ok) { setTeamFormError(r.error); return }
      setNewTeamName('')
      await loadTeams()
    })
  }

  const saveRename = (t: Team) => {
    const name = renameValue.trim()
    if (!name) return
    if (name === t.name) { setRenamingId(null); return }
    run(`team-rename:${t.id}`, async () => {
      const r = await callApi('/api/admin/teams', { method: 'PATCH', body: JSON.stringify({ id: t.id, name }) })
      if (!r.ok) { alert(r.error); return }
      setRenamingId(null)
      await loadTeams()
    })
  }

  const regenerateCode = (t: Team) => {
    if (!confirm(`「${t.name}」\n\nコードを作り直すと、古いコードでは参加できなくなります`)) return
    run(`team-code:${t.id}`, async () => {
      const r = await callApi('/api/admin/teams', { method: 'PATCH', body: JSON.stringify({ id: t.id, regenerateCode: true }) })
      if (!r.ok) { alert(r.error); return }
      await loadTeams()
    })
  }

  const toggleTeam = (t: Team) => {
    run(`team-toggle:${t.id}`, async () => {
      const r = await callApi('/api/admin/teams', { method: 'PATCH', body: JSON.stringify({ id: t.id, isActive: !t.isActive }) })
      if (!r.ok) { alert(r.error); return }
      await loadTeams()
    })
  }

  // ===== 担当者 =====
  const issueStaff = (e: React.FormEvent) => {
    e.preventDefault()
    const displayName = fDisplayName.trim()
    const loginId = fLoginId.trim().toLowerCase()
    if (!displayName || !fRole || !loginId) {
      setStaffFormError('表示名・役割・ログインIDを入力してください')
      return
    }
    run('staff-create', async () => {
      setStaffFormError('')
      const r = await callApi<{ staff?: { displayName?: string; loginId?: string }; password?: string }>('/api/admin/team-staff', {
        method: 'POST',
        body: JSON.stringify({ loginId, displayName, role: fRole, teamIds: fTeamIds }),
      })
      if (!r.ok) { setStaffFormError(r.error); return }
      setFDisplayName('')
      setFRole('')
      setFLoginId('')
      setFTeamIds([])
      if (r.data.password) {
        setIssued({
          title: 'ログインIDを発行しました',
          displayName: r.data.staff?.displayName || displayName,
          loginId: r.data.staff?.loginId || loginId,
          password: r.data.password,
        })
      } else {
        setStaffFormError('IDは発行されましたが、パスワードを受け取れませんでした。一覧の「パスワード再発行」から発行し直してください')
      }
      await Promise.all([loadStaff(), loadTeams()])
    })
  }

  const saveStaffTeams = (s: TeamStaff) => {
    run(`staff-teams:${s.id}`, async () => {
      const r = await callApi('/api/admin/team-staff', { method: 'PATCH', body: JSON.stringify({ id: s.id, teamIds: editTeamIds }) })
      if (!r.ok) { alert(r.error); return }
      setEditingStaffId(null)
      await Promise.all([loadStaff(), loadTeams()])
    })
  }

  const toggleStaff = (s: TeamStaff) => {
    run(`staff-toggle:${s.id}`, async () => {
      const r = await callApi('/api/admin/team-staff', { method: 'PATCH', body: JSON.stringify({ id: s.id, isActive: !s.isActive }) })
      if (!r.ok) { alert(r.error); return }
      await Promise.all([loadStaff(), loadTeams()])
    })
  }

  const resetPassword = (s: TeamStaff) => {
    if (!confirm(`${s.displayName}（${s.loginId}）のパスワードを再発行します。\n今のパスワードではログインできなくなります。`)) return
    run(`staff-reset:${s.id}`, async () => {
      const r = await callApi<{ password?: string }>('/api/admin/team-staff', {
        method: 'PATCH',
        body: JSON.stringify({ id: s.id, resetPassword: true }),
      })
      if (!r.ok) { alert(r.error); return }
      if (!r.data.password) { alert('パスワードを受け取れませんでした。もう一度「パスワード再発行」を押してください'); return }
      setIssued({ title: 'パスワードを再発行しました', displayName: s.displayName, loginId: s.loginId, password: r.data.password })
    })
  }

  // ===== 選手 =====
  const removeMember = (m: TeamMember) => {
    const teamName = teams?.find((t) => t.id === selectedTeamId)?.name || 'チーム'
    const who = m.name ? `${m.name}さん` : 'この選手'
    if (!confirm(`${who}を「${teamName}」から外します。\nこのチームの監督・管理栄養士は、この選手の記録を見られなくなります。`)) return
    run(`member-remove:${m.userId}`, async () => {
      const r = await callApi(
        `/api/admin/team-members?${new URLSearchParams({ teamId: selectedTeamId, userId: m.userId })}`,
        { method: 'DELETE' },
      )
      if (!r.ok) { alert(r.error); return }
      setMembers((prev) => (prev ? prev.filter((x) => x.userId !== m.userId) : prev))
      await loadTeams()
    })
  }

  return (
    <div style={{ fontFamily: "'Helvetica Neue', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', sans-serif", color: '#1a1a1a' }}>
      <div style={{ marginBottom: '20px' }}>
        <h1 style={{ fontSize: '20px', fontWeight: 900, margin: 0, color: '#111827' }}>チーム管理</h1>
        <p style={{ fontSize: '12px', color: '#6b7280', margin: '4px 0 0' }}>
          チームとチームコードの発行、監督・管理栄養士のログインIDの発行、参加している選手の管理ができます
        </p>
      </div>

      {/* ===== ① チーム ===== */}
      <section style={{ marginBottom: '32px' }}>
        <h2 style={sectionTitleStyle}>
          チーム{teams && <span style={countStyle}>{teams.length}件</span>}
        </h2>

        <form onSubmit={createTeam} style={panelStyle}>
          <label htmlFor="new-team-name" style={labelStyle}>新しいチームを作る</label>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              id="new-team-name"
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              placeholder="チーム名（例: ○○高校サッカー部）"
              style={{ ...inputStyle, flex: 1, minWidth: '200px', width: 'auto' }}
            />
            <button type="submit" disabled={isBusy} style={withDisabled(primaryBtn, isBusy)}>
              {busyKey === 'team-create' ? '作成中...' : '＋ チームを作る'}
            </button>
          </div>
          <p style={hintStyle}>チームコード（8文字）は自動で作られます</p>
          {teamFormError && <div style={{ ...errorStyle, margin: '8px 0 0' }}>{teamFormError}</div>}
        </form>

        {teamsError && <div style={errorStyle}>{teamsError}</div>}
        {teams === null ? (
          !teamsError && <div style={emptyStyle}>読み込み中...</div>
        ) : teams.length === 0 ? (
          <div style={emptyStyle}>チームはまだありません。上の欄から作ってください</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {teams.map((t) => (
              <div key={t.id} style={cardStyle}>
                {renamingId === t.id ? (
                  <form
                    onSubmit={(e) => { e.preventDefault(); saveRename(t) }}
                    style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' }}
                  >
                    <input
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      aria-label="新しいチーム名"
                      autoFocus
                      style={{ ...inputStyle, flex: 1, minWidth: '180px', width: 'auto', padding: '7px 12px' }}
                    />
                    <button
                      type="submit"
                      disabled={isBusy || !renameValue.trim()}
                      style={withDisabled(blueSmallBtn, isBusy || !renameValue.trim())}
                    >
                      {busyKey === `team-rename:${t.id}` ? '保存中...' : '保存'}
                    </button>
                    <button type="button" onClick={() => setRenamingId(null)} disabled={isBusy} style={withDisabled(smallBtn, isBusy)}>
                      キャンセル
                    </button>
                  </form>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                    <span style={{ fontWeight: 700, fontSize: '14px', color: '#111827', wordBreak: 'break-all' }}>{t.name}</span>
                    <span style={t.isActive ? badge('#dcfce7', '#16a34a') : badge('#f3f4f6', '#6b7280')}>
                      {t.isActive ? '有効' : '無効'}
                    </span>
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={codePillStyle}>{t.joinCode}</span>
                  <button type="button" onClick={() => copy(`code:${t.id}`, t.joinCode)} style={smallBtn}>
                    {copiedKey === `code:${t.id}` ? 'コピーしました' : 'コピー'}
                  </button>
                  <span style={{ fontSize: '12px', color: '#6b7280' }}>
                    選手 <strong style={{ color: '#111827' }}>{t.memberCount}</strong>人
                    <span style={{ margin: '0 6px', color: '#d1d5db' }}>|</span>
                    担当者 <strong style={{ color: '#111827' }}>{t.staffCount}</strong>人
                  </span>
                </div>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '12px' }}>
                  {renamingId !== t.id && (
                    <button
                      type="button"
                      onClick={() => { setRenamingId(t.id); setRenameValue(t.name) }}
                      disabled={isBusy}
                      style={withDisabled(smallBtn, isBusy)}
                    >
                      名前を変更
                    </button>
                  )}
                  <button type="button" onClick={() => regenerateCode(t)} disabled={isBusy} style={withDisabled(smallBtn, isBusy)}>
                    {busyKey === `team-code:${t.id}` ? '作り直し中...' : 'コードを作り直す'}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleTeam(t)}
                    disabled={isBusy}
                    style={withDisabled(t.isActive ? dangerBtn : greenBtn, isBusy)}
                  >
                    {busyKey === `team-toggle:${t.id}` ? '処理中...' : t.isActive ? '無効にする' : '有効にする'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ===== ② 担当者 ===== */}
      <section style={{ marginBottom: '32px' }}>
        <h2 style={sectionTitleStyle}>
          担当者（監督・管理栄養士）{staff && <span style={countStyle}>{staff.length}人</span>}
        </h2>

        <form onSubmit={issueStaff} style={panelStyle}>
          <div style={{ fontSize: '13px', fontWeight: 800, color: '#111827', marginBottom: '12px' }}>ログインIDを発行する</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '12px' }}>
            <div>
              <label htmlFor="staff-display-name" style={labelStyle}>表示名</label>
              <input
                id="staff-display-name"
                value={fDisplayName}
                onChange={(e) => setFDisplayName(e.target.value)}
                placeholder="例: 山田 監督"
                style={inputStyle}
              />
            </div>
            <div>
              <label htmlFor="staff-role" style={labelStyle}>役割</label>
              <select
                id="staff-role"
                value={fRole}
                onChange={(e) => setFRole(e.target.value as StaffRole | '')}
                style={inputStyle}
              >
                <option value="">選んでください</option>
                <option value="coach">監督</option>
                <option value="dietitian">管理栄養士</option>
              </select>
            </div>
            <div>
              <label htmlFor="staff-login-id" style={labelStyle}>ログインID</label>
              <input
                id="staff-login-id"
                value={fLoginId}
                onChange={(e) => setFLoginId(e.target.value)}
                placeholder="例: yamada-coach"
                maxLength={32}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                style={{ ...inputStyle, fontFamily: MONO }}
              />
              <p style={hintStyle}>小文字の英数字と - _ で4〜32文字</p>
            </div>
          </div>

          <div style={{ marginBottom: '14px' }}>
            <span style={labelStyle}>担当チーム</span>
            {teams === null ? (
              <p style={hintStyle}>{teamsError ? 'チームを読み込めませんでした' : '読み込み中...'}</p>
            ) : teams.length === 0 ? (
              <p style={hintStyle}>チームがまだありません。担当チームは、あとから設定できます</p>
            ) : (
              <TeamCheckboxes teams={teams} selected={fTeamIds} onChange={setFTeamIds} disabled={isBusy} />
            )}
          </div>

          <button type="submit" disabled={isBusy} style={withDisabled(primaryBtn, isBusy)}>
            {busyKey === 'staff-create' ? '発行中...' : 'IDを発行する'}
          </button>
          <p style={hintStyle}>パスワードは自動で作られ、発行した直後に1回だけ表示されます</p>
          {staffFormError && <div style={{ ...errorStyle, margin: '10px 0 0' }}>{staffFormError}</div>}
        </form>

        {staffError && <div style={errorStyle}>{staffError}</div>}
        {staff === null ? (
          !staffError && <div style={emptyStyle}>読み込み中...</div>
        ) : staff.length === 0 ? (
          <div style={emptyStyle}>担当者はまだいません。上のフォームからログインIDを発行してください</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {staff.map((s) => {
              const isEditing = editingStaffId === s.id
              return (
                <div key={s.id} style={cardStyle}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: '14px', color: '#111827', wordBreak: 'break-all' }}>{s.displayName}</span>
                    <span style={s.role === 'dietitian' ? badge('#dcfce7', '#16a34a') : badge('#dbeafe', '#1d4ed8')}>
                      {ROLE_LABELS[s.role] || s.role}
                    </span>
                    <span style={s.isActive ? badge('#dcfce7', '#16a34a') : badge('#f3f4f6', '#6b7280')}>
                      {s.isActive ? '有効' : '停止中'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '4px 16px', flexWrap: 'wrap', fontSize: '12px', color: '#6b7280', marginTop: '6px' }}>
                    <span>
                      ログインID: <span style={{ fontFamily: MONO, color: '#111827', fontWeight: 600, wordBreak: 'break-all' }}>{s.loginId}</span>
                    </span>
                    <span>最終ログイン: {s.lastLoginAt ? formatDateTime(s.lastLoginAt) : '未ログイン'}</span>
                  </div>

                  {isEditing ? (
                    <div style={{ marginTop: '10px', padding: '12px', background: '#f9fafb', borderRadius: '10px', border: '1px solid #f0f0f0' }}>
                      <span style={labelStyle}>担当チーム</span>
                      {teams && teams.length > 0 ? (
                        <TeamCheckboxes teams={teams} selected={editTeamIds} onChange={setEditTeamIds} disabled={isBusy} />
                      ) : (
                        <p style={hintStyle}>選べるチームがありません</p>
                      )}
                      <div style={{ display: 'flex', gap: '6px', marginTop: '10px' }}>
                        <button type="button" onClick={() => saveStaffTeams(s)} disabled={isBusy} style={withDisabled(blueSmallBtn, isBusy)}>
                          {busyKey === `staff-teams:${s.id}` ? '保存中...' : '保存'}
                        </button>
                        <button type="button" onClick={() => setEditingStaffId(null)} disabled={isBusy} style={withDisabled(smallBtn, isBusy)}>
                          キャンセル
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>
                      担当チーム: <span style={{ color: '#111827', fontWeight: 600 }}>{teamNamesOf(s)}</span>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '12px' }}>
                    {!isEditing && (
                      <button
                        type="button"
                        onClick={() => { setEditingStaffId(s.id); setEditTeamIds(s.teamIds) }}
                        disabled={isBusy}
                        style={withDisabled(smallBtn, isBusy)}
                      >
                        担当チームを変更
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleStaff(s)}
                      disabled={isBusy}
                      style={withDisabled(s.isActive ? dangerBtn : greenBtn, isBusy)}
                    >
                      {busyKey === `staff-toggle:${s.id}` ? '処理中...' : s.isActive ? '停止' : '再開'}
                    </button>
                    <button type="button" onClick={() => resetPassword(s)} disabled={isBusy} style={withDisabled(smallBtn, isBusy)}>
                      {busyKey === `staff-reset:${s.id}` ? '再発行中...' : 'パスワード再発行'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* ===== ③ 選手 ===== */}
      <section>
        <h2 style={sectionTitleStyle}>選手（チームに参加している人）</h2>

        <div style={panelStyle}>
          <label htmlFor="member-team" style={labelStyle}>チームを選ぶ</label>
          <select
            id="member-team"
            value={selectedTeamId}
            disabled={isBusy}
            onChange={(e) => { setSelectedTeamId(e.target.value); setMembers(null); setMembersError('') }}
            style={{ ...inputStyle, maxWidth: '420px' }}
          >
            <option value="">チームを選んでください</option>
            {(teams ?? []).map((t) => (
              <option key={t.id} value={t.id}>{t.name}{t.isActive ? '' : '（無効）'}</option>
            ))}
          </select>
        </div>

        {!selectedTeamId ? (
          <div style={emptyStyle}>チームを選ぶと、参加している選手が表示されます</div>
        ) : membersError ? (
          <div style={errorStyle}>{membersError}</div>
        ) : members === null ? (
          <div style={emptyStyle}>読み込み中...</div>
        ) : members.length === 0 ? (
          <div style={emptyStyle}>このチームに参加している選手はいません</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {members.map((m) => (
              <div key={m.userId} style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: '200px' }}>
                  <div style={{ fontWeight: 700, fontSize: '14px', color: '#111827' }}>{m.name || '（名前未設定）'}</div>
                  <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '2px', wordBreak: 'break-all' }}>{m.email || '-'}</div>
                  <div style={{ fontSize: '11px', color: '#9ca3af', marginTop: '2px' }}>参加日: {formatDate(m.joinedAt)}</div>
                </div>
                <button type="button" onClick={() => removeMember(m)} disabled={isBusy} style={withDisabled(dangerBtn, isBusy)}>
                  {busyKey === `member-remove:${m.userId}` ? '処理中...' : 'チームから外す'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ===== 発行したパスワード（1回だけ表示。背景を押しても閉じない） ===== */}
      {issued && (
        <div
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 500,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="issued-password-title"
            style={{
              background: 'white', width: '100%', maxWidth: '460px', borderRadius: '20px',
              padding: '22px 20px', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,0.2)',
            }}
          >
            <h2 id="issued-password-title" style={{ fontSize: '17px', fontWeight: 900, margin: '0 0 14px', color: '#111827' }}>
              {issued.title}
            </h2>

            <div style={{ display: 'flex', gap: '12px', padding: '8px 0', borderBottom: '1px solid #f3f4f6', fontSize: '13px' }}>
              <span style={{ color: '#6b7280', width: '80px', flexShrink: 0 }}>表示名</span>
              <span style={{ fontWeight: 600, color: '#111827', wordBreak: 'break-all' }}>{issued.displayName}</span>
            </div>
            <div style={{ display: 'flex', gap: '12px', padding: '8px 0', borderBottom: '1px solid #f3f4f6', fontSize: '13px' }}>
              <span style={{ color: '#6b7280', width: '80px', flexShrink: 0 }}>ログインID</span>
              <span style={{ fontWeight: 700, color: '#111827', fontFamily: MONO, wordBreak: 'break-all', userSelect: 'all' }}>{issued.loginId}</span>
            </div>

            <div style={{ fontSize: '11px', fontWeight: 700, color: '#6b7280', margin: '14px 0 6px' }}>パスワード</div>
            <div
              style={{
                display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap',
                background: '#f0fdf4', border: '2px solid #22c55e', borderRadius: '12px', padding: '14px',
              }}
            >
              <span
                style={{
                  flex: '1 0 auto', maxWidth: '100%', fontFamily: MONO, fontSize: '20px', fontWeight: 800,
                  letterSpacing: '0.04em', color: '#111827', wordBreak: 'break-all', userSelect: 'all',
                }}
              >
                {issued.password}
              </span>
              <button
                type="button"
                onClick={() => copy('password', issued.password)}
                style={{ ...primaryBtn, background: '#16a34a', padding: '8px 14px' }}
              >
                {copiedKey === 'password' ? 'コピーしました' : 'コピー'}
              </button>
            </div>

            <div
              style={{
                marginTop: '12px', padding: '10px 12px', background: '#fef3c7', border: '1px solid #fcd34d',
                borderRadius: '10px', fontSize: '12px', color: '#92400e', fontWeight: 700, lineHeight: 1.6,
              }}
            >
              この画面を閉じると、パスワードは二度と表示されません。本人に安全な方法で伝えてください。
            </div>

            <div style={{ marginTop: '12px', fontSize: '12px', color: '#6b7280' }}>
              ログイン画面
              <div style={{ fontFamily: MONO, fontSize: '13px', color: '#111827', fontWeight: 600, marginTop: '2px', wordBreak: 'break-all', userSelect: 'all' }}>
                {TEAM_LOGIN_URL}
              </div>
            </div>

            <button
              type="button"
              onClick={() => { setIssued(null); setCopiedKey(null) }}
              style={{
                width: '100%', marginTop: '18px', padding: '12px', borderRadius: '10px', border: '1.5px solid #e5e7eb',
                background: 'white', color: '#374151', fontWeight: 700, fontSize: '13px', cursor: 'pointer', fontFamily: 'inherit',
              }}
            >
              閉じる
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
