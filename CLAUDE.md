# MyWorkspace 개발 인수인계

MyWorkspace는 개인 일정·학교 시간표·사이트 바로가기·근로장학 계획·가계부·Proxmox 상태·PC 깨우기를 한곳에서 관리하는 개인 웹앱이다. GitHub 저장소는 `BakedNut/MyWorkspace`다. 작업을 시작할 때 [AGENTS.md](AGENTS.md)와 현재 브랜치를 확인하고, 아래 이력은 과거 변경의 배경을 파악하는 데 사용한다.

## 코드에서 시작할 곳

| 영역 | 경로와 역할 |
| --- | --- |
| 프론트엔드 | `FE/src/routes/`는 페이지, `FE/src/components/`는 공통 UI와 모달, `FE/src/api/`는 REST·목업 클라이언트, `FE/src/lib/`는 화면 로직과 유틸리티 |
| 백엔드 | `BE/src/main/java/kr/myworkspace/` 아래 `auth`, `calendar`, `shortcuts`, `server`, `wol`, `work`, `ledger`, `settings`, `common`에서 기능별로 관리 |
| DB | `BE/src/main/resources/db/migration/`의 Flyway 스크립트로 스키마 관리. 기존 설치의 변경에는 다음 버전의 마이그레이션을 추가 |
| 운영 | `BE/deploy/`는 LXC 배포·테스트 배포·백업, `FE/deploy/nginx.conf`는 운영 웹·API 전달 설정 |
| 검증 | `.github/workflows/be.yml`, `.github/workflows/fe.yml` 및 [브라우저 검증 기록](FE/design-qa.md) |

FE는 React·TypeScript·Vite·TanStack Router/Query로 구성한다. BE는 Java 21·Spring Boot·Spring Security·JPA와 필요한 곳의 JdbcTemplate을 사용하고 MySQL 8.4에 저장한다. 운영 FE는 같은 출처의 `/api`를 호출한다. 화면 기능을 바꿀 때 해당 라우트에서 API 클라이언트, 백엔드의 요청·응답 타입까지 따라가면 영향 범위를 확인할 수 있다.

BE는 기능별 패키지 안에서 Controller가 HTTP 입력과 응답을, Service가 업무 규칙과 트랜잭션을, Repository나 연동 클래스가 저장·외부 통신을 담당한다. 작은 설정 API는 기존 `common`의 `DocumentStore`를 바로 사용한다. 문서 상태를 잠그고 갱신할 때 기존 트랜잭션 경계를 유지한다. [백엔드 아키텍처](BE/docs/architecture.md)

## 어떻게 개발해 왔는지

