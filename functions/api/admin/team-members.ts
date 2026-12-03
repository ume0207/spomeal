import { verifyAdmin, corsHeaders, handleOptions, authErrorResponse } from '../../_shared/auth'
import { isUuid, sbHeaders } from '../../_shared/team-auth'

type PagesFunction<Env = Record<string, unknown>> = (context: { request: Request; env: Env }) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
  ADMIN_EMAILS?: string
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

// GET /api/admin/team-members?teamId= → チームに参加している選手（本部用なので支払い状態に関係なく全員）
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdmin(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)
  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })

  const teamId = new URL(request.url).searchParams.get('teamId')
  if (!isUuid(teamId)) return json({ success: false, error: 'チームを指定してください' }, 400)

  const base = env.NEXT_PUBLIC_SUPABASE_URL
  const [memRes, usersRes] = await Promise.all([
    fetch(`${base}/rest/v1/team_members?team_id=eq.${teamId}&select=user_id,joined_at&order=joined_at.desc`, { headers: sbHeaders(env) }),
    fetch(`${base}/auth/v1/admin/users?page=1&per_page=1000`, { headers: sbHeaders(env) }),
  ])
  if (!memRes.ok || !usersRes.ok) return json({ success: false, error: '選手を取得できませんでした' }, 500)

  const rows = (await memRes.json()) as Array<{ user_id: string; joined_at: string }>
  const usersData = (await usersRes.json()) as { users?: Array<{ id: string; email?: string; user_metadata?: { full_name?: string } }> }
  const byId = new Map((usersData.users || []).map((u) => [u.id, u]))

  return json({
    success: true,
    members: rows.map((r) => {
      const u = byId.get(r.user_id)
      return {
        userId: r.user_id,
        name: u?.user_metadata?.full_name || u?.email || '（不明）',
        email: u?.email || '',
        joinedAt: r.joined_at,
      }
    }),
  })
}

// DELETE /api/admin/team-members?teamId=&userId= → 選手をチームから外す
export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdmin(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)
  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })

  const url = new URL(request.url)
  const teamId = url.searchParams.get('teamId')
  const userId = url.searchParams.get('userId')
  if (!isUuid(teamId) || !isUuid(userId)) return json({ success: false, error: 'チームと選手を指定してください' }, 400)

  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/team_members?team_id=eq.${teamId}&user_id=eq.${userId}`, {
    method: 'DELETE',
    headers: sbHeaders(env, { Prefer: 'return=minimal' }),
  })
  if (!res.ok) return json({ success: false, error: 'チームから外せませんでした' }, 500)
  return json({ success: true })
}
