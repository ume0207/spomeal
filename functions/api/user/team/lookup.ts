import { corsHeaders, handleOptions } from '../../../_shared/auth'
import { normalizeTeamCode, sbHeaders } from '../../../_shared/team-auth'

type PagesFunction<Env = Record<string, unknown>> = (context: { request: Request; env: Env }) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

// GET /api/user/team/lookup?code= → チームコードからチーム名を返す（同意画面の表示用）
// 登録前にも使うのでログイン不要。返すのはチーム名だけ。
// コードは31種類の文字×8桁なので、当て推量では見つからない。
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })
  const notFound = () => json({ success: false, error: 'チームコードが見つかりません' }, 404)

  const code = normalizeTeamCode(new URL(request.url).searchParams.get('code') || '')
  if (code.length !== 8) return notFound()

  const res = await fetch(
    `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/teams?join_code=eq.${code}&is_active=eq.true&select=id,name&limit=1`,
    { headers: sbHeaders(env) }
  )
  if (!res.ok) return json({ success: false, error: 'チームを確認できませんでした' }, 500)
  const rows = (await res.json()) as Array<{ id: string; name: string }>
  if (!rows[0]) return notFound()

  return json({ success: true, team: { id: rows[0].id, name: rows[0].name } })
}
