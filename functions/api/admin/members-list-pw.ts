import { corsHeaders, handleOptions } from '../../_shared/auth'

type PagesFunction<Env = Record<string, unknown>> = (context: {
  request: Request
  env: Env
}) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
  ADMIN_DANGER_PASSWORD?: string
}

const DEFAULT_DANGER_PASSWORD = '0323@'

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

/**
 * POST /api/admin/members-list-pw
 * body: { password: string }
 *
 * パスワード認証で全会員(auth.users + profiles)の一覧を返す。
 * 管理者ログイン不要、ターミナルから簡単に呼び出せる診断用。
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const cors = corsHeaders(request)

  let body: { password?: string }
  try {
    body = await request.json() as typeof body
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'JSON 解析失敗' }), { status: 400, headers: cors })
  }

  const expected = env.ADMIN_DANGER_PASSWORD || DEFAULT_DANGER_PASSWORD
  if (!body.password || !safeEqual(String(body.password), expected)) {
    return new Response(JSON.stringify({ ok: false, error: '追加パスワードが違います' }), { status: 401, headers: cors })
  }

  const supaHeaders = {
    'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
  }

  // auth.users 全件取得
  const authRes = await fetch(
    `${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users?page=1&per_page=1000`,
    { headers: supaHeaders }
  )
  const authData = await authRes.json() as { users?: Array<{ id: string; email?: string; created_at?: string; user_metadata?: { full_name?: string } }> }

  // profiles 全件取得（select 指定なしで列存在依存を排除）
  const profRes = await fetch(
    `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/profiles?limit=10000`,
    { headers: supaHeaders }
  )
  let profiles: Array<{
    id: string
    subscription_status?: string | null
    subscription_plan?: string | null
    is_free_account?: boolean | null
    free_coupon_code?: string | null
  }> = []
  let profDebug = ''
  if (profRes.ok) {
    profiles = await profRes.json() as typeof profiles
  } else {
    profDebug = await profRes.text()
  }

  // 突き合わせ
  const profMap = new Map(profiles.map(p => [p.id, p]))
  const list = (authData.users || []).map(u => {
    const p = profMap.get(u.id)
    return {
      id: u.id,
      email: u.email || '',
      name: u.user_metadata?.full_name || '',
      created_at: u.created_at || '',
      subscription_status: p?.subscription_status || null,
      subscription_plan: p?.subscription_plan || null,
      is_free_account: p?.is_free_account || false,
      free_coupon_code: p?.free_coupon_code || null,
    }
  }).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))

  // 集計
  const summary = {
    total: list.length,
    trialing: list.filter(m => m.subscription_status === 'trialing').length,
    active: list.filter(m => m.subscription_status === 'active' && !m.is_free_account).length,
    free_account: list.filter(m => m.is_free_account).length,
    past_due: list.filter(m => m.subscription_status === 'past_due').length,
    unsubscribed: list.filter(m => !m.subscription_status || m.subscription_status === '').length,
  }

  return new Response(JSON.stringify({
    ok: true,
    summary,
    members: list,
    debug: {
      profilesFetchStatus: profRes.status,
      profilesCount: profiles.length,
      profDebug: profDebug ? profDebug.slice(0, 500) : undefined,
      sampleProfile: profiles[0] ? Object.keys(profiles[0]) : [],
    },
  }, null, 2), {
    status: 200,
    headers: cors,
  })
}
