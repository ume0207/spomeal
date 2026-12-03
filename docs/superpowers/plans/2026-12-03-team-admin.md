# チーム用画面 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 本部がチームと担当者IDを発行し、選手がチームコードで参加し、監督・管理栄養士が /team で自分の担当チームの選手の食事・体組成・目標を見られるようにする。

**Architecture:** Supabase に専用テーブル4つと service_role 専用の関数を足す。Cloudflare Pages Functions に、チーム担当者用（/api/team/*）・選手用（/api/user/team/*）・本部用（/api/admin/team*）の API を新設する。チーム担当者のセッションは HMAC 署名トークンで管理し、毎リクエストで DB を引き直す。画面は静的書き出しの Next.js に /team/*・/admin/teams を足し、登録画面とプロフィール編集にチームコード入力を足す。

**Tech Stack:** Next.js 16 (App Router, `output: 'export'`, `trailingSlash: true`), Cloudflare Pages Functions (TypeScript), Supabase (PostgREST + pgcrypto), Node 25（型を外して .mts をそのまま実行するテスト用スクリプト）

**Spec:** docs/superpowers/specs/2026-12-03-team-admin-design.md

## Global Constraints

- 新しい npm パッケージを入れない。新しい Cloudflare 環境変数を増やさない。
- Functions のファイルは既存の形に合わせる（各ファイルで `type PagesFunction` と `interface Env` を宣言、CORS は `functions/_shared/auth.ts` の `corsHeaders` / `handleOptions` / `authErrorResponse`）。
- Supabase へは `${NEXT_PUBLIC_SUPABASE_URL}/rest/v1/...` に service role キーで REST 呼び出し。
- URL に埋め込む id は必ず UUID の形かを確かめてから使う（`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`）。形が違えば 400 か 404。PostgREST のフィルタに余計な条件を差し込まれないため。
- チーム担当者向け API は、メール・電話番号・住所・性別・メモ・支払い・ポイントを返さない。どの API も password_hash を返さない。
- Cloudflare 無料プランの上限: 1リクエストあたりのサブリクエスト（fetch）は50回まで、CPU は10ms。人数に比例して fetch が増える作りにしない。パスワードのハッシュ計算は Postgres の関数で行う。
- 画面は `'use client'` のクライアントコンポーネント。詳細ページは `?teamId=&id=` のクエリで渡し、`useSearchParams` は `<Suspense>` で包む。リンクは末尾スラッシュ付き（`/team/member/?...`）。
- 画面の文言は日本語。
- localStorage のキー: `spomeal_team_token`（チームのトークン）、`spomeal_team_selected`（選択中のチームid）。
- コミット: 変更したファイルだけを `git add`（`git add .` 禁止）、日本語のメッセージ、最後の行は `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。main への push は全タスクの確認が終わってから一度だけ（push＝本番反映）。
- リポジトリは公開。秘密の値をコード・コミット・ドキュメントに書かない。

## Review Focus

1. A チームの担当者が、B チームの選手の id（teamId は A のまま、または B に書き換え）で詳細を開こうとする → 404 になり、何も漏れない。テストは Task 3。
2. 有効なトークンを持ったまま、担当者が停止される／担当チームから外される → 次のリクエストから 401／403 になる。テストは Task 2・Task 3。
3. 選手がチームを抜ける → 直後から一覧にも詳細にも出ない。テストは Task 4（API）と Task 9（通しの確認）。
4. チームコードを小文字・空白・ハイフン入りで入力する → 同じチームに当たる。無効・停止中のチームのコード → 「見つかりません」と表示され、参加しない。テストは Task 4。
5. チームコード付きで登録し、signUp がセッションを返さない／参加 API が失敗する → 登録そのものは成功し、「プロフィールから参加してください」と案内される。確認は Task 7。

---

### Task 1: Supabase に表と関数を足す

**Files:**
- Create: `supabase/sql/2026-12-03-team-feature.sql`

**Interfaces:**
- Produces: 表 `teams(id, name, join_code, is_active, created_at)`・`team_staff(id, login_id, password_hash, display_name, role, is_active, created_at, last_login_at)`・`team_staff_teams(staff_id, team_id)`・`team_members(team_id, user_id, joined_at)`（列の型と制約は設計書 6.1）。`team_members(user_id)` に索引。
- Produces: 関数（すべて `security definer`、`set search_path = public, extensions`、実行権限は service_role のみ）
  - `team_staff_create(p_login_id text, p_display_name text, p_role text, p_password text) returns uuid`（12文字未満は例外。login_id は小文字にして保存。bcrypt は `extensions.crypt(p_password, extensions.gen_salt('bf', 10))`）
  - `team_staff_verify(p_login_id text, p_password text) returns table(staff_id uuid, staff_display_name text, staff_role text)`（is_active の人だけ。成功時に last_login_at を更新。出力の列名は表の列名と重ねない）
  - `team_staff_set_password(p_staff_id uuid, p_password text) returns void`（12文字未満は例外）
  - `team_member_summary(p_team_id uuid) returns table(member_id uuid, full_name text, furigana text, joined_at timestamptz, last_meal_date text, last_body_date text)`（auth.users の raw_user_meta_data の full_name・furigana、meal_records.meal_date と body_records.date の最大値を text で。名前順）

- [ ] **Step 1: SQL ファイルを書く**（表・索引・4表の `enable row level security`（ポリシーは作らない）・4表から anon と authenticated の権限を `revoke all`・関数4つ・各関数を `revoke all ... from public, anon, authenticated` してから `grant execute ... to service_role`）
- [ ] **Step 2: Supabase の SQL エディタで実行する**（Chrome。プロジェクト ref bcnqszocmyonmkjjtvuu）
  Expected: エラーなしで完了
- [ ] **Step 3: 守りを確かめる**
  - service role で `GET /rest/v1/teams?select=id` → 200 と `[]`
  - 公開キー（NEXT_PUBLIC_SUPABASE_ANON_KEY）で同じ → 行が返らない（401／403、または `[]`）
  - 公開キーで `POST /rest/v1/rpc/team_staff_verify` → 401／403／404（実行権限なし）
  - service role で `team_staff_create` → `team_staff_verify`（正しいパスワードで1行・違うパスワードで0行）→ 作った行を削除
- [ ] **Step 4: Commit**（`supabase/sql/2026-12-03-team-feature.sql`）

### Task 2: チーム担当者のトークンと権限確認

**Files:**
- Create: `functions/_shared/team-auth.ts`
- Modify: `functions/_shared/auth.ts`（`hmacSign` と `timingSafeEqual` に `export` を付けるだけ）
- Test: scratchpad の `team_auth_test.mts`（今日の verify_admin_test.mts と同じく、対象ファイルを .mts にコピーして import し、`fetch` を差し替える）

**Interfaces:**
- Produces（`functions/_shared/team-auth.ts`）:
  - `export type TeamEnv = { NEXT_PUBLIC_SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string }`
  - `export type TeamStaff = { id: string; loginId: string; displayName: string; role: 'coach' | 'dietitian' }`
  - `export type TeamRef = { id: string; name: string }`
  - `export const TEAM_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000`
  - `export function isUuid(s: string | null | undefined): s is string`
  - `export function sbHeaders(env: TeamEnv, extra?: Record<string, string>): Record<string, string>`
  - `export async function createTeamToken(staffId: string, env: TeamEnv, now?: number): Promise<string>` → `team.v1.<staffId>.<now>.<署名hex>`
  - `export async function parseTeamToken(token: string, env: TeamEnv, now?: number): Promise<string | null>` → 有効なら staffId
  - `export async function verifyTeamStaff(request: Request, env: TeamEnv): Promise<{ ok: true; staff: TeamStaff; teams: TeamRef[] } | AuthError>`（`AuthError` は auth.ts と同じ形 `{ ok: false; status: number; error: string }`）
  - `export async function isTeamMember(env: TeamEnv, teamId: string, userId: string): Promise<boolean>`（RPC `team_member_visible` を1回呼ぶ。チームに参加していて、今アプリを使える選手なら true。id が UUID でなければ問い合わせずに false）
  - `export function randomString(alphabet: string, length: number): string`（`crypto.getRandomValues`、偏りが出ないよう棄却法）
  - 定数 `TEAM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'`、`PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'`、`export function normalizeTeamCode(input: string): string`（大文字にし、アルファベット表に無い文字を除く）
- 署名の鍵: `hmacSign(SUPABASE_SERVICE_ROLE_KEY, 'spomeal-team-token-v1')` の結果を鍵文字列として、`hmacSign(鍵, 'team.v1.<staffId>.<ts>')`。
- verifyTeamStaff の中身: Bearer が `team.v1.` で始まらなければ 401。parse 失敗・期限切れは 401。`team_staff?id=eq.<id>&is_active=eq.true` が0件なら 401。担当チームは `team_staff_teams?staff_id=eq.<id>&select=team_id,teams!inner(id,name,is_active)&teams.is_active=eq.true`。fetch は合計2回。

- [ ] **Step 1: 失敗するテストを書く**（表の各行が「通る／通らない」）
  - 正しいトークン → ok、staff と teams が返る
  - 署名を1文字変えたトークン → 401
  - 30日と1分前に作ったトークン（`createTeamToken(id, env, Date.now() - TTL - 60000)`）→ 401
  - `admin.v1....` の管理者トークン → 401
  - 会員の Supabase JWT っぽい文字列（`eyJ...`）→ 401
  - トークンは正しいが team_staff が0件（停止）→ 401
  - トークンは正しいが担当チーム0件 → ok、teams は `[]`
  - `normalizeTeamCode(' ab-cd 2345 ')` → `'ABCD2345'`。`normalizeTeamCode('o0i1l')` → `''`
  - `randomString(TEAM_CODE_ALPHABET, 8)` を1000回 → すべて8文字・すべて表の文字
  - `isUuid('x&user_id=eq.1')` → false
- [ ] **Step 2: 実行して失敗を確かめる**　Run: `node team_auth_test.mts <repo>/functions/_shared/team-auth.ts`　Expected: ファイルが無くて失敗
- [ ] **Step 3: team-auth.ts を実装し、auth.ts の2関数に export を付ける**
- [ ] **Step 4: 実行して全件成功を確かめる**　Expected: `全件 成功`
- [ ] **Step 5: 今日の verify_admin_test.mts も再実行して全件成功を確かめる**
- [ ] **Step 6: Commit**

### Task 3: チーム担当者用 API

**Files:**
- Create: `functions/api/team/auth.ts`、`functions/api/team/members.ts`、`functions/api/team/member-data.ts`
- Test: scratchpad の `team_api_test.mts`（fetch を差し替え、Supabase の応答を表で用意）

**Interfaces:**
- Consumes: Task 2 の `verifyTeamStaff`・`isTeamMember`・`createTeamToken`・`isUuid`・`sbHeaders`
- Produces（応答の形。画面のタスクはこれだけを頼りに作る）:
  - `POST /api/team/auth` `{ loginId, password }` → 200 `{ success: true, token, staff: { id, displayName, role }, teams: { id, name }[] }`／401 `{ success: false, error: 'ログインIDまたはパスワードが違います' }`
  - `GET /api/team/auth` → 200 `{ success: true, staff, teams }`／401
  - `GET /api/team/members?teamId=` → 200 `{ success: true, team: { id, name }, members: { id, name, furigana, lastMealDate: string | null, lastBodyDate: string | null, joinedAt }[] }`／担当外は 403（`team_member_summary` を RPC で1回呼ぶ）
  - `GET /api/team/member-data?teamId=&id=` → 200 `{ success: true, member: { id, name, furigana }, meals: { id, mealType, date, items: { name, amount, kcal, protein, fat, carbs }[], totalKcal, totalProtein, totalFat, totalCarbs, photoUrl: string | null, advice: string | null }[], body: { date, weight, bodyFat, muscle, bmi }[], goal: { cal, protein, fat, carbs, targetWeight, height, activityLevel, goalType } | null }`／担当外・未参加・id 不正は 404。食事は最新90件、体組成は最新30件（並び順は /api/admin/member-data と同じ）。items の読み替えも同じ（`i.foodName || i.name` など）。

- [ ] **Step 1: 失敗するテストを書く**
  - member-data: A チーム担当者 × A の選手 → 200、`member` にメールの項目が無い
  - member-data: A チーム担当者 × B チームの選手（teamId=A）→ 404
  - member-data: A チーム担当者 × teamId=B → 404
  - member-data: id が UUID でない → 404 で、Supabase への fetch が1回も飛ばない
  - members: 担当外の teamId → 403
  - auth POST: RPC が0行 → 401
- [ ] **Step 2: 失敗を確かめる**
- [ ] **Step 3: 3ファイルを実装する**
- [ ] **Step 4: 全件成功を確かめる**
- [ ] **Step 5: Commit**

### Task 4: 選手用 API（参加・確認・一覧・脱退）

**Files:**
- Create: `functions/api/user/team/index.ts`（GET・DELETE）、`functions/api/user/team/lookup.ts`（GET）、`functions/api/user/team/join.ts`（POST）
- Test: scratchpad の `user_team_test.mts`

**Interfaces:**
- Consumes: auth.ts の `verifyUser`、Task 2 の `normalizeTeamCode`・`isUuid`・`sbHeaders`
- Produces:
  - `GET /api/user/team/lookup?code=` → **ログイン不要**。有効なチームなら 200 `{ success: true, team: { id, name } }`、無ければ 404 `{ success: false, error: 'チームコードが見つかりません' }`。返すのはチーム名だけ（登録前の確認に使うため。コードは31種類の文字×8桁なので、当て推量では見つからない）
  - `POST /api/user/team/join` `{ code }` → 会員ログイン必須。200 `{ success: true, team: { id, name } }`（参加済みでも 200）／404／401
  - `GET /api/user/team` → 200 `{ success: true, teams: { id, name, joinedAt }[] }`（停止中のチームは出さない）
  - `DELETE /api/user/team?teamId=` → 200 `{ success: true }`（本人の行だけを消す）

- [ ] **Step 1: 失敗するテストを書く**
  - lookup: `' ab-cd 2345 '` → `join_code=eq.ABCD2345` で問い合わせる
  - lookup: 停止中のチーム（is_active=false）→ 404
  - join: 未ログイン → 401
  - join: 2回目 → 200（重複で失敗しない。`Prefer: resolution=ignore-duplicates`）
  - DELETE: 消す条件に本人の user_id が必ず入る（他人の行は消せない）
- [ ] **Step 2〜4: 失敗を確かめる → 実装 → 全件成功**
- [ ] **Step 5: Commit**

### Task 5: 本部用 API

**Files:**
- Create: `functions/api/admin/teams.ts`、`functions/api/admin/team-staff.ts`、`functions/api/admin/team-members.ts`

**Interfaces:**
- Consumes: auth.ts の `verifyAdmin`、Task 2 の `randomString`・`TEAM_CODE_ALPHABET`・`PASSWORD_ALPHABET`・`isUuid`・`sbHeaders`
- Produces:
  - `GET /api/admin/teams` → `{ success, teams: { id, name, joinCode, isActive, createdAt, memberCount, staffCount }[] }`
  - `POST /api/admin/teams` `{ name }` → `{ success, team }`（コードは8文字を自動で作り、重複したら最大5回作り直す）
  - `PATCH /api/admin/teams` `{ id, name?, isActive?, regenerateCode? }` → `{ success, team }`
  - `GET /api/admin/team-staff` → `{ success, staff: { id, loginId, displayName, role, isActive, createdAt, lastLoginAt, teamIds: string[] }[] }`
  - `POST /api/admin/team-staff` `{ loginId, displayName, role, teamIds }` → `{ success, staff, password }`（パスワードは16文字を自動で作り、この応答でだけ返す。loginId が規則外なら 400、重複なら 409 `'このログインIDは使われています'`）
  - `PATCH /api/admin/team-staff` `{ id, displayName?, role?, isActive?, teamIds?, resetPassword? }` → `{ success, staff, password? }`（teamIds があれば担当を置き換える）
  - `GET /api/admin/team-members?teamId=` → `{ success, members: { userId, name, email, joinedAt }[] }`（会員名は auth の users 一覧を1回だけ取得して突き合わせる）
  - `DELETE /api/admin/team-members?teamId=&userId=` → `{ success }`

- [ ] **Step 1: 管理者トークンなしで各 API が 401 になることを、Task 9 の手元確認の項目に入れる**
- [ ] **Step 2: 実装する**
- [ ] **Step 3: Commit**

### Task 6: 本部用の画面 /admin/teams

**Files:**
- Create: `app/admin/teams/page.tsx`
- Modify: `app/admin/layout.tsx:8-13`（メニュー配列の最後に `{ href: '/admin/teams', label: 'チーム', tutorialId: 'admin-teams' }` を足す）

**Interfaces:**
- Consumes: Task 5 の API（`apiFetch` from `@/lib/api` を使う。/admin 配下なので管理者トークンが付く）

- [ ] **Step 1: 画面を作る**（1ページに3区画: ①チーム一覧と作成（名前・コード・選手数・担当者数・有効/無効の切替・名前変更・コード作り直し）②担当者（ID発行フォーム: 表示名・役割（監督／管理栄養士）・ログインID・担当チームの複数選択。発行後と再発行後はパスワードを1回だけ大きく表示し、コピーのボタンと「この画面を閉じると二度と表示されません」の注意）③選んだチームの選手一覧と「チームから外す」。見た目は既存の管理画面（白いカード・インラインスタイル）に合わせる）
- [ ] **Step 2: `npx tsc --noEmit -p .` でこのファイルに型エラーが無いことを確かめる**
- [ ] **Step 3: Commit**

### Task 7: 選手側の画面（登録・プロフィール）

**Files:**
- Create: `components/team/TeamJoinSection.tsx`
- Modify: `app/(auth)/register/page.tsx`（チームコード欄・確認・同意・登録後の参加）
- Modify: `app/(app)/layout.tsx:644-760`（プロフィール設定モーダルの中に `<TeamJoinSection />` を1行足す）

**Interfaces:**
- Consumes: Task 4 の API。会員側は `apiFetch`（Supabase JWT が付く）。登録画面の参加は `authData.session.access_token` を Authorization に付けて直接 fetch。
- 同意文（そのまま使う）: 「{チーム名}の監督・管理栄養士が、あなたの食事（写真を含む）・体組成・目標の記録を見られるようになります。プロフィールからいつでも抜けられます。18歳未満の方は、保護者の方の同意を得てから参加してください。」

- [ ] **Step 1: TeamJoinSection を作る**（参加中のチーム一覧と「抜ける」（確認ダイアログあり）、コード入力 →「確認」で lookup → チーム名と同意文 →「同意して参加」で join）
- [ ] **Step 2: 登録画面に足す**（「所属チーム名」の下に任意の「チームコード（チームから案内された方のみ）」。入力したら「確認」で lookup し、チーム名と同意文と同意のチェックを表示。コードを入れたのに確認・同意が済んでいなければ送信させない。signUp 後、セッションがあれば join。join が失敗しても登録は成功として進め、「チームへの参加はプロフィールから行ってください」と表示。セッションが無ければ同じ案内）
- [ ] **Step 3: モーダルに1行足す**
- [ ] **Step 4: 型エラーが無いことを確かめる**
- [ ] **Step 5: Commit**

### Task 8: チーム担当者の画面 /team

**Files:**
- Create: `lib/team-api.ts`、`app/team/layout.tsx`、`app/team/login/page.tsx`、`app/team/page.tsx`、`app/team/member/page.tsx`
- Modify: `public/_headers`（`/team/*` に /admin/* と同じ no-cache の2行を足す）

**Interfaces:**
- Consumes: Task 3 の API
- Produces（`lib/team-api.ts`）: `export async function teamFetch(url: string, init?: RequestInit): Promise<Response>`（`spomeal_team_token` を Bearer で付ける。401 ならトークンを消して `/team/login/` へ移る）、`export function getTeamToken(): string | null`、`export function setTeamToken(t: string | null): void`

- [ ] **Step 1: lib/team-api.ts を作る**
- [ ] **Step 2: login・layout を作る**（layout は /team/login/ 以外でトークンが無ければログインへ。ヘッダーに「スポミル チーム」、担当者の表示名、ログアウト）
- [ ] **Step 3: /team を作る**（担当チームが複数なら切替（選択は `spomeal_team_selected` に保存）。選手一覧は名前・ふりがな・最後の食事記録日・最後の体組成記録日。担当チームが無ければ「担当のチームがありません。本部にお問い合わせください」）
- [ ] **Step 4: /team/member を作る**（タブ 食事／体組成／目標、見るだけ。食事は日付の新しい順に、写真（あれば）・食事の種類・品目・kcal・PFC・AIアドバイス。体組成は日付ごとに体重・体脂肪率・筋肉量・BMI。目標は管理画面と同じ項目。スマホ幅で崩れない）
- [ ] **Step 5: `_headers` に2行足す**
- [ ] **Step 6: 型エラーが無いことを確かめる**
- [ ] **Step 7: Commit**

### Task 9: 手元での通し確認 → 本番反映 → 本番確認 → テスト用データの削除

- [ ] **Step 1: `npx next build` が通る**
- [ ] **Step 2: `wrangler pages dev out` を localhost:8788 で起動する**（環境変数は .env.local の3つを `--binding` で渡す。値は画面に出さない）
- [ ] **Step 3: テスト用データを作る**（本部用 API で「テスト用チーム（削除予定）」とテスト用チーム「テストB（削除予定）」、担当者2人（監督・管理栄養士、A のみ担当）。Supabase の admin API でテスト用の選手アカウント2つ（メールは example.com、email_confirm=true）。選手1だけ A に join）
- [ ] **Step 4: ブラウザ（localhost）で確かめる**: 担当者でログイン → 一覧に選手1だけ → 詳細が見える／選手2の id を URL に入れると 404／停止すると次の操作でログイン画面に戻る／選手1が抜けると一覧から消える／管理者トークンなしの本部用 API は 401／登録画面のチームコード欄（確認・同意・参加）／プロフィールの参加・脱退／今の管理画面のメンバー一覧にテスト担当者が出ない
- [ ] **Step 5: 全部の変更を push する**（`git push origin main`）→ Cloudflare「spomeal0323」の check が success になるのを待つ
- [ ] **Step 6: 本番（spomeal.jp）で Step 4 の主要項目を確かめる**（担当者ログイン・一覧・他チームは 404・脱退）
- [ ] **Step 7: テスト用データを消す**（テスト用の選手アカウント2つ（profiles 行も）・担当者2人・チーム2つ）。消えたことを service role で確かめる
