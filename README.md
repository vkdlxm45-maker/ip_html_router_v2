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

- 관리자 http://localhost:8794/manage 에서 admin과 .dev.vars의 ADMIN_PASSWORD 값으로 로그인합니다.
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
2. 방문자 주소 뒤에 /manage를 붙이면 관리 화면이 열립니다. /manage/ 하위 경로는 관리 API 전용입니다. 방문자 HTML은 CSP sandbox로 격리되어 쿠키와 로컬 스토리지 접근 등이 제한됩니다.
3. npx wrangler d1 migrations apply DB --remote 로 초기화합니다. 로컬 데이터와 기존 Supabase 데이터는 이전되지 않습니다.
4. npx wrangler secret put ADMIN_PASSWORD 로 긴 무작위 영문 숫자 비밀번호를 등록하고 npx wrangler deploy 로 배포합니다. HTTPS를 강제하고 관리 경로 전체에 Cloudflare Access를 추가하는 것을 권장합니다. Access 정책은 별도 설정입니다.
5. 기본 HTML을 수정하고 실제 IP별 응답, 로그, 관리자 인증을 확인한 뒤 트래픽을 연결합니다. 방문자 응답을 공용 캐시하는 규칙을 사용하지 마세요.

## 이미지 관리

R2 버킷 ip-html-router-v2-images를 IMAGES로 연결합니다. 공개 버킷 설정은 필요하지 않습니다.
관리자 화면의 이미지 관리에서 JPG, PNG, WebP를 한 번에 여러 장 선택하거나 끌어 놓습니다.
원본은 파일당 20MB까지 받습니다. 브라우저에서 긴 변을 1,920px 이하로 축소하여 정적 WebP로 변환합니다.
500KB를 목표로 최대 네 번 압축하며 결과 크기가 원본보다 커질 수도 있습니다. 애니메이션은 유지되지 않습니다.
원본은 업로드하지 않습니다. 복사한 /images/ 주소는 로그인 없이 공개되며 IP 규칙 및 접속 로그 대상에서 제외됩니다.
삭제하면 기존 링크도 사용할 수 없습니다. 로컬 서버에서 node images-smoke.mjs로 동작을 확인합니다.
