import { corsHeaders, handleOptions, authErrorResponse, verifyUser } from '../../../_shared/auth'
import { normalizeTeamCode, isUuid, sbHeaders } from '../../../_shared/team-auth'

type PagesFunction<Env = Record<string, unknown>> = (context: { request: Request; env: Env }) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

// POST /api/user/team/join { code } → ログイン中の会員が、チームコードでチームに参加する
// 同意文は画面側で表示し、本人がボタンを押した時だけ呼ばれる。参加済みでも成功を返す。
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyUser(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)

  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })
  const notFound = () => json({ success: false, error: 'チームコードが見つかりません' }, 404)

  const userId = auth.user.id
  if (!isUuid(userId)) return json({ success: false, error: '会員情報を確認できませんでした' }, 400)

  const body = (await request.json().catch(() => ({}))) as { code?: unknown }
  const code = normalizeTeamCode(typeof body.code === 'string' ? body.code : '')
  if (code.length !== 8) return notFound()

  const base = env.NEXT_PUBLIC_SUPABASE_URL
  const teamRes = await fetch(`${base}/rest/v1/teams?join_code=eq.${code}&is_active=eq.true&select=id,name&limit=1`, {
    headers: sbHeaders(env),
  })
  if (!teamRes.ok) return json({ success: false, error: 'チームを確認できませんでした' }, 500)
  const team = ((await teamRes.json()) as Array<{ id: string; name: string }>)[0]
  if (!team) return notFound()

  const ins = await fetch(`${base}/rest/v1/team_members`, {
    method: 'POST',
    headers: sbHeaders(env, { 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' }),
    body: JSON.stringify({ team_id: team.id, user_id: userId }),
  })
  if (!ins.ok) return json({ success: false, error: 'チームに参加できませんでした。時間をおいてもう一度お試しください' }, 500)

  return json({ success: true, team: { id: team.id, name: team.name } })
}
