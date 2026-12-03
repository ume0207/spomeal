'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { teamFetch } from '@/lib/team-api'

// ===== GET /api/team/member-data の応答 =====
interface MealItem {
  name?: string | null
  amount?: string | number | null
  kcal?: number | null
  protein?: number | null
  fat?: number | null
  carbs?: number | null
}

interface Meal {
  id?: string
  mealType?: string | null
  date?: string | null
  items?: MealItem[] | null
  totalKcal?: number | null
  totalProtein?: number | null
  totalFat?: number | null
  totalCarbs?: number | null
  photoUrl?: string | null
  advice?: string | null
}

interface BodyRecord {
  date?: string | null
  weight?: number | null
  bodyFat?: number | null
  muscle?: number | null
  bmi?: number | null
}

interface Goal {
  cal?: number | null
  protein?: number | null
  fat?: number | null
  carbs?: number | null
  targetWeight?: number | null
  height?: number | null
  activityLevel?: string | null
  goalType?: string | null
}

interface MemberData {
  member: { id: string; name: string; furigana: string }
  meals: Meal[]
  body: BodyRecord[]
  goal: Goal | null
}

type LoadState =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error'; error: string }
  | { status: 'ok'; data: MemberData }

type Tab = 'meals' | 'body' | 'goal'

const TABS: { key: Tab; label: string; color: string }[] = [
  { key: 'meals', label: '食事', color: '#16a34a' },
  { key: 'body', label: '体組成', color: '#dc2626' },
  { key: 'goal', label: '目標', color: '#f59e0b' },
]

const MEAL_TYPE_STYLE: Record<string, { color: string; bg: string; icon: string }> = {
  '朝食': { color: '#f59e0b', bg: '#fffbeb', icon: '🌅' },
  '昼食': { color: '#f97316', bg: '#fff7ed', icon: '☀️' },
  '夕食': { color: '#6366f1', bg: '#eef2ff', icon: '🌙' },
  '間食': { color: '#ec4899', bg: '#fdf2f8', icon: '🍪' },
}
const DEFAULT_MEAL_STYLE = { color: '#16a34a', bg: '#f0fdf4', icon: '🍽' }

