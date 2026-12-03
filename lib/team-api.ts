import { createContext, useContext } from 'react'

/**
 * チーム担当者（監督・管理栄養士）の画面 /team 用のヘルパー
 *
 * 管理者のトークン（spomeal_admin_token）や会員のログイン（Supabase）とは混ぜない。
 * localStorage はプライベートモードなどで例外を出すことがあるため、触る所はすべて try/catch で包む。
 */

const TOKEN_KEY = 'spomeal_team_token'
const SELECTED_TEAM_KEY = 'spomeal_team_selected'

export interface TeamStaffInfo {
  id: string
  displayName: string
  role: 'coach' | 'dietitian'
}

export interface TeamInfo {
  id: string
  name: string
}

export interface TeamSession {
  staff: TeamStaffInfo
  teams: TeamInfo[]
}

function readStorage(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (typeof window === 'undefined') return
    if (value) window.localStorage.setItem(key, value)
    else window.localStorage.removeItem(key)
  } catch {
    // 保存できない環境では何もしない
  }
}

export function getTeamToken(): string | null {
  return readStorage(TOKEN_KEY)
}

export function setTeamToken(t: string | null): void {
  writeStorage(TOKEN_KEY, t)
}

/** 選択中のチームid（担当チームが複数ある人用） */
export function getSelectedTeamId(): string | null {
  return readStorage(SELECTED_TEAM_KEY)
}

export function setSelectedTeamId(id: string | null): void {
  writeStorage(SELECTED_TEAM_KEY, id)
}

/**
 * チームのトークンを付けて API を呼ぶ。
 * 401（期限切れ・停止されたID など）ならトークンを消してログイン画面へ移る。
 */
export async function teamFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {})
  const token = getTeamToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)

  const res = await fetch(url, { ...init, headers })
  if (res.status === 401) {
    setTeamToken(null)
    window.location.replace('/team/login/')
  }
  return res
}

/**
 * /team の layout が読み込んだ担当者と担当チーム。
 * layout は読み込みが終わってから子のページを描くので、子のページでは基本的に null にならない。
 */
export const TeamSessionContext = createContext<TeamSession | null>(null)

export function useTeamSession(): TeamSession | null {
  return useContext(TeamSessionContext)
}