| 단계 | 진행 내용 | 관련 이력 |
| --- | --- | --- |
| 화면 시안과 초기 기능 | 파스텔 블루·좌측 메뉴의 React 시안을 목업 데이터로 만들고 LXC에서 먼저 확인했다. 캘린더 날짜 칸 선택, 주간 표 방식의 시간표 편집, 5분 단위 시간 선택, 모바일 메뉴와 입력 폼을 사용 피드백에 맞춰 화면별로 조정했다. | `5ad5305`, `94caaef`, `a1e546a` |
| 실제 API와 운영 연결 | Spring Boot와 MySQL에 로그인·일정·시간표·설정을 연결했다. Proxmox 상태와 WOL을 실제 장치에 연결했고, iCloud 설정은 HTTPS 화면에서 할 수 있게 했다. 이후 OTP, 사이트 이름, 캘린더 표시 설정 저장을 붙였다. | `ab44745`, `9a2ed7e`, [PR #3](https://github.com/BakedNut/MyWorkspace/pull/3) |
| 백엔드 구조 재배치 | 기존 화면과 API를 유지하면서 클래스들을 기능별 패키지로 옮겼다. 이어진 리뷰에서 일정·iCloud 동시성, 모니터링 수집과 이력 저장, WOL 전송 및 배포 복구를 검토했다. | `29142fb`, `e3bab9c`, [PR #3](https://github.com/BakedNut/MyWorkspace/pull/3) |
| 바로가기 추가 | 사이트 URL과 이름, 접을 수 있는 분류, 드래그·키보드 정리, 서버 파비콘 캐시를 구현했다. 기능 브랜치를 별도 포트에 반복 배포해 사용자가 확인했다. 이후 리뷰에서 다중 탭 저장 충돌과 아이콘 수집·재시도 등을 보완했다. | [PR #7](https://github.com/BakedNut/MyWorkspace/pull/7) |
| 배포와 복구 보강 | 출시 리뷰에 맞춰 테스트 DB 사전 검사, 배포 파일 검증과 실패 복구, 운영 DB의 격리 복원과 암호화 데이터 인증을 강화했다. 큰 바로가기 목록의 충돌 병합은 Web Worker로 옮겼다. 보완 PR들을 `develop`에 통합한 뒤 출시 PR을 스쿼시 병합했다. | [PR #8](https://github.com/BakedNut/MyWorkspace/pull/8), [PR #9](https://github.com/BakedNut/MyWorkspace/pull/9)~[PR #19](https://github.com/BakedNut/MyWorkspace/pull/19) |
| 근로장학 계획 | 엑셀 「국가근로장학 사업 기획표」를 분석해 같은 계산을 하는 `/work` 페이지를 만들었다. 테스트 배포에서 받은 피드백으로 기간·방학 시작을 주 단위로 고르고, 시급을 연도별로 두고, 월 상한은 방학 전 주간에만 적용하고, 기본 시간은 계획에 한 번만 두도록 바꿨다. 두 번의 코드 리뷰로 자동 저장 순서·떠날 때 저장·서버 상한 검사를 보완했다. 테스트 배포를 막던 Hikari 환경변수 검사는 별도 수정 PR로 고쳤다. | [PR #24](https://github.com/BakedNut/MyWorkspace/pull/24), [PR #25](https://github.com/BakedNut/MyWorkspace/pull/25) |
| 가계부 | 사용자가 쓰던 엑셀 가계부를 바탕으로 현재 잔액에서 아직 처리하지 않은 돈을 더하고 빼는 `/ledger` 페이지를 만들었다. 피드백으로 묶음 체크박스, 용돈·월세 기본값, 외화 구독 환산, 행 이동을 더하고, 형과 반씩 나누는 계산은 뺐다. 저장소가 공개이므로 실제 금액은 코드·테스트·문서에 적지 않는다. 자동 저장은 근로장학과 `useAutosave`로 공유하며, 리뷰에서 다른 기기의 수정을 옛 값으로 덮던 문제 등 10건을 고쳤다. 출시 뒤 사용자가 항목으로 넣어 쓰던 식비+생활비를 전용 카드로 만들어, 쓴 돈을 뺀 남은 금액만 계산 표에 반영했다. | [PR #30](https://github.com/BakedNut/MyWorkspace/pull/30), [PR #34](https://github.com/BakedNut/MyWorkspace/pull/34) |

화면에서 제거된 동작도 변경 배경으로 기억한다. 기존 브라우저 데이터 가져오기 UI는 제거했고, WOL은 패킷 전송 결과까지 표시한다. 바로가기 저장은 보드의 revision을 확인하며, 충돌 처리와 파비콘 상태 계약은 [FE 안내](FE/README.md#바로가기)와 [BE 안내](BE/README.md#바로가기-api)에 정리돼 있다.

## GitHub에서 작업하는 방식

1. 원격 `develop`을 확인하고 `feature/<작업명>`으로 분기한다. 수정 범위를 화면이나 기능 단위로 나누고 커밋 제목·본문은 한글로 쓴다. 유형은 `feat`, `fix`, `refactor`, `docs`, `test`처럼 소문자로 쓰고 이슈가 없으면 번호를 생략한다.
2. 변경 범위에 맞는 검증을 실행하고 기능 브랜치를 푸시한다. GitHub에서 `feature/* → develop` PR을 열고 템플릿의 **변경 내용·검증·남은 작업**을 채운다. 리뷰와 CI 결과를 확인한 후 사용자 지시에 따라 병합한다.
3. 출시 PR의 리뷰에서 별도 수정이 필요하면 원인별 `feature/fix-*`를 `develop`에서 분기한다. 수정·검증 → 커밋·푸시 → GitHub 수정 PR → 리뷰·병합 순으로 진행한다. 출시 PR에서 수정이 포함된 것을 확인한 뒤 해당 스레드를 Resolve 한다. 같은 기능 PR에서 바로 수정하는 경우에도 커밋·푸시 후 Resolve 한다. 새 리뷰 코멘트는 기존 리뷰 형식을 따른다.
4. 출시할 때 `develop → main` PR을 열어 검토한다. PR #3과 #8은 사용자 요청에 따라 스쿼시 병합했다. `main`은 배포 기준이며 출시 PR 병합과 운영 배포는 사용자 지시에 따라 진행한다.

스쿼시 병합 후 두 브랜치의 내용이 같아도 커밋 SHA는 다를 수 있다. 코드 차이는 `git diff origin/main origin/develop`, 각 브랜치의 이력은 `git log --first-parent <branch>`로 확인한다. PR #3 이후에는 기존 `develop` 이력을 보존하면서 `main`을 병합 커밋으로 반영한 사례가 있다(`1dd98f7`).

## 로컬에서 실행하고 검증하기

Node.js 22.12 이상인 22.x와 Java 21을 사용한다. 루트에서 다음 명령으로 목업 화면을 실행하고 `http://127.0.0.1:4173/`을 연다.

```sh
npm --prefix FE ci
VITE_API_MODE=mock npm --prefix FE run dev
```

실제 API 모드는 같은 출처에서 FE와 `/api`를 제공해야 한다. Vite에는 API 프록시 설정이 없으며, 운영·테스트 Nginx가 이 연결을 담당한다. 로컬 BE 실행에 필요한 DB·환경변수는 [README의 실제 API 실행 절차](README.md#4-실제-api-실행하기)를 참고한다.

```sh
npm --prefix FE test -- --maxWorkers=1
npm --prefix FE run typecheck
npm --prefix FE run lint
VITE_API_MODE=rest npm --prefix FE run build
./BE/mvnw -f BE/pom.xml clean verify
```

FE CI는 lint·타입 검사·테스트·빌드를 실행한다. BE CI는 기본 H2 테스트, 별도 MySQL 8.4 통합 테스트, Python 배포 도구 회귀 테스트를 실행한다. 화면 변경은 영향을 받는 조작을 PC·모바일 브라우저에서 확인한다. 테스트 수나 결과를 기록할 때는 실제 실행한 커밋과 환경을 함께 적는다. [개발·검증 명령](docs/development.md)

## 테스트 배포와 운영 배포

| 환경 | 경로 | DB |
| --- | --- | --- |
| 운영 | LXC 201 Nginx Proxy Manager(HTTPS) → LXC 200 Nginx(80) → Spring Boot(8080) | LXC 202의 `myworkspace` |
| 테스트 | LXC 200 테스트 웹(8088) → 테스트 Spring Boot(8081) | LXC 202의 `myworkspace_preview` |

- **테스트** — 테스트할 기능 브랜치의 JAR·FE를 같은 커밋에서 다시 빌드한 뒤 Proxmox 호스트에서 `BE/deploy/preview.py`를 사용한다. 테스트 DB 확인과 제공 파일 검증이 포함된다. 사용자가 반복 검증하는 동안 수정본을 같은 테스트 포트에 올렸고, 테스트 종료 요청을 받으면 테스트 서비스 두 개를 중지했다.
- **운영** — 출시 지시에서 지정한 커밋을 빌드한다. PR #8 출시에서는 스쿼시로 생성된 `main` 커밋 `2dd138a`를 빌드해 LXC 200에 올렸다. 운영 DB 백업·격리 복원을 확인하고 `BE/deploy/deploy.py`로 배포한 뒤 서비스, `/api/health`, `/api/health/deployment`, JAR의 `git.properties`, 웹의 `build-info.json`과 주요 화면을 확인했다. 이는 해당 시점의 기록이며, 현재 구동 버전은 실제 배포 환경에서 대조한다.
- **설정과 비밀정보** — HTTPS 도메인과 접근 제어는 운영 NPM·환경 설정에서 확인한다. 허용된 내부망·Tailscale 경로의 자동 입장은 신뢰 프록시와 실제 클라이언트 IP 설정에 의존한다. 환경 파일, SSH 키, 비밀번호, iCloud 앱 전용 암호, Proxmox 토큰, DB 및 암호화 키 백업은 저장소와 PR에 올리지 않는다.

실제 배포와 복구의 상세 명령은 [LXC 배포 안내](docs/deployment.md), iCloud·OTP·WOL과 접속 설정은 [사용·운영 안내](docs/backend-operations.md), 화면 변경의 맥락은 [디자인 문서](docs/design.md)를 참고한다.
