# hwahee 계정 — 회원 서버

hwahee 서비스들의 **회원 서버**입니다. 회원가입·로그인·로그아웃 화면을 사람에게 보여 주고, 형제
서비스들이 OpenID Connect(OIDC) 표준으로 이 서버에 로그인을 맡깁니다. OIDC 프로토콜은
[Ory Hydra](https://www.ory.sh/hydra/)가 처리하고, 이 서버는 Hydra가 넘기는 로그인·동의·로그아웃
요청에 답합니다. 회원 정보(아이디·닉네임·자기소개)는 이 서버의 DB에 있습니다.

[`hwahee/boilerplate`](https://github.com/hwahee/boilerplate)에서 출발했습니다. 폴더 구조, 공통 기능,
아키텍처 결정 같은 보일러플레이트 공통 내용은 그 저장소의 README를 봅니다. 이 문서는 회원 서버에만
있는 내용을 다룹니다. AI 에이전트를 위한 확정된 전제는 [CLAUDE.md](CLAUDE.md)에 있습니다.

> TODO: 운영·staging·dev 환경이 지금 배포되어 있는지, 누가 운영하는지 적습니다.

## 하는 일과 하지 않는 일

- **회원가입**은 아이디·닉네임·자기소개(선택)만 받습니다. **로그인은 가입한 아이디로만** 합니다.
  비밀번호는 없습니다(개발 단계). 가입하지 않은 아이디로는 로그인되지 않고, 로그인이 회원을 만들지도
  않습니다.
- 비밀번호는 앞으로도 저장하지 않습니다. 실제 인증은 나중에 구글 같은 외부 로그인에 맡깁니다.
- 브라우저에는 토큰을 두지 않습니다. 이 서버의 세션은 쿠키 하나이고, 서비스들은 각자 자기 세션을
  둡니다.
- 한 사람은 회원 하나(`users`)이고, 어떤 서비스에 처음 로그인하면 그 서비스에 가입한 것으로
  기록합니다(`memberships`).
- 형제 서비스들에게 회원 정보를 알려 주는 API는 아직 없습니다(예정). 서비스는 로그인할 때 받은
  id_token의 `sub`(회원 아이디)와 `name`(닉네임)만 압니다.

## 화면

모든 화면은 빈 화면 가운데 카드 하나입니다. 헤더·푸터·테마 스위치는 없고, 이 서버로 사람을 보낸 서비스가
모양을 정합니다.

| 경로          | 내용                                                                                    |
| ------------- | --------------------------------------------------------------------------------------- |
| `/`           | 계정 페이지. 게스트에게는 로그인·회원가입, 회원에게는 닉네임·아이디·자기소개와 로그아웃 |
| `/login`      | 아이디로 로그인. 서비스가 보냈으면 "{서비스}에서 계속하려면 로그인하세요"               |
| `/sign-up`    | 회원가입. 끝나면 로그인된 상태로 보낸 곳(서비스 또는 `/`)으로 돌아감                    |
| `/logout`     | 로그아웃 확인. 확인하면 모든 서비스에서 함께 로그아웃                                   |
| `/logged-out` | 로그아웃 완료. 어디서 로그아웃하든 여기서 끝남                                          |

### 모양 넘기기 (query parameter)

서비스는 이 서버의 페이지 주소나 Hydra에 보내는 authorize·logout 요청 주소에 아래 값을 붙입니다
(`src/shared/domain/appearance.ts`). 없거나 모르는 값은 무시하고, 브라우저가 전에 받은 값을 씁니다.

| 파라미터     | 값                                                                         |
| ------------ | -------------------------------------------------------------------------- |
| `theme`      | `light` \| `dark`                                                          |
| `design`     | `standard` \| `contrast` \| `office` \| `kids` (옛 이름 `a`·`b`도 받음)    |
| `ui_locales` | OIDC 표준 파라미터. 공백으로 나눈 언어 목록 중 처음 지원하는 것(`ko`·`en`) |

## 서비스가 로그인하는 흐름

1. **로그인**: 서비스 → Hydra → `/login?login_challenge=…`. 페이지는 먼저
   `POST /api/auth/login/resume`으로 화면이 필요한지 묻습니다. Hydra가 이미 아는 사람(다른 서비스에서
   로그인함)이거나 이 서버에 로그인해 있으면 화면 없이 서비스로 돌아갑니다. 아니면 로그인(또는
   회원가입)을 받은 뒤 같은 요청으로 돌아갑니다.
2. **동의**: 화면이 없습니다. `GET /api/auth/consent`가 요청받은 범위를 그대로 허락하고, 닉네임을
   표준 `name` 클레임으로 id_token에 담습니다. `sub`는 이 서버 DB의 회원 아이디입니다.
3. **로그아웃**: 서비스 → Hydra → `/logout?logout_challenge=…`에서 확인 → Hydra가 모든 서비스의
   front-channel logout 주소를 부름 → `/logged-out`. `/logout`에 바로 와도 확인 뒤 같은 길(Hydra)로
   가고, 두 번 묻지 않습니다. 이 서버의 세션 쿠키도 지워집니다.
4. **만료된 요청**: 챌린지가 만료됐거나 이미 답한 요청이면 페이지가 "서비스로 돌아가 다시 시도하세요"를
   보여 줍니다(API는 `NOT_FOUND`, `details.resource`가 `… request`).

`HYDRA_PUBLIC_URL`·`HYDRA_ADMIN_URL`을 비우면 Hydra 없이 회원 화면만 동작합니다. Hydra 전용 경로는
404이고, 로그아웃은 바로 `/logged-out`으로 갑니다.

## 서비스 연결하기

서비스 목록은 Hydra와 무관한 형식의 JSON입니다(`services/*.json`, 검증은
`src/server/identity/services.ts`).

```json
[{ "id": "todo", "name": "Todo", "secret": "…", "origin": "https://todo.hwahee.com" }]
```

- `id`: 서비스 이름. 서브도메인, OAuth client id, `memberships`의 서비스 키를 겸합니다. 소문자·숫자·`-`,
  `auth`는 쓸 수 없습니다(회원 서버 자신).
- `name`: 로그인 화면에 보이는 이름.
- `secret`: client secret(16자 이상). `services/local.json`의 값은 로컬 전용입니다.
- `origin`: 서비스 주소. 콜백은 `{origin}/api/auth/callback`, front-channel logout은
  `{origin}/api/auth/frontchannel-logout`으로 정해져 있습니다(모든 서비스가 보일러플레이트에서 출발).

`bun run services:register [파일]`이 목록을 Hydra에 등록합니다(기본 `services/local.json`, 다시 돌려도
안전). 서비스 쪽은 보일러플레이트의 `AUTH_DRIVER=oidc` 설정(`OIDC_ISSUER`에 Hydra public URL,
`OIDC_CLIENT_ID`·`OIDC_CLIENT_SECRET`에 위 `id`·`secret`)을 씁니다.

> TODO: 배포 환경의 서비스 목록 파일과 client secret을 어디에 두고 누가 등록하는지 적습니다.

### 주소

| 환경    | 서비스                                 | 회원 서버                         |
| ------- | -------------------------------------- | --------------------------------- |
| 운영    | `https://{service}.hwahee.com`         | `https://auth.hwahee.com`         |
| staging | `https://{service}.staging.hwahee.com` | `https://auth.staging.hwahee.com` |
| dev     | `https://{service}.dev.hwahee.com`     | `https://auth.dev.hwahee.com`     |

모든 서비스를 같은 상위 도메인에 둡니다. 모든 서비스 동시 로그아웃의 전제입니다(Hydra 쿠키
`SameSite=Lax`, `hydra/hydra.yml`).

> TODO: 배포 환경에서 Hydra의 public·admin 주소를 적습니다.

## 로컬에서 띄우기

```bash
bun install               # 의존성 설치 (+ git 훅, README merge 드라이버 등록)
cp .env.example .env      # AUTH_DRIVER=dev, HYDRA_* 가 로컬 Hydra를 가리킴
bun run db:setup          # Postgres(5433) + 마이그레이션 + 시드
bun run hydra:up          # Ory Hydra → :4444(public) / :4445(admin), DB는 같은 Postgres의 `hydra`
bun run services:register # services/local.json 등록 (보일러플레이트 서비스 http://localhost:3000)
bun run dev               # 회원 서버 → http://localhost:3100
```

| 포트 | 용도                                   |
| ---- | -------------------------------------- |
| 3100 | 회원 서버                              |
| 5433 | 회원 서버의 Postgres (`POSTGRES_PORT`) |
| 4444 | Hydra public (OIDC issuer)             |
| 4445 | Hydra admin (이 서버만 부름)           |

보일러플레이트로 만든 서비스는 3000번대와 5432를 그대로 쓰므로 나란히 띄울 수 있습니다. 서비스를
`AUTH_DRIVER=oidc`, `OIDC_ISSUER=http://localhost:4444`로 띄우면 이 서버로 로그인합니다.
Hydra 없이 화면만 보려면 `.env`에서 `HYDRA_*`를 비웁니다. `docker compose --profile app up --build`는
회원 서버를 컨테이너로 3100에 띄웁니다.

## 설정

이 서버에만 있는 환경 변수입니다. 나머지는 `.env.example`과 보일러플레이트 README를 봅니다.

| 변수               | 설명                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `AUTH_DRIVER`      | `dev`: 아이디만으로 로그인. `APP_ENV=production`이면 부팅을 거부. `none`: 로그인 없음      |
| `HYDRA_PUBLIC_URL` | Hydra의 public URL(issuer). `HYDRA_ADMIN_URL`과 함께 두거나 함께 비움                      |
| `HYDRA_ADMIN_URL`  | Hydra의 admin URL. 이 URL을 쓰는 코드는 `src/server/identity/hydra.ts` 하나뿐(ESLint 강제) |
| `PUBLIC_URL`       | 이 서버의 origin. 서비스에 주는 사진 주소의 기준. 로컬 기본값 `http://localhost:{PORT}`    |

Hydra 자체 설정은 로컬에선 `hydra/hydra.yml`, 배포 환경에선 같은 키를 환경 변수(`URLS_SELF_ISSUER`,
`URLS_LOGIN`, …, `SECRETS_SYSTEM`)로 넣습니다. 로그인·동의·로그아웃 주소는 각각 이 서버의 `/login`,
`/api/auth/consent`, `/logout`이고, 로그아웃 뒤 주소는 `/logged-out`입니다.

> TODO: `AUTH_DRIVER=dev`는 운영에서 부팅하지 않습니다. 운영에 올리기 전에 들어갈 외부 로그인과 그 시점을 적습니다.

## API

`src/client/api/endpoints.ts`의 `authApi`에 요청·응답 형식이 있습니다.

| 메서드·경로                    | 내용                                                                                                     |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/sign-up`       | `{userId, displayName, bio?, loginChallenge?}` → 201 `{user, redirectTo}` + 세션. 이미 있는 아이디면 409 |
| `POST /api/auth/login`         | `{userId, loginChallenge?}` → `{user, redirectTo}` + 세션. 가입하지 않은 아이디면 404                    |
| `POST /api/auth/login/resume`  | `{loginChallenge}` → 화면 없이 돌아갈 주소, 또는 화면에 필요한 정보(서비스 이름·모양)                    |
| `GET /api/auth/consent`        | `?consent_challenge=` — Hydra가 브라우저를 보냄. 화면 없이 답하고 서비스로 보냄                          |
| `GET /api/auth/logout-request` | `?logout_challenge=` → 확인 화면용 `{displayName, confirmed}`                                            |
| `POST /api/auth/logout`        | `{logoutChallenge?}` → 이 서버의 세션 쿠키를 지우고 204 또는 `{redirectTo}`                              |
| `GET /api/auth/logout/start`   | `/logout`에서 확인한 로그아웃을 Hydra로(없으면 `/logged-out`으로) 보냄                                   |
| `GET /api/auth/me`             | 지금 로그인한 회원 `{id, displayName, bio}` 또는 401                                                     |

## 데이터

| 마이그레이션           | 내용                                                                |
| ---------------------- | ------------------------------------------------------------------- |
| `0002_users.sql`       | 회원. `id`가 OIDC `sub`                                             |
| `0004_user_bio.sql`    | 자기소개(선택)                                                      |
| `0005_memberships.sql` | 회원이 가입한 서비스(`user_id`, `service` = client id, `joined_at`) |

Hydra는 같은 Postgres 안의 자기 DB(`hydra`)를 씁니다. Hydra를 바꿔도 회원 데이터는 그대로입니다.

> TODO: 회원 데이터의 백업과 보존 정책을 적습니다.

## 보일러플레이트와의 관계

- 이 저장소의 main은 항상 **최신 `boilerplate` main 위에 이 저장소의 커밋을 리베이스**한 것입니다.
  머지 커밋을 만들지 않습니다. 절차와 README 충돌 처리는 [CLAUDE.md](CLAUDE.md)에, 업스트림 변경마다
  할 일은 [docs/upgrade-guides/](docs/upgrade-guides/README.md)에 있습니다.
- 보일러플레이트의 서비스 쪽 로그인(OIDC 클라이언트, 회원 테이블 제거)은 받지 않습니다. 이 서버는
  로그인을 **주는** 쪽입니다(커밋 `chore: the member server keeps its own sign-in`).
- 보일러플레이트의 데모 화면(todos·채팅·디자인 시스템·업로드 예시)은 파일만 남기고 라우터에서
  뺐습니다. 리베이스 충돌을 `src/client/app.tsx`에 모으기 위해서입니다. 해당 API(`/api/todos`,
  `/api/chat/*`, `/api/files`)는 보일러플레이트 그대로 마운트되어 있습니다.
- 디자인 시스템처럼 보일러플레이트에 속하는 변경은 `boilerplate`에 먼저 넣고 받아옵니다.