// 会員アプリの目標設定（app/(app)/meal/page.tsx）と同じ言葉
const ACTIVITY_LABELS: Record<string, string> = {
  sedentary: 'ほぼ座り仕事',
  light: '軽い運動（週1〜2回）',
  moderate: '中程度（週3〜5回）',
  active: '活発（週6〜7回）',
  very_active: '非常に活発（1日2回以上）',
}
const GOAL_TYPE_LABELS: Record<string, string> = {
  lose_weight: '体重を減らす',
  maintain: '体重を維持する',
  gain_muscle: '筋肉をつける',
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

const cardStyle: React.CSSProperties = {
  background: 'white', borderRadius: '16px', border: '1px solid #e5e7eb',
  boxShadow: '0 1px 6px rgba(0,0,0,0.06)',
}

const messageStyle: React.CSSProperties = {
  ...cardStyle, padding: '36px 20px', textAlign: 'center',
  fontSize: '14px', color: '#6b7280', lineHeight: 1.7,
}

const thStyle: React.CSSProperties = {
  padding: '10px 6px', textAlign: 'right', fontSize: '11px', fontWeight: 700,
  color: '#6b7280', whiteSpace: 'nowrap', borderBottom: '1px solid #e5e7eb',
}
const tdStyle: React.CSSProperties = {
  padding: '11px 6px', textAlign: 'right', whiteSpace: 'nowrap',
  color: '#111827', fontWeight: 700, fontVariantNumeric: 'tabular-nums',
}
const unitStyle: React.CSSProperties = { display: 'block', fontSize: '10px', fontWeight: 500, color: '#9ca3af' }

// 数値でない値（null・空文字など）は null
function toNum(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

// 体組成・目標の表示用。未入力（null や 0）は「-」、小数は1桁まで
function fmtMetric(v: unknown): string {
  const n = toNum(v)
  if (n === null || n <= 0) return '-'
  return String(Math.round(n * 10) / 10)
}

function fmtKcal(v: unknown): string {
  return String(Math.round(toNum(v) ?? 0))
}

function fmtGram(v: unknown): string {
  return (toNum(v) ?? 0).toFixed(1)
}

// '2026-12-01' → '2026年12月1日（火）'
function formatDay(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date)
  if (!m) return date || '日付なし'
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
  return `${y}年${mo}月${d}日（${WEEKDAYS[new Date(y, mo - 1, d).getDay()]}）`
}

// '2026-12-01' → '2026/12/01'
function formatShortDate(date: string | null | undefined): string {
  return date ? date.slice(0, 10).replace(/-/g, '/') : '-'
}

// 写真は data URL（data:image/...）で保存されている。それ以外の値は読み込まない
function photoSrc(url: string | null | undefined): string | null {
  return typeof url === 'string' && url.startsWith('data:image/') ? url : null
}

function labelOf(labels: Record<string, string>, value: string | null | undefined): string {
  return value ? labels[value] || value : '-'
}

// 日付ごとにまとめ、新しい日付から並べる（同じ日の中は API の順＝記録の新しい順）
function groupByDate(meals: Meal[]): { date: string; entries: { key: string; meal: Meal }[] }[] {
  const groups = new Map<string, { key: string; meal: Meal }[]>()
  meals.forEach((meal, i) => {
    const date = meal.date || ''
    const entry = { key: meal.id || `meal-${i}`, meal }
    const list = groups.get(date)
    if (list) list.push(entry)
    else groups.set(date, [entry])
  })
  return Array.from(groups, ([date, entries]) => ({ date, entries }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

function MealCard({ meal, open, onToggle }: { meal: Meal; open: boolean; onToggle: () => void }) {
  const label = meal.mealType || '食事'
  const mt = MEAL_TYPE_STYLE[label] || DEFAULT_MEAL_STYLE
  const items = meal.items || []
  const names = items.map((i) => i.name).filter(Boolean).join('、')
  const photo = photoSrc(meal.photoUrl)

  return (
    <div style={{
      background: 'white', borderRadius: '14px', border: '1px solid #e5e7eb',
      overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
    }}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: '12px',
          padding: '12px 14px', minHeight: '68px', textAlign: 'left',
          fontFamily: 'inherit', color: 'inherit',
        }}
      >
        {photo ? (
          <img src={photo} alt="" style={{ width: '44px', height: '44px', borderRadius: '10px', objectFit: 'cover', flexShrink: 0 }} />
        ) : (
          <span style={{
            width: '44px', height: '44px', borderRadius: '10px', background: mt.bg, flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px',
          }}>
            {mt.icon}
          </span>
        )}
        <span style={{ display: 'block', flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontWeight: 800, fontSize: '14px', color: mt.color }}>{label}</span>
          <span style={{
            display: 'block', fontSize: '12px', color: names ? '#6b7280' : '#9ca3af',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {names || '品目なし'}
          </span>
        </span>
        <span style={{ flexShrink: 0, textAlign: 'right', whiteSpace: 'nowrap' }}>
          <span style={{ fontSize: '16px', fontWeight: 800, color: '#111827' }}>{fmtKcal(meal.totalKcal)}</span>
          <span style={{ fontSize: '10px', color: '#9ca3af' }}> kcal</span>
        </span>
        <span aria-hidden="true" style={{
          color: '#9ca3af', fontSize: '12px', flexShrink: 0,
          transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none',
        }}>
          ▼
        </span>
      </button>

      {open && (
        <div style={{ padding: '0 14px 14px', borderTop: '1px solid #f3f4f6' }}>
          {photo && (
            <img
              src={photo}
              alt={`${label}の写真`}
              style={{ display: 'block', maxWidth: '100%', height: 'auto', borderRadius: '10px', marginTop: '12px' }}
            />
          )}

          {/* PFC */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '12px 0' }}>
            {[
              { label: 'タンパク質', value: meal.totalProtein, color: '#ef4444', bg: '#fef2f2' },
              { label: '脂質', value: meal.totalFat, color: '#f59e0b', bg: '#fffbeb' },
              { label: '炭水化物', value: meal.totalCarbs, color: '#3b82f6', bg: '#eff6ff' },
            ].map((p) => (
              <div key={p.label} style={{ textAlign: 'center', background: p.bg, borderRadius: '8px', padding: '8px 4px' }}>
                <div style={{ fontSize: '15px', fontWeight: 800, color: p.color }}>{fmtGram(p.value)}g</div>
                <div style={{ fontSize: '10px', color: '#6b7280' }}>{p.label}</div>
              </div>
            ))}
          </div>

          {/* 品目 */}
          {items.length > 0 && (
            <div style={{ fontSize: '13px', color: '#4b5563' }}>
              {items.map((item, idx) => (
                <div key={idx} style={{
                  display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '6px 0',
                  borderTop: idx > 0 ? '1px solid #f3f4f6' : 'none',
                }}>
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                    {item.name || '名前なし'}
                    {item.amount ? <span style={{ color: '#9ca3af' }}>（{item.amount}）</span> : null}
                  </span>
                  <span style={{ color: '#9ca3af', flexShrink: 0 }}>{fmtKcal(item.kcal)} kcal</span>
                </div>
              ))}
            </div>
          )}

          {/* AIアドバイス */}
          {meal.advice && (
            <div style={{
              marginTop: '10px', background: '#f0fdf4', borderRadius: '10px',
              padding: '10px 12px', border: '1px solid #bbf7d0',
            }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#16a34a', marginBottom: '4px' }}>AIアドバイス</div>
              <p style={{ fontSize: '13px', color: '#374151', margin: 0, lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
                {meal.advice}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function GoalStat({ label, value, unit, color, bg, small }: {
  label: string; value: string; unit: string; color: string; bg: string; small?: boolean
}) {
  return (
    <div style={{ background: bg, borderRadius: '12px', padding: small ? '12px 6px' : '14px 8px', textAlign: 'center' }}>
      <div style={{ fontSize: '11px', color: '#6b7280', marginBottom: '4px' }}>{label}</div>
      <div style={{ fontSize: small ? '18px' : '22px', fontWeight: 900, color }}>
        {value}
        {value !== '-' && <span style={{ fontSize: '11px', fontWeight: 500, color: '#9ca3af' }}> {unit}</span>}
      </div>
    </div>
  )
}

function MemberContent() {
  const searchParams = useSearchParams()
  const teamId = searchParams.get('teamId') || ''
  const memberId = searchParams.get('id') || ''

  // 読み込んだ結果は、どの選手のものかと一緒に持つ（別の選手の記録を一瞬でも出さないため）
  const [result, setResult] = useState<{ teamId: string; memberId: string; state: LoadState } | null>(null)
  const [tab, setTab] = useState<Tab>('meals')
  const [expanded, setExpanded] = useState<string | null>(null)

  useEffect(() => {
    if (!teamId || !memberId) return
    let cancelled = false
    const load = async () => {
      let state: LoadState
      try {
        const res = await teamFetch(
          `/api/team/member-data?teamId=${encodeURIComponent(teamId)}&id=${encodeURIComponent(memberId)}`
        )
        if (res.status === 401) return // teamFetch がログイン画面へ移す
        if (res.status === 404) {
          state = { status: 'notFound' }
        } else {
          const data = await res.json().catch(() => null) as ({ success?: boolean; error?: string } & Partial<MemberData>) | null
          state = res.ok && data?.success && data.member
            ? { status: 'ok', data: { member: data.member, meals: data.meals ?? [], body: data.body ?? [], goal: data.goal ?? null } }
            : { status: 'error', error: data?.error || '選手の記録を読み込めませんでした' }
        }
      } catch {
        state = { status: 'error', error: '通信エラーが発生しました。電波の良い所でもう一度お試しください' }
      }
      if (!cancelled) setResult({ teamId, memberId, state })
    }
    load()
    return () => { cancelled = true }
  }, [teamId, memberId])

  const state: LoadState = !teamId || !memberId
    ? { status: 'notFound' }
    : result && result.teamId === teamId && result.memberId === memberId
      ? result.state
      : { status: 'loading' }

  const backLink = (
    <Link
      href="/team/"
      style={{
        display: 'inline-flex', alignItems: 'center', minHeight: '40px', marginBottom: '8px',
        color: '#6b7280', fontSize: '14px', fontWeight: 700, textDecoration: 'none',
      }}
    >
      ← 選手一覧に戻る
    </Link>
  )

  if (state.status !== 'ok') {
    return (
      <div>
        {backLink}
        {state.status === 'loading' && <div style={messageStyle}>読み込み中...</div>}
        {state.status === 'notFound' && (
          <div style={{ ...messageStyle, color: '#374151', fontWeight: 700 }}>表示できる選手ではありません</div>
        )}
        {state.status === 'error' && (
          <div style={{ ...messageStyle, color: '#dc2626', fontWeight: 600 }}>{state.error}</div>
        )}
      </div>
    )
  }

  const { member, meals, body, goal } = state.data
  const mealGroups = groupByDate(meals)

  return (
    <div>
      {backLink}

      {/* 選手 */}
      <div style={{ ...cardStyle, padding: '16px 18px', marginBottom: '14px' }}>
        <h1 style={{ margin: 0, fontSize: '21px', fontWeight: 900, color: '#111827', overflowWrap: 'anywhere' }}>
          {member.name}
        </h1>
        {member.furigana && (
          <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#9ca3af' }}>{member.furigana}</p>
        )}
      </div>

      {/* タブ（見るだけ） */}
      <div style={{ display: 'flex', gap: '4px', background: '#e5e7eb', borderRadius: '12px', padding: '4px', marginBottom: '16px' }}>
        {TABS.map((t) => {
          const active = tab === t.key
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              aria-pressed={active}
              style={{
                flex: 1, minHeight: '44px', borderRadius: '10px', fontFamily: 'inherit', fontSize: '14px',
                background: active ? 'white' : 'transparent',
                color: active ? t.color : '#6b7280',
                fontWeight: active ? 800 : 600,
                boxShadow: active ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
              }}
            >
              {t.label}
            </button>
          )
        })}
      </div>

      {/* ===== 食事 ===== */}
      {tab === 'meals' && (
        meals.length === 0 ? (
          <div style={messageStyle}>食事の記録はまだありません</div>
        ) : (
          mealGroups.map((g) => (
            <section key={g.date || 'none'} style={{ marginBottom: '18px' }}>
              <h2 style={{ margin: '0 4px 8px', fontSize: '13px', fontWeight: 800, color: '#374151' }}>
                {g.date ? formatDay(g.date) : '日付なし'}
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {g.entries.map(({ key, meal }) => (
                  <MealCard
                    key={key}
                    meal={meal}
                    open={expanded === key}
                    onToggle={() => setExpanded(expanded === key ? null : key)}
                  />
                ))}
              </div>
            </section>
          ))
        )
      )}

      {/* ===== 体組成 ===== */}
      {tab === 'body' && (
        body.length === 0 ? (
          <div style={messageStyle}>体組成の記録はまだありません</div>
        ) : (
          <div style={{ ...cardStyle, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto', padding: '2px 8px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                <thead>
                  <tr>
                    <th style={{ ...thStyle, textAlign: 'left' }}>日付</th>
                    <th style={thStyle}>体重<span style={unitStyle}>kg</span></th>
                    <th style={thStyle}>体脂肪率<span style={unitStyle}>%</span></th>
                    <th style={thStyle}>筋肉量<span style={unitStyle}>kg</span></th>
                    <th style={thStyle}>BMI<span style={unitStyle}>&nbsp;</span></th>
                  </tr>
                </thead>
                <tbody>
                  {body.map((b, i) => (
                    <tr key={`${b.date ?? ''}-${i}`} style={{ borderTop: i > 0 ? '1px solid #f3f4f6' : 'none' }}>
                      <td style={{ ...tdStyle, textAlign: 'left', color: '#374151', fontWeight: 600 }}>{formatShortDate(b.date)}</td>
                      <td style={tdStyle}>{fmtMetric(b.weight)}</td>
                      <td style={tdStyle}>{fmtMetric(b.bodyFat)}</td>
                      <td style={tdStyle}>{fmtMetric(b.muscle)}</td>
                      <td style={tdStyle}>{fmtMetric(b.bmi)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* ===== 目標 ===== */}
      {tab === 'goal' && (
        !goal ? (
          <div style={messageStyle}>目標はまだ設定されていません</div>
        ) : (
          <div style={{ ...cardStyle, padding: '16px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginBottom: '10px' }}>
              <GoalStat label="目標カロリー" value={fmtMetric(goal.cal)} unit="kcal" color="#f59e0b" bg="#fffbeb" />
              <GoalStat label="目標体重" value={fmtMetric(goal.targetWeight)} unit="kg" color="#dc2626" bg="#fef2f2" />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '14px' }}>
              <GoalStat small label="タンパク質" value={fmtMetric(goal.protein)} unit="g" color="#16a34a" bg="#f0fdf4" />
              <GoalStat small label="脂質" value={fmtMetric(goal.fat)} unit="g" color="#f97316" bg="#fff7ed" />
              <GoalStat small label="炭水化物" value={fmtMetric(goal.carbs)} unit="g" color="#6366f1" bg="#eef2ff" />
            </div>
            <div style={{ background: '#f9fafb', borderRadius: '10px', padding: '2px 14px' }}>
              {[
                { label: '身長', value: fmtMetric(goal.height) === '-' ? '-' : `${fmtMetric(goal.height)} cm` },
                { label: '活動レベル', value: labelOf(ACTIVITY_LABELS, goal.activityLevel) },
                { label: '目標タイプ', value: labelOf(GOAL_TYPE_LABELS, goal.goalType) },
              ].map((row, i) => (
                <div key={row.label} style={{
                  display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '10px 0',
                  borderTop: i > 0 ? '1px solid #eceef1' : 'none', fontSize: '13px',
                }}>
                  <span style={{ color: '#6b7280', flexShrink: 0 }}>{row.label}</span>
                  <span style={{ fontWeight: 700, color: '#374151', textAlign: 'right' }}>{row.value}</span>
                </div>
              ))}
            </div>
          </div>
        )
      )}
    </div>
  )
}

export default function TeamMemberPage() {
  return (
    <Suspense fallback={<div style={messageStyle}>読み込み中...</div>}>
      <MemberContent />
    </Suspense>
  )
}
