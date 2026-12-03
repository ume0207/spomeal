import { verifyAdmin, corsHeaders, handleOptions, authErrorResponse } from '../../_shared/auth'
import { isUuid, randomString, sbHeaders, TEAM_CODE_ALPHABET } from '../../_shared/team-auth'

type PagesFunction<Env = Record<string, unknown>> = (context: { request: Request; env: Env }) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
  ADMIN_EMAILS?: string
}

type TeamRow = {
  id: string
  name: string
  join_code: string
  is_active: boolean
  created_at: string
  team_members?: Array<{ count: number }>
  team_staff_teams?: Array<{ count: number }>
}

const SELECT = 'id,name,join_code,is_active,created_at,team_members(count),team_staff_teams(count)'

function toTeam(r: TeamRow) {
  return {
    id: r.id,
    name: r.name,
    joinCode: r.join_code,
    isActive: r.is_active,
    createdAt: r.created_at,
    memberCount: r.team_members?.[0]?.count ?? 0,
    staffCount: r.team_staff_teams?.[0]?.count ?? 0,
  }
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

// GET /api/admin/teams → 全チーム（選手数・担当者数つき）
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdmin(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)
  const cors = corsHeaders(request)

  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/teams?select=${SELECT}&order=created_at.desc`, {
    headers: sbHeaders(env),
  })
  if (!res.ok) return new Response(JSON.stringify({ success: false, error: 'チームを取得できませんでした' }), { status: 500, headers: cors })
  const rows = (await res.json()) as TeamRow[]
  return new Response(JSON.stringify({ success: true, teams: rows.map(toTeam) }), { headers: cors })
}

// POST /api/admin/teams { name } → チームを作る（チームコードは自動で作る）
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdmin(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)
  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })

  const body = (await request.json().catch(() => ({}))) as { name?: unknown }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 100) return json({ success: false, error: 'チーム名を1〜100文字で入力してください' }, 400)

  // コードが既存と重なったら作り直す（最大5回）
  for (let i = 0; i < 5; i++) {
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/teams?select=${SELECT}`, {
      method: 'POST',
      headers: sbHeaders(env, { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
      body: JSON.stringify({ name, join_code: randomString(TEAM_CODE_ALPHABET, 8) }),
    })
    if (res.status === 409) continue
    if (!res.ok) return json({ success: false, error: 'チームを作れませんでした' }, 500)
    const rows = (await res.json()) as TeamRow[]
    return json({ success: true, team: toTeam(rows[0]) })
  }
  return json({ success: false, error: 'チームコードを作れませんでした。もう一度お試しください' }, 500)
}

// PATCH /api/admin/teams { id, name?, isActive?, regenerateCode? } → 名前変更・有効/無効・コードの作り直し
export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdmin(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)
  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })

  const body = (await request.json().catch(() => ({}))) as { id?: unknown; name?: unknown; isActive?: unknown; regenerateCode?: unknown }
  const id = typeof body.id === 'string' ? body.id : ''
  if (!isUuid(id)) return json({ success: false, error: 'チームを指定してください' }, 400)

  const update: Record<string, unknown> = {}
  if (body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name || name.length > 100) return json({ success: false, error: 'チーム名を1〜100文字で入力してください' }, 400)
    update.name = name
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') return json({ success: false, error: 'isActive は true か false で指定してください' }, 400)
    update.is_active = body.isActive
  }
  const regenerate = body.regenerateCode === true
  if (!regenerate && Object.keys(update).length === 0) return json({ success: false, error: '変更する項目がありません' }, 400)

  for (let i = 0; i < 5; i++) {
    const payload = regenerate ? { ...update, join_code: randomString(TEAM_CODE_ALPHABET, 8) } : update
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/teams?id=eq.${id}&select=${SELECT}`, {
      method: 'PATCH',
      headers: sbHeaders(env, { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
      body: JSON.stringify(payload),
    })
    if (res.status === 409 && regenerate) continue
    if (!res.ok) return json({ success: false, error: 'チームを更新できませんでした' }, 500)
    const rows = (await res.json()) as TeamRow[]
    if (!rows[0]) return json({ success: false, error: 'チームが見つかりません' }, 404)
    return json({ success: true, team: toTeam(rows[0]) })
  }
  return json({ success: false, error: 'チームコードを作れませんでした。もう一度お試しください' }, 500)
}
