import { corsHeaders, handleOptions, authErrorResponse, verifyUser } from '../../../_shared/auth'
import { isUuid, sbHeaders } from '../../../_shared/team-auth'

type PagesFunction<Env = Record<string, unknown>> = (context: { request: Request; env: Env }) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

// GET /api/user/team → ログイン中の会員が参加しているチーム（停止中のチームは出さない）
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyUser(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)

  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })
  const userId = auth.user.id
  if (!isUuid(userId)) return json({ success: false, error: '会員情報を確認できませんでした' }, 400)

  const res = await fetch(
    `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/team_members?user_id=eq.${userId}&select=joined_at,teams!inner(id,name,is_active)&teams.is_active=eq.true&order=joined_at.asc`,
    { headers: sbHeaders(env) }
  )
  if (!res.ok) return json({ success: false, error: 'チームを取得できませんでした' }, 500)
  const rows = (await res.json()) as Array<{ joined_at: string; teams: { id: string; name: string } | null }>

  return json({
    success: true,
    teams: rows.filter((r) => r.teams).map((r) => ({ id: r.teams!.id, name: r.teams!.name, joinedAt: r.joined_at })),
  })
}

// DELETE /api/user/team?teamId= → チームから抜ける（本人の行だけを消す）
export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyUser(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)

  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })
  const userId = auth.user.id
  const teamId = new URL(request.url).searchParams.get('teamId')
  if (!isUuid(userId) || !isUuid(teamId)) return json({ success: false, error: 'チームを指定してください' }, 400)

  const res = await fetch(
    `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/team_members?team_id=eq.${teamId}&user_id=eq.${userId}`,
    { method: 'DELETE', headers: sbHeaders(env, { Prefer: 'return=minimal' }) }
  )
  if (!res.ok) return json({ success: false, error: 'チームから抜けられませんでした。時間をおいてもう一度お試しください' }, 500)

  return json({ success: true })
}
