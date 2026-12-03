/**
 * チーム担当者（監督・管理栄養士）の認証と権限確認
 *
 * トークン形式: team.v1.{staffId}.{発行時刻ms}.{署名}
 * 署名 = HMAC-SHA256(鍵, "team.v1.{staffId}.{発行時刻ms}")
 * 鍵 = HMAC-SHA256(SUPABASE_SERVICE_ROLE_KEY, "spomeal-team-token-v1")
 *   → Cloudflare に新しい環境変数を足さずに済む。管理者トークン（ADMIN_PASSWORD で署名）とは別の鍵。
 *
 * 担当者の有効/停止と担当チームはトークンに入れず、リクエストのたびに DB から引き直す。
 * 止めたIDや外した担当は、次のリクエストから効く。
 */
import { hmacSign, timingSafeEqual } from './auth'

export type TeamEnv = { NEXT_PUBLIC_SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string }
export type TeamStaff = { id: string; loginId: string; displayName: string; role: 'coach' | 'dietitian' }
export type TeamRef = { id: string; name: string }
export type TeamAuthError = { ok: false; status: number; error: string }
export type TeamAuthResult = { ok: true; staff: TeamStaff; teams: TeamRef[] }

export const TEAM_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30日（管理者トークンと同じ）
const TOKEN_PREFIX = 'team.v1.'

// 紛らわしい文字（0/O, 1/I/L）を除いた文字表
export const TEAM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** URL に埋め込む id は必ずこれで確かめる（PostgREST のフィルタに条件を差し込ませない） */
export function isUuid(s: string | null | undefined): s is string {
  return typeof s === 'string' && UUID_RE.test(s)
}

export function sbHeaders(env: TeamEnv, extra: Record<string, string> = {}): Record<string, string> {
  return {
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    ...extra,
  }
}

async function signingKey(env: TeamEnv): Promise<string> {
  return hmacSign(env.SUPABASE_SERVICE_ROLE_KEY, 'spomeal-team-token-v1')
}

export async function createTeamToken(staffId: string, env: TeamEnv, now: number = Date.now()): Promise<string> {
  const payload = `${TOKEN_PREFIX}${staffId}.${now}`
  const signature = await hmacSign(await signingKey(env), payload)
  return `${payload}.${signature}`
}

/** 有効なトークンなら担当者の id を返す。形・期限・署名のどれかが違えば null */
export async function parseTeamToken(token: string, env: TeamEnv, now: number = Date.now()): Promise<string | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null
  const parts = token.split('.')
  if (parts.length !== 5) return null
  const [, , staffId, issuedStr, signature] = parts
  if (!isUuid(staffId) || !/^\d{1,16}$/.test(issuedStr)) return null
  const age = now - Number(issuedStr)
  if (age < 0 || age > TEAM_TOKEN_TTL_MS) return null
  const expected = await hmacSign(await signingKey(env), `${TOKEN_PREFIX}${staffId}.${issuedStr}`)
  return timingSafeEqual(signature, expected) ? staffId : null
}

/**
 * チーム担当者用 API の入口で必ず呼ぶ。
 * 管理者トークン（admin.）や会員のログイン（Supabase JWT）はここでは通さない。
 */
export async function verifyTeamStaff(request: Request, env: TeamEnv): Promise<TeamAuthResult | TeamAuthError> {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim()
  if (!token.startsWith(TOKEN_PREFIX)) {
    return { ok: false, status: 401, error: 'チームのログインが必要です' }
  }
  const staffId = await parseTeamToken(token, env)
  if (!staffId) {
    return { ok: false, status: 401, error: 'ログインの有効期限が切れました。もう一度ログインしてください' }
  }

  const base = env.NEXT_PUBLIC_SUPABASE_URL
  const staffRes = await fetch(
    `${base}/rest/v1/team_staff?id=eq.${staffId}&is_active=eq.true&select=id,login_id,display_name,role`,
    { headers: sbHeaders(env) }
  )
  if (!staffRes.ok) return { ok: false, status: 500, error: '担当者の情報を取得できませんでした' }
  const rows = (await staffRes.json()) as Array<{ id: string; login_id: string; display_name: string; role: TeamStaff['role'] }>
  const row = rows[0]
  if (!row) return { ok: false, status: 401, error: 'このIDは使えません。本部にお問い合わせください' }

  const teamsRes = await fetch(
    `${base}/rest/v1/team_staff_teams?staff_id=eq.${staffId}&select=team_id,teams!inner(id,name,is_active)&teams.is_active=eq.true`,
    { headers: sbHeaders(env) }
  )
  if (!teamsRes.ok) return { ok: false, status: 500, error: '担当チームを取得できませんでした' }
  const links = (await teamsRes.json()) as Array<{ teams: { id: string; name: string } | null }>
  const teams = links
    .filter((l) => l.teams)
    .map((l) => ({ id: l.teams!.id, name: l.teams!.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ja'))

  return {
    ok: true,
    staff: { id: row.id, loginId: row.login_id, displayName: row.display_name, role: row.role },
    teams,
  }
}

/** チームに参加していて、今アプリを使える選手なら true（DB 関数 team_member_visible） */
export async function isTeamMember(env: TeamEnv, teamId: string, userId: string): Promise<boolean> {
  if (!isUuid(teamId) || !isUuid(userId)) return false
  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/team_member_visible`, {
    method: 'POST',
    headers: sbHeaders(env, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ p_team_id: teamId, p_user_id: userId }),
  })
  if (!res.ok) return false
  return (await res.json()) === true
}

/** 偏りのないランダム文字列（棄却法） */
export function randomString(alphabet: string, length: number): string {
  const n = alphabet.length
  const limit = 256 - (256 % n)
  let out = ''
  while (out.length < length) {
    const buf = new Uint8Array(length * 2)
    crypto.getRandomValues(buf)
    for (const b of buf) {
      if (b >= limit) continue
      out += alphabet[b % n]
      if (out.length === length) break
    }
  }
  return out
}

/** 入力されたチームコードを正規化（大文字にし、文字表に無い文字＝空白・ハイフンなどを除く） */
export function normalizeTeamCode(input: string): string {
  return (input || '')
    .toUpperCase()
    .split('')
    .filter((c) => TEAM_CODE_ALPHABET.includes(c))
    .join('')
}
