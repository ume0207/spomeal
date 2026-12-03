import { corsHeaders, handleOptions, authErrorResponse } from '../../_shared/auth'
import { verifyTeamStaff, isTeamMember, isUuid, sbHeaders } from '../../_shared/team-auth'

type PagesFunction<Env = Record<string, unknown>> = (context: { request: Request; env: Env }) => Promise<Response> | Response

interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
}

export const onRequestOptions: PagesFunction = async ({ request }) => handleOptions(request)

// 日本時間の今日（YYYY-MM-DD）
function todayJst(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

// GET /api/team/member-data?teamId=&id=&date= → 選手のページ（1日分の食事・体組成・目標）
// date（YYYY-MM-DD）を省くと、最後に食事を記録した日（記録が無ければ今日）を返す。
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
  const dateParam = url.searchParams.get('date')
  if (!isUuid(teamId) || !isUuid(userId)) return notFound()
  if (dateParam !== null && !isValidDate(dateParam)) {
    return json({ success: false, error: '日付の形が正しくありません' }, 400)
  }
  if (!auth.teams.some((t) => t.id === teamId)) return notFound()
  if (!(await isTeamMember(env, teamId, userId))) return notFound()

  const base = env.NEXT_PUBLIC_SUPABASE_URL
  const init = { headers: sbHeaders(env) }
  try {
    // 最後に食事を記録した日（日付を指定しない時は、その日を表示する）
    const latestRes = await fetch(
      `${base}/rest/v1/meal_records?user_id=eq.${userId}&select=meal_date&order=meal_date.desc&limit=1`, init
    )
    const latestRows = (latestRes.ok ? await latestRes.json() : []) as Array<{ meal_date: string }>
    const latestMealDate = latestRows[0]?.meal_date ?? null
    const date = dateParam ?? latestMealDate ?? todayJst()

    // 食事は指定した1日分を記録した順に。体組成は最新30件（/api/admin/member-data と同じ）
    const [userRes, mealRes, bodyRes, goalRes] = await Promise.all([
      fetch(`${base}/auth/v1/admin/users/${userId}`, init),
      fetch(`${base}/rest/v1/meal_records?user_id=eq.${userId}&meal_date=eq.${date}&select=id,meal_type,meal_date,created_at,items,calories_kcal,protein_g,fat_g,carbs_g,photo_url,advice&order=created_at.asc&limit=50`, init),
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
      date,
      latestMealDate,
      meals,
      body,
      goal,
    })
  } catch {
    return json({ success: false, error: '選手のデータを取得できませんでした' }, 500)
  }
}
