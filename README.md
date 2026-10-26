# MiniMed Growth Engine

**English** · [한국어](#한국어)

## English

A research dashboard that links MiniMed's public filings and product disclosures to analyze reported results, issue a versioned quarterly reference forecast, and compare it with user scenarios. It is a standalone project: front end (React + Vite), local API, collectors, model and tests. It runs locally without MongoDB or any API key; an AI key is only needed for the AI filing-extraction feature.

> The current model (1.6.0, policy reference-1.2) uses reviewed **Q1 FY27** results as its baseline. Forecast ranges are model outputs under stated assumptions, not a validated investment forecast.

### Quick start

Requires Node.js 22.13+ and npm.

```sh
git clone https://github.com/Hye-Seung-Kim/minimed-research-engine.git
cd minimed-research-engine
npm ci
cp .env.example .env      # then edit .env (see below)
npm run dev
```

- App: http://127.0.0.1:5173/ (analysis `#analysis`, forecast `#forecast`, research `#research`)
- API health: http://127.0.0.1:4100/api/minimed/health

For a production-style run serving the built app and the API on one port: `npm run build && npm start`, then open http://127.0.0.1:4100/.

### Public deployment (read-only)

The Vercel site serves the front end and proxies `/api/minimed/*` to the API on Render (`vercel.json`). The Render service (`render.yaml`) runs with `MINIMED_READ_ONLY=1` and no AI key: viewing, forecasts and the scenario lab work; edits, approvals and AI extraction return 403 (use a local run for those). On each start it loads `deploy/demo-state.json`, so the public numbers match the local demo. After changing local data, refresh it with `node scripts/export-demo-state.mjs` and commit the file.

### Testing the AI features: put your API key in `.env`

The AI filing extraction (Evidence room → **Filing extraction & review**) needs an API key. **Put the key in the project's `.env` file** (it is git-ignored and read only by the server; never put it in source code, chat or a `VITE_` variable):

```sh
# .env
ANTHROPIC_API_KEY=sk-ant-...        # Claude (default provider)
# ANTHROPIC_MODEL=claude-sonnet-5-5 # optional, this is the default

# Or use OpenAI instead:
# AI_PROVIDER=openai
# OPENAI_API_KEY=sk-...
# OPENAI_MODEL=<a model that supports structured outputs>
```

Then restart the server (`npm run dev` or `npm start`) and check that it picked up the key:

```sh
curl -s http://127.0.0.1:4100/api/minimed/health   # "aiConfigured": true, "aiProvider": {...}
```

To make one real extraction call and compare it with the reviewed reference values (writes a report under `output/ai-check/`, never approves data):

```sh
node --env-file-if-exists=.env scripts/check-ai-extraction.mjs --provider anthropic
node --env-file-if-exists=.env scripts/check-ai-extraction.mjs --source q4 --period 'Q4 FY26' --provider anthropic
```

Without a key everything else works, and **Open manual review** gives the same review workflow with empty fields.

**How it works:** the AI only drafts values with exact quotes. Deterministic checks then verify that each quote is in the source block, the number is in the quote, units are correct, product revenues sum to total (±$2m) and total matches SEC data (±$1m). Nothing enters the dataset until an analyst adds a review note, acknowledges the source review and approves. Approved imports are stored as an immutable ledger and replayed on startup; issued forecasts are never rewritten.

**Live Claude results (20 Oct 2026, `claude-sonnet-5-5`):** Q1 FY27 release 9/11 reference metrics exact on the first run (two extra-week bounds had unit `%` instead of percentage points and were blocked by the unit check); after one unit rule, Q4 FY26 10/10 and Q1 FY27 rerun 11/11. Zero fabricated values in all runs. Two documents are a smoke test, not an accuracy estimate. Details: [docs/ai-filing-review.md](docs/ai-filing-review.md).

### Forecast verification status (as of 2026-10-20)

- **No issued forecast can be scored yet**: all six stored forecasts target Q2 FY27 or later, which is not yet reported. This is "awaiting results", not 0% accuracy.
- Pre-registered Q2 FY27 forecast: median **$829.06m**, 90% range **$788.49m–$875.23m**; frozen with hashes and SEC data in a [commit](output/verification/2026-10-20/verification.md) before the release.
- FY27 median $3,394.6m (90% range $3,225m–$3,572m); company guidance (~$3,430m) sits at the 66th percentile.
- One retrospective check (Q4 FY26 → Q1 FY27, cutoff 2026-06-03): $892.8m forecast vs $843.0m actual (5.9% error, outside the range). About $30m of the miss comes from seasonality that could not be estimated from the three quarters public at the time; reproduce with `node scripts/diagnose-backtest.mjs`.

### Commands

```sh
npm test            # unit and API tests (no external calls)
npm run lint
npm run build
npm run validate    # walk-forward validation report
node scripts/verify-issued.mjs   # score issued forecasts against new SEC actuals
npm run demo:check  # read-only check of a running server against the presentation numbers
npm run demo:seed   # load saved live Claude runs as review drafts (no AI call, no approval)
```

### Main `.env` settings

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | Claude key; model defaults to `claude-sonnet-5-5` |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Optional OpenAI alternative (model required) |
| `AI_PROVIDER` | `anthropic` or `openai`; if unset, the first provider with a key (Anthropic first) |
| `SEC_USER_AGENT` | SEC request identity; include a real contact email |
| `MINIMED_REFRESH_HOURS` | Scheduled source refresh, default `6`; `0` disables |
| `PORT` | API port, default `4100` |

More: [architecture](docs/minimed-architecture.md) · [runbook](docs/minimed-runbook.md) · [forecast validation](docs/forecast-validation.md) · [research workflow](docs/research-workflow.md)

---

## 한국어

공개 공시와 제품 자료를 연결해 MiniMed의 실제 실적을 분석하고, 분기별 기준 예측과 사용자 시나리오를 비교하는 연구용 대시보드입니다.

MiniMed 관련 프런트엔드, API, 수집기, 계산 모델, 테스트만 포함한 **독립 프로젝트**입니다. MongoDB Atlas나 AI API 키 없이 로컬에서 실행할 수 있습니다.

> 현재 모델은 검토된 **Q1 FY27** 실적을 기준으로 합니다. 예측 범위는 모델 가정하의 결과이며, 정확도가 검증된 투자 예측 서비스는 아닙니다. 새 공시 발견과 모델 반영은 구분합니다.

![Analysis dashboard](docs/minimed-analysis.jpg)

## 빠른 시작

**필수 환경:** Node.js 22.13 이상, npm. `.nvmrc`는 Node 22를 지정합니다.

```sh
git clone https://github.com/Hye-Seung-Kim/minimed-research-engine.git
cd minimed-research-engine
npm ci
npm run dev
```

비공개 저장소이므로 저장소 접근 권한이 있는 GitHub 계정으로 인증해야 합니다.

- 앱: http://127.0.0.1:5173/
- 분석 화면: http://127.0.0.1:5173/#analysis
- 예측판: http://127.0.0.1:5173/#forecast
- 가설 조사: http://127.0.0.1:5173/#research
- API 상태: http://127.0.0.1:4100/api/minimed/health

`npm run dev`는 프런트엔드와 API를 함께 실행합니다. 처음에는 포함된 공개 데이터 스냅샷을 읽습니다. `/minimed` 주소도 호환됩니다. 종료는 `Ctrl+C`입니다.

## 구현된 기능

| 화면 | 내용 |
|---|---|
| Analysis dashboard | 실제 매출 추이, 분기/연간 구분, 제품별 매출 변화, CGM 매출 비중·결합률, 경쟁사 공시 비교 |
| Forecast | 8분기 기준 예측, 매출 범위·EBITDA 마진, 예측 수정 이력, 향후 실제 실적과의 오차 비교, 출처·발표일·회계기간·통화 기준을 확인한 회사 가이던스 및 수동 컨센서스 비교, 충격 가정별 예측 범위 비교 |
| Scenario lab | 5,000–10,000경로, 4–8분기 Monte Carlo 시뮬레이션, 가정 조절, 하방 확률·성장 기여도 |
| Research workspace | 투자 가설, 근거·반대 근거, 기각 조건, 조사 작업, 시나리오 연결, 관측 지표 재검토 알림 |
| Evidence room | 지표 원문·단위·기간·공시 링크, 수집 상태, 공개 앱 리뷰의 정성적 분류 |
| Product timeline | FDA 허가, 상용 출시, 보험 적용 확대, 센서 연동 관련 발표 구분 |
| Model validation | 공개일 기준 walk-forward, 단순 기준모형 비교, MAE·RMSE·MAPE·편향·구간 점수, 분기별 출처와 검증 건수, JSON 내보내기 |
| Saved scenarios | 이름별 저장, 최대 3개 비교, 고정 데이터·시드에 의한 재현, JSON 내보내기 |

![Forecast board](docs/minimed-forecast.jpg)

화면 예시는 수동 갱신 모드에서 촬영했습니다. 기본 실행은 6시간 자동 갱신입니다.

## 데이터와 자동 갱신

| 출처 | 용도 |
|---|---|
| MiniMed SEC 10-K·10-Q와 실적 발표 | 매출, 제품별 매출, NPS, CGM 결합률, 사용자 수, 비용 |
| SEC Company Facts·Submissions | 구조화 공시 대조, 분기 매출 이력, 새 공시 발견 |
| Insulet·Dexcom SEC Company Facts | 경쟁사 회사 매출과 전년 동기 성장 비교 |
| openFDA 510(k) | 제품 허가 확인 |
| MiniMed 공식 발표 | 출시·보험 적용·센서 연동 시점 |
| Apple US 공개 리뷰 RSS | Flex 앱 경험의 정성적 분류; 재무 예측에 직접 투입하지 않음 |

초기 스냅샷에는 핵심 출처 11개, 경쟁사 출처 2개, 운영·재무 지표 49개, 리뷰 38개가 있습니다. 갱신에 따라 개수는 달라질 수 있습니다. 회사명과 SEC 식별자를 함께 검증하고, 원문 해시와 출처를 보존합니다.

서버 실행 중 기본 **6시간마다** 자료를 확인합니다. 앱의 **Refresh data & forecast**로 바로 갱신할 수도 있습니다. 브라우저를 닫아도 서버가 실행 중이면 작동하지만, 컴퓨터 절전·종료 중에는 작동하지 않습니다.

```sh
cp .env.example .env
# .env의 SEC_USER_AGENT를 실제 연락 가능한 이메일을 포함하도록 수정
npm run data:sync
```

- 새로운 재무 입력·모델 이벤트·정책·모델 버전이 들어오면 기준 예측을 새 버전으로 저장합니다.
- HTML 또는 리뷰만 바뀌면 기존 재무 예측을 유지합니다.
- 수집 실패 시 가능한 마지막 정상 자료를 유지하며 stale/unavailable 상태를 표시합니다.
- 새 10-Q·10-K·정정 공시·8-K는 검토 대기에 표시합니다. 제품별 지표의 추출·매핑을 검토하기 전에는 새 분기 기준으로 자동 승격하지 않습니다.
- CLI 갱신 후 이미 실행 중인 서버는 재시작해야 합니다. 앱 내 갱신은 즉시 반영됩니다.
- `npm run data:sync -- --bundle`은 검토한 수집본을 저장소의 초기 스냅샷으로 갱신합니다.

SEC 이용 기준: [EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces). 외부 서비스는 요청을 제한하거나 응답 형식을 바꿀 수 있습니다.

## 환경설정

실제 비밀키는 `.env`에만 저장합니다. `.env`와 로컬 데이터베이스는 Git에서 제외됩니다.

| 변수 | 기본값 / 역할 |
|---|---|
| `PORT` | API 포트, 기본 `4100` |
| `SEC_USER_AGENT` | SEC 요청 식별자. 실제 연락처를 포함해 설정 권장 |
| `MINIMED_REFRESH_HOURS` | 기본 `6`; `0`이면 자동 갱신 끔, `1–168`시간 설정 가능 |
| `MINIMED_DATA_DIR` | 로컬 데이터 폴더, 기본 `.minimed` |
| `MONGODB_URI` | 선택 사항. 설정하면 SQLite 대신 MongoDB 사용 |
| `MONGODB_DB` | 기본 `minimed_growth_engine` |
| `AI_PROVIDER` | 선택 사항. `anthropic` 또는 `openai`. 비우면 키가 있는 쪽을 쓰며, 둘 다 있으면 Anthropic |
| `ANTHROPIC_API_KEY` | 선택 사항. 공시 추출·공개 자료 주석 생성용 Claude API 키. **AI 기능 테스트 시 `.env`에 입력** |
| `ANTHROPIC_MODEL` | 기본 `claude-sonnet-5-5` |
| `OPENAI_API_KEY` | 선택 사항. OpenAI를 쓸 때의 키 |
| `OPENAI_MODEL` | OpenAI 사용 시 필수. 구조화 출력이 가능한 계정 내 모델 |

AI 기능은 한 공급자 계층(`server/minimed/llm.js`)을 거칩니다. Claude는 `output_config.format` 구조화 출력으로, OpenAI는 Structured Outputs로 같은 JSON 형식을 받습니다. 어느 쪽이든 결과는 같은 인용·산술·SEC 검사를 통과해야 합니다. AI 주석은 키와 모델을 모두 설정하고 사용자가 실행 버튼을 눌렀을 때만 호출합니다. 출력은 검토 대상으로 취급하며 모델 가정을 자동 변경하지 않습니다. MongoDB 연결을 설정한 뒤 접속이 실패하면 시작 오류가 표시되며 SQLite로 조용히 전환하지 않습니다. SQLite에서 MongoDB로 기존 자료를 자동 이전하지 않습니다.

개발 모드에서 프런트엔드 변경은 자동 반영되며, 서버와 공유 모델 변경은 API를 자동 재시작합니다. 환경설정 변경 후에는 직접 재시작하세요. 운영 모드(`npm start`)도 코드 변경 뒤 재시작이 필요합니다. 화면·API·예측의 모델과 정책 버전이 다르면 경고가 표시됩니다. 다른 프로젝트가 기본 포트를 사용 중이라면 다음처럼 별도 포트로 실행할 수 있습니다.

```sh
PORT=4101 VITE_PORT=5174 npm run dev
```

`VITE_PORT`는 위 명령처럼 실행 환경에 지정합니다.

## 예측 검증 현황 (2026-10-20 기준)

**실제 적중률은 아직 측정할 수 없습니다.** 저장된 예측 6개는 모두 Q2 FY27 이후 분기를 대상으로 하며, 그 실적은 아직 발표되지 않았습니다. 평가 가능한 분기가 0개이므로 적중률 0%가 아니라 **실적 발표 대기**입니다.

| 구분 | 내용 |
|---|---|
| 사전 고정 예측 | Q2 FY27 매출 중앙값 **$829.06m**, 90% 범위 **$788.49m–$875.23m** (모델 1.6.0, 정책 reference-1.2, 2026-10-20 발행) |
| 고정 방법 | 예측 원본, SHA-256 해시, SEC 원본 데이터를 실적 발표 전에 [커밋](output/verification/2026-10-20/verification.md)했습니다. 로컬 해시는 변경 탐지용이며, 시점 증거는 Git 커밋 기록입니다. |
| 채점 규칙 | 발행일보다 늦은 날짜에 처음 공개된 실적만 사용합니다. 같은 분기의 예측 수정본은 독립 표본으로 세지 않습니다. 적중은 실적이 p05–p95 안에 드는 경우입니다. |

**사후 재현 검증 1건 (Q4 FY26 → Q1 FY27, 기준일 2026-06-03)**

| 항목 | 결과 |
|---|---:|
| 모델 예측 | $892.8m |
| 실제 매출 (14주 분기) | $843.0m |
| 모델 절대오차 | $49.8m (5.91%) |
| 전 분기 유지 모형 절대오차 | $6.0m (0.71%) |
| 90% 범위 $881m–$906m 포함 | 아니오 (범위 보정 전) |

오차 원인은 [진단 스크립트](scripts/diagnose-backtest.mjs)로 재현할 수 있습니다.

- 기준일에는 Q3 FY25, Q3 FY26, Q4 FY26의 3개 분기만 공개되어 있었습니다. 계절성(네 분기 모두 관측 필요)과 매출 충격 범위(연속 변화 4개 필요)를 모두 적용할 수 없었습니다.
- 추가 주 +5%는 맞게 반영했습니다. 그러나 계절적으로 강한 Q4 수준을 Q1에 이어가 13주 기준 +1.6%를 예상했고, 실제로는 공시된 추가 주를 빼면 −4.1%였습니다.
- 현재 추정한 Q4→Q1 계절 효과(−3.4%)를 사후에 적용하면 예측은 $862.5m(오차 $19.5m)입니다. 오차 약 $30m은 계절성 부재, 나머지는 기초 성장률 과대 추정입니다. 이 값은 원인 분석이며 수정된 예측이 아닙니다. 이미 결과를 아는 분기에 맞춰 모델을 고치지 않았습니다.
- 당시 범위는 가정 불확실성만 담았습니다. 과거 모형의 범위 포함 여부에는 그대로 **1건·포함 0건(0%)**으로 집계합니다. 이는 현재 매출 충격 모형의 보정 검증이나 실제 발행 예측의 적중률이 아닙니다. 적중·실패와 관계없이 같은 기준으로 집계합니다.
- 전 분기 유지 모형이 거의 맞은 것은 계절 하락과 추가 주가 상쇄된 결과입니다.
- 이 1건은 개발 중에 반복해서 확인한 사후 검증이므로 모델 성능을 입증하지 않습니다. 현재 Q2 예측은 공개 분기 7개로 계절성과 충격 범위를 모두 적용해 만들었습니다.

## 모델 해석과 현재 한계

- **Observed / Derived / Assumed / Qualitative**를 구분합니다. 원문에 없는 신규·교체 비율이나 이탈률을 관측값처럼 표시하지 않습니다.
- NPS에는 교체가 포함됩니다. 교체 수요가 사용자 수를 증가시키지 않도록 계산합니다.
- 기준 예측은 연간 총 NPS 변화의 평균을 신규 도입 성장의 잠정 대용으로 사용합니다. 확인되지 않은 경쟁 전환·소모품 가격·FX·이연 수요·비용 절감은 추가하지 않습니다.
- 정책 `reference-1.2`는 공개된 연간 제품 추세를 50% 감쇠해 반영합니다. 결합률은 로짓 추세를 따르며 8분기 뒤 69%에서 74.9%가 됩니다. CGM 사용자당 매출은 CGM/소모품 매출 비율이 감쇠된 자체 추세(연 +3.1%)를 따르도록 정하며, 그 결과는 연 −1.0%입니다. 과거에 결합률은 연 +7%p 올랐지만 CGM/소모품 비율은 연 6%만 올랐으므로, 결합률 추세만 연장하면 CGM을 과대 추정합니다. 소모품의 사용자당 매출은 설치 기반 이력이 없어 추정할 수 없으므로 고정합니다. 감쇠율 50%는 검증 결과를 보기 전에 정한 관례이며 추정치가 아닙니다.
- 기준 예측은 사용자 시나리오와 분리됩니다. 과거 예측은 보존하며, 발행 이후 공개된 검토된 실적만 평가에 사용합니다.
- 현재 검토된 제품별 이력은 **두 분기**입니다. 제품별 마진·신규/교체 분해는 충분히 보정되지 않았습니다.
- 모델 1.3은 분기 계절성을 반영합니다. 각 시점에 공개된 전체 매출 분기만 사용하고, 14주 분기는 13주 기준으로 바꿉니다. 로그 선형 추세와 합이 0인 분기 효과를 추정하며, 각 효과는 관측 수 n에 대해 n/(n+1)만큼만 반영합니다. 네 분기가 모두 관측되고 잔차 자유도가 2 이상일 때만 적용합니다. 현재 7개 분기로 추정한 값은 Q1 −1.7%, Q2 −0.4%, Q3 +0.3%, Q4 +1.8%입니다. 매출에만 적용하고 운영비에는 적용하지 않으며, 추정 오차는 예측 범위에 포함하지 않습니다.
- 유일한 검증 시점(2026-06-03)에는 매출이 3개 분기만 공개되어 계절성을 추정할 수 없습니다. 따라서 그 사례의 결과는 1.2와 같고, 계절성의 정확도 효과는 아직 측정되지 않았습니다.
- 모델 1.4부터 예측 범위에 분기 매출 충격을 더합니다. 1.4의 "카이제곱 90% 상한 2.96%"라는 설명은 틀렸습니다. 독립 검토에서 실제 포함률은 58%였습니다. 모델 1.5는 같은 분기, 계절 추정, 차분을 그대로 시뮬레이션해 추정치와 실제 변동성의 비율 분포를 구합니다. 이 분포로 90% 상한(5.38%, 시뮬레이션 포함률 90.5%)을 계산하고, 경로마다 변동성을 새로 뽑아 변동성 추정의 불확실성까지 범위에 반영합니다. 독립 가우스 충격을 가정하면 1~8분기 범위의 포함률은 89~90.5%입니다. 이 가정이 맞는지와 실제 예측 적중률은 검증되지 않았으므로 상태는 `uncalibrated`입니다. 중앙값은 거의 그대로입니다(−0.02~+0.27%).
- 연간 가이던스는 같은 시뮬레이션 경로로 만든 연간 합계 분포와 비교합니다. FY27 모델 중앙값은 $3,394.6m(90% 범위 $3,225m–$3,572m)이고, 회사 가이던스 약 $3,430m은 66번째 백분위로 범위 안에 있습니다. 새 분기 실적이 공개되면 해당 분기는 실적으로 고정하고, 저장된 분포가 화면의 실적 구성과 다르면 그 분포를 쓰지 않습니다. 차이를 가정별로 분해한 표와 가이던스에 도달하려면 각 가정이 얼마여야 하는지도 함께 보여줍니다.
- 모델 1.1은 현재 공시 달러 기준을 유지하고 과거 FX 조정값을 미래 매출에서 재차 빼지 않습니다.
- 모델 1.2는 추가 주(53주 회계연도의 Q1)를 대칭으로 처리합니다. 기준 분기에서 빼는 효과를 예측 대상이 14주 분기이면 다시 더합니다. 회계연도는 4월 마지막 금요일에 끝나며, 다음 53주 연도는 FY32입니다. 현재 8분기 예측은 바뀌지 않습니다.
- 유일한 검증 사례(Q4 FY26 → 14주 Q1 FY27)의 절대오차는 모델 1.1의 $7.29m에서 1.2의 $49.8m으로 커졌고 90% 범위 밖입니다. 1.1의 작은 오차는 누락된 추가 주와 다른 오차가 상쇄된 결과였습니다. 남은 과대예측 중 약 $30m은 당시 추정할 수 없던 Q4→Q1 계절 하락 때문입니다(위 [예측 검증 현황](#예측-검증-현황-2026-10-20-기준) 참고). 전 분기 유지 모형의 오차는 $6.00m입니다.
- SEC 독립 분기와 누적 기간 차이로 전체 매출 이력은 7개 분기입니다. 제품별 운영 이력은 2개 분기이며, 구조 모형의 1분기 검증은 1건입니다. 2–8분기 정확도는 측정되지 않았습니다.
- 교체 비중 35–75%, 분기 이탈률 0.5–1.5%의 구조 가정 스트레스는 별도 표로 제공합니다. 확률 구간으로 해석하지 않습니다.
- 앱 리뷰와 경쟁사 매출은 분석 맥락입니다. 리뷰 수를 판매량으로, 경쟁사 전체 매출을 펌프 시장 점유율로 해석하지 않습니다.
- MongoDB Atlas는 자격증명이 없어 검증하지 않았습니다. AI 추출은 Claude로 실제 공시 1건만 확인했습니다(아래 참고). 정확도 추정치가 아닌 동작 확인입니다. OpenAI 요청은 HTTP 429로 거절되었습니다.

검증 화면의 기준은 최소 연속 8분기 이력, 서로 다른 8개 예측 시점, 과거 모형 범위 관측 20건, 동일 사례에서 단순 모형보다 낮은 절대오차입니다. 이 기준은 검토를 위한 최소 조건이며 통계적 신뢰도를 보장하지 않습니다. 현재 상태는 **Insufficient evidence**입니다.

SEC 매출 이력만 별도로 갱신하려면 `npm run data:history`를 사용합니다. `-- --bundle`을 붙이면 초기 스냅샷도 갱신합니다. 제품별 기준 분기는 자동 승격하지 않습니다. 실행 중 서버는 CLI 갱신 뒤 재시작하세요. 전체 수집 `data:sync`와 앱 내 갱신도 새 매출 이력을 추출합니다.

`npm run validate`는 현재 스냅샷으로 계산한 결과를 `output/validation/`의 JSON에 기록합니다. 앱에서 실행한 검증은 저장소에 남으며 `/api/minimed/validation/export`로 해당 결과와 원본 스냅샷을 함께 받을 수 있습니다. 새 SEC 분기 매출이 공개되면 발행된 예측의 오차를 자동 계산하며, 모델·정책 버전과 예측 기간을 섞지 않습니다. 상세 결과와 설계는 [예측 검증 기록](docs/forecast-validation.md)에 있습니다.

다음 우선순위는 제품별 과거 이력, 신규/교체 비율과 비용 데이터를 확충하는 것입니다. 단순 모형을 이기는지 확인하기 전에는 예측 범위를 보정 완료로 표시하지 않습니다.

## 검사 및 빌드

```sh
npm test
npm run lint
npm run build
npm run validate
node scripts/diagnose-backtest.mjs   # 사후 검증 오차 원인
node scripts/verify-issued.mjs       # 발행된 예측 채점과 고정 기록
```

자동 테스트는 수치 보존, 고정 시드 재현, 미래 정보 제외, 수집 실패 처리, 회사 식별, 예측 버전 관리, 자동 갱신, API·SQLite 저장을 검사합니다. 테스트는 외부 API에 접속하지 않으며 임시 로컬 포트를 사용합니다. GitHub Actions에서도 동일 검사를 실행합니다.

로컬에서 빌드 결과와 API를 함께 제공하려면:

```sh
npm run build
npm start
```

http://127.0.0.1:4100/ 에서 실행됩니다. `npm run preview`는 정적 화면 미리보기이며 API 전체 실행을 대신하지 않습니다.

이 저장소 업로드는 공개 웹 서비스 배포가 아닙니다. 서버는 기본적으로 루프백 주소에서만 요청을 받습니다. 외부 운영 배포에는 인증, HTTPS, 접근 정책, 영구 저장소와 백업, 작업 스케줄러 구성이 추가로 필요합니다.

## 구조

```text
src/minimed/           분석·예측·시나리오 React 화면
server/minimed/        공개 자료 수집, 저장소, 예측 갱신, 선택형 AI
server/index.js        로컬 API 및 빌드 파일 제공
shared/minimed/        재현 가능한 모델·예측 정책·평가·리뷰 분류
scripts/              개발 실행과 데이터 갱신
data/minimed/         초기 공개 데이터 스냅샷
tests/                모델·수집·API 테스트와 공식 자료 발췌
docs/                 상세 설계, 실행 안내, 화면
public/fonts/         Manrope 폰트와 OFL 라이선스
```

- [회의 내용을 반영한 조사 흐름·가이던스 비교·남은 한계 (English)](docs/research-workflow.md)
- [상세 설계·수식·API·제한 사항](docs/minimed-architecture.md)
- [실행·갱신·저장소 운영 안내](docs/minimed-runbook.md)

`.minimed/`에는 수집 캐시, SQLite, 저장한 실행·예측·시나리오가 생깁니다. Git에는 포함하지 않습니다. SQLite 파일 백업은 서버를 정상 종료한 뒤 수행하세요. 개별 시나리오는 앱에서 JSON으로 내보낼 수 있습니다.

공개 자료의 출처와 사용 조건은 각 제공기관에 따릅니다. Manrope 폰트의 라이선스는 [OFL-Manrope.txt](public/fonts/OFL-Manrope.txt)에 포함되어 있습니다. 원본 제안서 PDF와 다른 프로젝트의 코드·개인 파일은 이 저장소에 포함하지 않습니다.

현재 모델 `1.6.0`은 1.5의 기준 수치를 유지하며, 독립·연속·반전·큰 변동 혼합이라는 미래 충격 가정의 민감도와 저장 결과 검사를 보완합니다. 새 비교 표의 1,000경로는 표 안에서 비교하며 실제 적중률을 뜻하지 않습니다. 상세 가정과 검사 결과는 [예측 검증 기록](docs/forecast-validation.md)을 참고하세요.


## 공시 AI 추출과 승인

Evidence room의 **Filing extraction & review**에서 공시와 분기를 선택해 AI 추출 초안을 만들고, 원문·수치·단위·매출 합계·SEC 대조 결과를 검토할 수 있습니다. 수정 후 저장하고 검토 메모와 확인을 남겨야 승인됩니다. 승인된 운영 이력과 예측 기준 분기 변경은 별도 선택이며, 기준 변경에는 사용자 기반과 비용 등 필수 자료가 필요합니다. 키가 없을 때는 빈 양식으로 수동 검토할 수 있으며 AI 응답으로 표시하지 않습니다.

승인 이력은 데이터 갱신과 재시작 후에도 적용되고, 과거 예측 원본은 보존됩니다. AI 공급자는 Claude(기본)와 OpenAI 중에서 고를 수 있습니다. Claude(`claude-sonnet-5-5`)로 Q1 FY27 실적 발표문을 실제 추출한 결과, 기존 검토값 11개 중 9개가 값·단위·인용까지 일치했습니다. 나머지 2개(추가 주 효과 4%·6%)는 값은 맞았지만 단위를 `%`로 표기해 검사에서 차단되었습니다. 이 문서에 없는 4개 항목은 `not-reported`로 비워 두었고, 지어낸 값은 0개였습니다. 제품 매출 합계와 SEC 매출 대조는 모두 통과했습니다. 이후 지시문에 "4-6%는 4·6%p로 표기"라는 규칙 한 줄을 추가했습니다. 그다음 지시문 작성에 쓰지 않은 Q4 FY26 발표문을 추출한 결과, 기준값 10개가 모두 일치했고 지어낸 값은 0개였으며 검사도 모두 통과했습니다. 바로 옆의 연간 누계 열($546m)이 아니라 분기 열($146m)을 골랐고, FY27 추가 주 가이던스는 Q4 값으로 잘못 넣지 않았습니다. Q1 재실행에서는 단위 문제가 해결되어 11개 모두 일치했습니다. 공시 2건만 본 동작 확인이므로 정확도 추정치는 아닙니다([Q1](output/ai-check/anthropic-q1-fy27/report.json), [Q4](output/ai-check/anthropic-q4-fy26/report.json), [Q1 재실행](output/ai-check/anthropic-q1-fy27-unit-rule/report.json)). **AI 기능을 테스트하려면 `.env` 파일에 API 키(`ANTHROPIC_API_KEY`)를 넣고** 서버를 재시작하세요. 그 뒤 `node --env-file-if-exists=.env scripts/check-ai-extraction.mjs --provider anthropic`으로 실제 호출과 기존 검토값의 필드별 대조를 기록할 수 있고, `--provider openai`로 같은 공시를 비교할 수 있습니다. [설계·사용법·제한 사항 (English)](docs/ai-filing-review.md).
