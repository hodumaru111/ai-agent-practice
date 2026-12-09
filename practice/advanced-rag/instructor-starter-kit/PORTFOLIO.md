# My Safety AI Assistant — Chapter 01 Portfolio

## 1. 목적
- 안전대(추락방지) PDF 1건을 근거로 질문에 답하는 RAG PoC의 **기준선(baseline)** 확보
- 공유 Supabase 환경에서 **개인 스키마와 개인 DB 계정만** 사용하도록 저장·검색 경로 분리

## 2. 아키텍처
```
React UI (src.jsx)
   │  POST /api/query  (기본 MOCK, LIVE는 토큰 + LIVE_ENABLED=1)
   ▼
FastAPI (api/index.py)
   │  LangGraph: route → retrieve → regulation | prevention → END
   ▼
retrieve ── OpenAI Embeddings ── 개인 스키마 벡터 검색 함수 (psycopg, Top-4)
   ▼
specialist (Chat 모델) → answer + sources + usage
```
- 관측: LangSmith 로컬 프로젝트에서 route / retrieve / specialist / ChatOpenAI 노드 Trace 확인

## 3. 변경 파일
| 파일 | 변경 내용 |
|---|---|
| `src.jsx` | 제목 개인화, 배경색 변경, "검색 후보 근거" 섹션(출처·페이지 목록) 추가 |
| `scripts/personal_db.py` (신규) | 개인 DB 계정과 개인 스키마 전용 upsert / match 모듈. 계정이나 스키마가 다르면 연결 거부 |
| `scripts/ingest.py` | `RAG_DB_BACKEND=personal`일 때만 개인 저장소 사용. 테스트용 주입 DB는 항상 우선 |
| `api/index.py` | 비하이브리드 검색에 개인 저장소 분기 추가 (응답 필드 검증 포함) |

- 기존 API 계약(요청·응답 형식, 인증, MOCK 동작)은 바꾸지 않음
- 전환 스위치는 `.env`가 아니라 **터미널 환경변수로만** 설정 (테스트 오염 방지)

## 4. 데이터·모델·검색 설정
| 항목 | 값 |
|---|---|
| 데이터셋 | 안전대 PDF 1건 (3페이지) |
| 청킹 | 페이지 단위, 1000자 / step 800 → 3 chunks |
| 임베딩 | text-embedding-3-small (1536차원) |
| 유사도 | 1 − cosine distance |
| Top-K | 4 (청크가 3개라 사실상 전체 반환) |
| 적재 비용 | 임베딩 호출 1회, DB 쓰기 1회 |
| 출력 토큰 상한 | 기본 800, L03 재실험 2000 |

## 5. 기준선 결과 (LIVE, 부분 baseline)
| ID | 질문 유형 | 검색 결과 (유사도) | 인용 | 결과 | 원문 대조 | 비고 |
|---|---|---|---|---|---|---|
| L01 | 점검사항 | p3 .55 / p1 .45 / p2 .44 | p3 | PASS | 원문 일치 | 입력 1381 / 출력 496 tokens |
| L02 | 죔줄 교체 | p3 상위 | p3 | PASS | 원문 일치 | 총 11.79s (retrieve 6.21s / LLM 5.08s) |
| L03 | 복합 질문 | 정상 검색 | p3 | FAIL → **PASS** | – | 800: 총 2185 토큰(출력이 상한 800 소진) → 빈 답변 / 2000: 총 2355 토큰, 답변 생성, 17.33s |
| L04 | 범위 밖(날씨) | .03 ~ .08 | – | PASS (abstain) | – | 근거 없음으로 답변 보류 |

### 라우팅 확인 (LangSmith)
| 질문 유형 | 기대 route | 실제 route |
|---|---|---|
| 착용 전 점검사항 (예방) | prevention | prevention ✅ |
| 법적 의무 규정 (규정) | regulation | regulation ✅ (자료에 법령 근거 없음을 밝히고 답변) |

### 관찰
- 검색은 실행마다 안정적이고, 생성 결과는 실행마다 달라짐
- 청크가 3개뿐이라 Hit@4는 의미 있는 지표가 아님
- retrieve 단계가 4.7 ~ 10.1s로 편차가 크고, 응답 지연의 큰 비중을 차지
- reasoning 모델은 출력 토큰 상한이 낮으면 **오류 없이 빈 답변**을 반환하므로, 답변 길이 검사가 필요함
- 30문항 dev set 기준선은 강사 안내 후 진행 (HOLD)

## 6. 실패와 복구
| 문제 | 원인 | 복구 |
|---|---|---|
| 개인 테이블 쓰기 권한 오류 (must be owner) | SQL Editor가 관리자 계정으로 객체를 생성함 | 테이블·함수 소유자를 개인 계정으로 이전. 이후 개인 객체는 SQL Editor로 만들지 않음 |
| pytest 19건 실패 + 실DB에 테스트 행 기록 | `.env`의 백엔드 스위치가 테스트에 유출됨 | `.env`에서 제거, 주입 DB 우선 가드 추가, 테스트 행 삭제 → 350 passed |
| Swagger에서 LIVE 403 | Swagger UI는 이름이 `Authorization`인 헤더 파라미터를 보내지 않음 (OpenAPI 규칙) | API 계약을 유지하고 PowerShell과 React UI로 LIVE 검증 |
| 붙여넣기 후 IndentationError | 에디터가 첫 줄에만 들여쓰기를 추가함 | 공백 표시로 확인 후 수정 |
| L03 빈 답변 | reasoning 토큰이 출력 상한(800)을 모두 소진함 (LangSmith에서 확인) | `CHAT_MAX_TOKENS` 2000으로 재실험해 답변 생성 확인. 기본값 변경은 비용 검토 후 결정 |

## 7. 테스트·빌드
- pytest: **350 passed**
- 프런트 build: 성공
- 회귀: MOCK regulation / prevention 라우팅, 잘못된 입력 422, 토큰 없는 LIVE 요청 403 확인
- LIVE: PowerShell 응답, React UI 근거 목록(p3/p1/p2), LangSmith Trace(라우팅 2종, L03 800/2000 비교) 확인
- 원문 대조: L01·L02 답변의 점검 항목·교체 조건이 PDF 3페이지 원문과 일치

## 8. 배포
| 환경 | 커밋 | 확인 결과 |
|---|---|---|
| Vercel Preview (`day1-ui`) | d2d2b4d | `/api/health` ok, MOCK prevention, 근거 없음 표시, 토큰 없는 LIVE 요청 403 |
| Vercel Production (Preview 승격) | d2d2b4d | 위와 동일, 제목·배경 변경 반영 |

- Preview·Production 모두 MOCK 전용 (`LIVE_ENABLED=0`, OpenAI 키와 POC_TOKEN 미등록)
- Preview는 Vercel 배포 보호(로그인)가 적용됨
- PR: hodumaru111/ai-agent-practice #1 (강사 리뷰 대기, 미병합)

## 9. 다음 개선
- 청킹: 페이지 경계를 넘는 overlap, 불필요한 꼬리 청크 제거, 문장·토큰 단위 분할
- 데이터 확장 후 Hit@K, MRR 등 검색 지표 재측정
- 출력 토큰 기본값 상향 여부 결정, 빈 답변 감지·재시도 로직 추가
- retrieve 지연 편차(4.7 ~ 10.1s) 원인 분석 (임베딩 호출과 DB 왕복을 나눠서 측정)
- Swagger 테스트용 HTTPBearer 보안 스킴 도입 검토 (API 계약 영향 확인 후)