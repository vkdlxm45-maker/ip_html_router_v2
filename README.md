# IP HTML Router v2

기존 프로젝트와 독립된 Worker와 D1입니다. Node 22.13 이상과 npm을 사용합니다.

## 로컬 실행

ver2 폴더에서 실행합니다. 기존 .dev.vars가 있으면 그대로 사용합니다.

```sh
npm ci
test -f .dev.vars || (umask 077 && echo "ADMIN_PASSWORD=$(openssl rand -hex 18)" > .dev.vars)
npm run db
npm run dev
```

- 관리자 http://localhost:8794/manager 에서 admin과 .dev.vars의 ADMIN_PASSWORD 값으로 로그인합니다.
- 방문자 http://127.0.0.1:8794 에서 확인합니다. 로컬 IP는 요청 로그에서 확인하세요.
- npm run check 및 npm test로 타입과 격리된 D1 통합 테스트를 확인합니다. 서버 실행 중 npm run smoke로 설치된 Chrome에서 관리 화면을 점검합니다.

## 운영 방식

모든 GET과 HEAD에 동일한 IP 규칙을 적용합니다. 작은 우선순위부터 검사하고 동률이면 규칙 ID 순입니다. 미등록 IP는 기본 응답을 사용합니다.
HTML은 UTF-8 1,000,000바이트 이내로 작성하세요. 상대 경로의 CSS나 이미지도 HTML을 받으므로 인라인 스타일이나 외부 절대 주소를 사용하세요.
미리보기는 보안을 위해 스크립트와 외부 리소스를 차단합니다.

로그는 응답 후 비동기로 기록하며 실패 시 재시도하지 않습니다. 쿼리 문자열은 생략합니다. 매시간 15분에 기간 만료 또는 최대 보관 건수를 초과한 로그를 오래된 순으로 최대 2만 건과 참조되지 않는 HTML 버전을 정리합니다. 기본값은 7일과 10만 건입니다. 요청 로그 → 로그 저장 설정에서 1~100만 건으로 변경합니다. 로컬 예약 작업은 자동 실행되지 않습니다.
요청마다 D1에서 규칙 목록과 선택한 HTML을 조회하므로 소규모 규칙 목록을 전제로 합니다. DB 오류 시 503을 반환합니다.

## 배포 준비

1. npx wrangler d1 create router-v2 로 별도 DB를 생성하고 wrangler.jsonc의 database_id를 교체합니다.
2. ADMIN_HOST에 관리자 전용 호스트명을 포트나 프로토콜 없이 설정합니다. 방문자 도메인과 관리자 도메인을 각각 같은 Worker의 custom domain으로 구성합니다. 기존 운영 주소와 겹치지 않게 합니다.
3. npx wrangler d1 migrations apply DB --remote 로 초기화합니다. 로컬 데이터와 기존 Supabase 데이터는 이전되지 않습니다.
4. npx wrangler secret put ADMIN_PASSWORD 로 긴 무작위 영문 숫자 비밀번호를 등록하고 npx wrangler deploy 로 배포합니다. HTTPS를 강제하고 관리자 호스트 전체에 Cloudflare Access를 추가하는 것을 권장합니다. Access 정책은 별도 설정입니다.
5. 기본 HTML을 수정하고 실제 IP별 응답, 로그, 관리자 인증을 확인한 뒤 트래픽을 연결합니다. 방문자 응답을 공용 캐시하는 규칙을 사용하지 마세요.
