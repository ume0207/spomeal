import { corsHeaders, handleOptions, authErrorResponse } from '../../_shared/auth'
import { verifyTeamStaff, isUuid, sbHeaders } from '../../_shared/team-auth'

type PagesFunction<Env = Record<string, unknown>> = (context: { request: Request; env: Env }) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

// GET /api/team/members?teamId= → 担当チームの選手一覧（今アプリを使える選手だけ）
// メール・電話番号・住所などは返さない。
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyTeamStaff(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)

  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })

  const teamId = new URL(request.url).searchParams.get('teamId')
  const team = isUuid(teamId) ? auth.teams.find((t) => t.id === teamId) : undefined
  if (!team) return json({ success: false, error: 'このチームを見る権限がありません' }, 403)

  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/team_member_summary`, {
    method: 'POST',
    headers: sbHeaders(env, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ p_team_id: team.id }),
  })
  if (!res.ok) return json({ success: false, error: '選手の一覧を取得できませんでした' }, 500)

  const rows = (await res.json()) as Array<{
    member_id: string
    full_name: string
    furigana: string
    joined_at: string
    last_meal_date: string | null
    last_body_date: string | null
  }>

  return json({
    success: true,
    team,
    members: rows.map((r) => ({
      id: r.member_id,
      name: r.full_name || '（名前未設定）',
      furigana: r.furigana || '',
      lastMealDate: r.last_meal_date,
      lastBodyDate: r.last_body_date,
      joinedAt: r.joined_at,
    })),
  })
}
