import { corsHeaders, handleOptions, authErrorResponse } from '../../_shared/auth'
import { verifyTeamStaff, isTeamMember, isUuid, sbHeaders } from '../../_shared/team-auth'

type PagesFunction<Env = Record<string, unknown>> = (context: { request: Request; env: Env }) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

// GET /api/team/member-data?teamId=&id= → 選手のページ（食事・体組成・目標）
// 担当チームで、かつその選手がチームに参加していて今アプリを使える時だけ返す。
// それ以外は 404 にして、選手がいるかどうかも分からないようにする。
// 名前・ふりがな以外の個人情報（メール・電話番号・住所など）は返さない。
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyTeamStaff(request, env)
  if (!auth.ok) return authErrorResponse(auth, request)

  const cors = corsHeaders(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors })
  const notFound = () => json({ success: false, error: '表示できる選手ではありません' }, 404)

  const url = new URL(request.url)
  const teamId = url.searchParams.get('teamId')
  const userId = url.searchParams.get('id')
  if (!isUuid(teamId) || !isUuid(userId)) return notFound()
  if (!auth.teams.some((t) => t.id === teamId)) return notFound()
  if (!(await isTeamMember(env, teamId, userId))) return notFound()

  const base = env.NEXT_PUBLIC_SUPABASE_URL
  const init = { headers: sbHeaders(env) }
  try {
    // 並び順・件数は /api/admin/member-data と同じ（食事は最新90件、体組成は最新30件）
    const [userRes, mealRes, bodyRes, goalRes] = await Promise.all([
      fetch(`${base}/auth/v1/admin/users/${userId}`, init),
      fetch(`${base}/rest/v1/meal_records?user_id=eq.${userId}&select=id,meal_type,meal_date,created_at,items,calories_kcal,protein_g,fat_g,carbs_g,photo_url,advice&order=meal_date.desc,created_at.desc&limit=90`, init),
      fetch(`${base}/rest/v1/body_records?user_id=eq.${userId}&select=date,weight,body_fat,muscle,bmi&order=date.desc&limit=30`, init),
      fetch(`${base}/rest/v1/user_goals?user_id=eq.${userId}&limit=1`, init),
    ])
    if (!userRes.ok) return notFound()

    const user = (await userRes.json()) as { user_metadata?: Record<string, unknown> }
    const meta = user.user_metadata || {}
    const str = (v: unknown) => (typeof v === 'string' ? v : '')

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mealRows: any[] = mealRes.ok ? await mealRes.json() : []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bodyRows: any[] = bodyRes.ok ? await bodyRes.json() : []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const goalRows: any[] = goalRes.ok ? await goalRes.json() : []

    const meals = mealRows.map((r) => ({
      id: r.id,
      mealType: r.meal_type,
      date: r.meal_date,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      items: (Array.isArray(r.items) ? r.items : []).map((i: any) => ({
        name: i.foodName || i.name || '',
        amount: i.amount || '',
        kcal: i.caloriesKcal ?? i.kcal ?? 0,
        protein: i.proteinG ?? i.protein ?? 0,
        fat: i.fatG ?? i.fat ?? 0,
        carbs: i.carbsG ?? i.carbs ?? 0,
      })),
      totalKcal: r.calories_kcal ?? 0,
      totalProtein: r.protein_g ?? 0,
      totalFat: r.fat_g ?? 0,
      totalCarbs: r.carbs_g ?? 0,
      photoUrl: r.photo_url || null,
      advice: r.advice || null,
    }))

    const body = bodyRows.map((r) => ({
      date: r.date, weight: r.weight, bodyFat: r.body_fat, muscle: r.muscle, bmi: r.bmi,
    }))

    const g = goalRows[0]
    const goal = g ? {
      cal: g.cal, protein: g.protein, fat: g.fat, carbs: g.carbs,
      targetWeight: g.target_weight, height: g.height,
      activityLevel: g.activity_level, goalType: g.goal_type,
    } : null

    return json({
      success: true,
      member: {
        id: userId,
        name: str(meta.full_name) || str(meta.display_name) || '（名前未設定）',
        furigana: str(meta.furigana),
      },
      meals,
      body,
      goal,
    })
  } catch {
    return json({ success: false, error: '選手のデータを取得できませんでした' }, 500)
  }
}
