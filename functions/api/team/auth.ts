import { corsHeaders, handleOptions, authErrorResponse } from '../../_shared/auth'
import { verifyTeamStaff, createTeamToken, sbHeaders } from '../../_shared/team-auth'

type PagesFunction<Env = Record<string, unknown>> = (context: { request: Request; env: Env }) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

// POST /api/team/auth { loginId, password } → チーム担当者（監督・管理栄養士）のログイン
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })

  const body = (await request.json().catch(() => ({}))) as { loginId?: unknown; password?: unknown }
  const loginId = typeof body.loginId === 'string' ? body.loginId.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const wrong = () => json({ success: false, error: 'ログインIDまたはパスワードが違います' }, 401)
  if (!loginId || !password || loginId.length > 64 || password.length > 200) return wrong()

  // パスワードの照合は Postgres（bcrypt）で行う。Functions の CPU 時間を使わないため。
  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/team_staff_verify`, {
    method: 'POST',
    headers: sbHeaders(env, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ p_login_id: loginId, p_password: password }),
  })
  if (!res.ok) return json({ success: false, error: 'ログインに失敗しました。時間をおいてもう一度お試しください' }, 500)
  const rows = (await res.json()) as Array<{ staff_id?: string }>
  if (!rows[0]?.staff_id) return wrong()

  const token = await createTeamToken(rows[0].staff_id, env)
  // 担当者と担当チームは、ふだんのトークン確認と同じ関数で取る（停止・担当外しの判定を1か所にまとめる）
  const auth = await verifyTeamStaff(new Request(request.url, { headers: { Authorization: `Bearer ${token}` } }), env)
  if (!auth.ok) return authErrorResponse(auth, request)

  return json({
    success: true,
    token,
    staff: { id: auth.staff.id, displayName: auth.staff.displayName, role: auth.staff.role },
    teams: auth.teams,
  })
}

// GET /api/team/auth → ログイン中の担当者と担当チーム
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyTeamStaff(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)
  return new Response(JSON.stringify({
    success: true,
    staff: { id: auth.staff.id, displayName: auth.staff.displayName, role: auth.staff.role },
    teams: auth.teams,
  }), { headers: corsHeaders(request) })
}
