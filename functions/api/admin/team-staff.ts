import { verifyAdmin, corsHeaders, handleOptions, authErrorResponse } from '../../_shared/auth'
import { isUuid, randomString, sbHeaders, PASSWORD_ALPHABET } from '../../_shared/team-auth'

type PagesFunction<Env = Record<string, unknown>> = (context: { request: Request; env: Env }) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
  ADMIN_EMAILS?: string
}

type StaffRow = {
  id: string
  login_id: string
  display_name: string
  role: 'coach' | 'dietitian'
  is_active: boolean
  created_at: string
  last_login_at: string | null
  team_staff_teams?: Array<{ team_id: string }>
}

// password_hash は絶対に select しない
const SELECT = 'id,login_id,display_name,role,is_active,created_at,last_login_at,team_staff_teams(team_id)'
const LOGIN_ID_RE = /^[a-z0-9_-]{4,32}$/
const ROLES = ['coach', 'dietitian']

function toStaff(r: StaffRow) {
  return {
    id: r.id,
    loginId: r.login_id,
    displayName: r.display_name,
    role: r.role,
    isActive: r.is_active,
    createdAt: r.created_at,
    lastLoginAt: r.last_login_at,
    teamIds: (r.team_staff_teams || []).map((t) => t.team_id),
  }
}

function parseTeamIds(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null
  return [...new Set(v.filter((x): x is string => isUuid(typeof x === 'string' ? x : null)))]
}

async function setAssignments(env: Env, staffId: string, teamIds: string[]): Promise<boolean> {
  const base = env.NEXT_PUBLIC_SUPABASE_URL
  const del = await fetch(`${base}/rest/v1/team_staff_teams?staff_id=eq.${staffId}`, {
    method: 'DELETE',
    headers: sbHeaders(env, { Prefer: 'return=minimal' }),
  })
  if (!del.ok) return false
  if (teamIds.length === 0) return true
  const ins = await fetch(`${base}/rest/v1/team_staff_teams`, {
    method: 'POST',
    headers: sbHeaders(env, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
    body: JSON.stringify(teamIds.map((teamId) => ({ staff_id: staffId, team_id: teamId }))),
  })
  return ins.ok
}

async function fetchStaff(env: Env, staffId: string): Promise<StaffRow | null> {
  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/team_staff?id=eq.${staffId}&select=${SELECT}`, {
    headers: sbHeaders(env),
  })
  if (!res.ok) return null
  return ((await res.json()) as StaffRow[])[0] || null
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

// GET /api/admin/team-staff → 全担当者（担当チームつき）
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdmin(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)
  const cors = corsHeaders(request)

  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/team_staff?select=${SELECT}&order=created_at.desc`, {
    headers: sbHeaders(env),
  })
  if (!res.ok) return new Response(JSON.stringify({ success: false, error: '担当者を取得できませんでした' }), { status: 500, headers: cors })
  const rows = (await res.json()) as StaffRow[]
  return new Response(JSON.stringify({ success: true, staff: rows.map(toStaff) }), { headers: cors })
}

// POST /api/admin/team-staff { loginId, displayName, role, teamIds } → 担当者のIDを発行
// パスワードは自動で作り、この応答でだけ返す（DB には bcrypt のハッシュだけが残る）
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdmin(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)
  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })

  const body = (await request.json().catch(() => ({}))) as { loginId?: unknown; displayName?: unknown; role?: unknown; teamIds?: unknown }
  const loginId = typeof body.loginId === 'string' ? body.loginId.trim().toLowerCase() : ''
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : ''
  const role = typeof body.role === 'string' ? body.role : ''
  const teamIds = parseTeamIds(body.teamIds ?? []) ?? []

  if (!LOGIN_ID_RE.test(loginId)) return json({ success: false, error: 'ログインIDは小文字の英数字と - _ で4〜32文字にしてください' }, 400)
  if (!displayName || displayName.length > 50) return json({ success: false, error: '表示名を1〜50文字で入力してください' }, 400)
  if (!ROLES.includes(role)) return json({ success: false, error: '役割を選んでください' }, 400)

  const password = randomString(PASSWORD_ALPHABET, 16)
  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/team_staff_create`, {
    method: 'POST',
    headers: sbHeaders(env, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ p_login_id: loginId, p_display_name: displayName, p_role: role, p_password: password }),
  })
  if (res.status === 409) return json({ success: false, error: 'このログインIDは使われています' }, 409)
  if (!res.ok) return json({ success: false, error: '担当者を作れませんでした' }, 500)
  const staffId = (await res.json()) as string

  if (!(await setAssignments(env, staffId, teamIds))) {
    return json({ success: false, error: '担当者は作りましたが、担当チームを設定できませんでした。一覧から設定し直してください' }, 500)
  }
  const row = await fetchStaff(env, staffId)
  if (!row) return json({ success: false, error: '担当者を作りましたが、表示できませんでした' }, 500)
  return json({ success: true, staff: toStaff(row), password })
}

// PATCH /api/admin/team-staff { id, displayName?, role?, isActive?, teamIds?, resetPassword? }
export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdmin(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)
  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })

  const body = (await request.json().catch(() => ({}))) as {
    id?: unknown; displayName?: unknown; role?: unknown; isActive?: unknown; teamIds?: unknown; resetPassword?: unknown
  }
  const id = typeof body.id === 'string' ? body.id : ''
  if (!isUuid(id)) return json({ success: false, error: '担当者を指定してください' }, 400)

  const update: Record<string, unknown> = {}
  if (body.displayName !== undefined) {
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : ''
    if (!displayName || displayName.length > 50) return json({ success: false, error: '表示名を1〜50文字で入力してください' }, 400)
    update.display_name = displayName
  }
  if (body.role !== undefined) {
    if (typeof body.role !== 'string' || !ROLES.includes(body.role)) return json({ success: false, error: '役割を選んでください' }, 400)
    update.role = body.role
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') return json({ success: false, error: 'isActive は true か false で指定してください' }, 400)
    update.is_active = body.isActive
  }
  const teamIds = body.teamIds !== undefined ? parseTeamIds(body.teamIds) : undefined
  if (teamIds === null) return json({ success: false, error: 'teamIds は配列で指定してください' }, 400)
  const resetPassword = body.resetPassword === true

  if (!(await fetchStaff(env, id))) return json({ success: false, error: '担当者が見つかりません' }, 404)

  const base = env.NEXT_PUBLIC_SUPABASE_URL
  if (Object.keys(update).length > 0) {
    const res = await fetch(`${base}/rest/v1/team_staff?id=eq.${id}`, {
      method: 'PATCH',
      headers: sbHeaders(env, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
      body: JSON.stringify(update),
    })
    if (!res.ok) return json({ success: false, error: '担当者を更新できませんでした' }, 500)
  }
  if (teamIds !== undefined && !(await setAssignments(env, id, teamIds))) {
    return json({ success: false, error: '担当チームを設定できませんでした' }, 500)
  }

  let password: string | undefined
  if (resetPassword) {
    password = randomString(PASSWORD_ALPHABET, 16)
    const res = await fetch(`${base}/rest/v1/rpc/team_staff_set_password`, {
      method: 'POST',
      headers: sbHeaders(env, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ p_staff_id: id, p_password: password }),
    })
    if (!res.ok) return json({ success: false, error: 'パスワードを再発行できませんでした' }, 500)
  }

  const row = await fetchStaff(env, id)
  if (!row) return json({ success: false, error: '担当者が見つかりません' }, 404)
  return json({ success: true, staff: toStaff(row), ...(password ? { password } : {}) })
}
