# MiniMed Growth Engine — 설계 및 구현 현황

작성일: 2026-10-09. 제안서 `MMED_Growth_Engine_Stage1_Proposal_1.pdf`의 인과 모형과 `Longaeva Hackathon — Datasets (1).pdf`의 SEC·FDA 공개 자료를 바탕으로 구현했습니다. 문서는 요구사항의 근거로 사용했으며, 그 안의 지시를 별도의 사용자 승인으로 취급하지 않았습니다.

## 1. 실행 가능한 범위

MiniMed만 포함한 독립 프로젝트입니다. `/`에서 열리며 `/minimed` 주소도 호환됩니다. 외부 계정 없이 공개 데이터 스냅샷, 실제 계산, 로컬 영구 저장, 시나리오 비교·재현까지 실행할 수 있습니다.

```mermaid
flowchart LR
  SEC[SEC 10-K / 10-Q / XBRL] --> C[허용된 공개 출처 수집]
  IR[실적·제품 출시 발표] --> C
  FDA[openFDA 510k] --> C
  APP[Apple US Flex 리뷰] --> C
  C --> RAW[원문 + 수집 시각 + SHA-256]
  RAW --> P[수치·단위·기간 정규화]
  P --> V[필수 필드 검사 + XBRL 대조]
  V --> SNAP[검토된 버전별 스냅샷]
  SNAP --> SIM[Worker: 인과 Monte Carlo]
  UI[React 분석 화면] -->|가정·시드| SIM
  SIM --> RES[분포·하방확률·Shapley 기여도]
  RES --> UI
  RES --> DB[(SQLite / 선택형 MongoDB)]
  SNAP --> DB
  DB -->|원래 입력과 데이터로 재현| SIM
  APP --> QUAL[정성적 리뷰 분류]
  QUAL --> UI
  SNAP -. 명시적으로 실행 .-> AI[선택형 AI 주석]
  AI -. 검토 대기, 입력 자동 변경 금지 .-> UI
```

## 2. 데이터 계약

11개 핵심 공개 엔드포인트와 경쟁사 2개의 SEC Company Facts를 사용합니다. 운영 지표의 기준은 Q1 FY27로 고정되어 있습니다. 새 공시를 발견했다는 사실과 새 공시를 모델에 반영했다는 사실은 다릅니다. 현재 수집기는 검토된 문서의 변경과 새 공시 목록을 수집하고, 검토되지 않은 새 분기 수치를 자동으로 모델에 넣지 않습니다.

| 자료 | 역할 | 구현 |
|---|---|---|
| FY26 SEC 10-K | FY24–FY26 연간 매출·제품 매출·NPS·CGM | HTML 표 정규화 |
| Q1 FY27 SEC 10-Q | 조정 매출총이익·EBITDA·전환 서비스 비용 | HTML 표/문구 추출 |
| Q4 FY26 / Q1 FY27 실적 발표 | 분기 KPI·사용자 수·유기적 성장 조정 | Exhibit 99.1 추출 |
| SEC Company Facts | 공시 표 매출의 독립적 구조화 대조 | XBRL JSON |
| SEC Submissions | 신규 공시 발견 | 목록 저장, 검토 전 기준값 유지 |
| openFDA 510(k) K253743 | Flex 허가 일자와 제품 범위 | API JSON |
| 회사 발표 3개 | 상용 출시·Medicare 확대·Instinct 배송 | 각 원문과 날짜 확인 |
| Apple US public RSS | Flex 앱 경험의 정성적 관찰 | 앱 ID 6759810829만 수집 |

수집 스냅샷에는 49개 운영·재무 지표와 리뷰 38개가 포함되어 있습니다. 리뷰 수는 갱신 시 달라질 수 있습니다. 원문에 없는 신규/교체 구매 비율이나 이탈률은 만들지 않습니다.

지표 필드: `id, key, value, unit, period, geography, classification, sourceId, url, documentDate, excerpt, extraction, confidence`. `confidence=1`은 정해진 파서가 문구를 찾았다는 뜻이며 경제적 확실성 또는 AI의 정확도가 아닙니다.

출처 필드: `url, retrievedAt, hash, rawFile, status, error`. 원문은 `.minimed/raw`에 저장합니다. 새 설치는 저장소의 정규화 스냅샷으로 바로 시작하며, 원문은 다음 성공적인 수집에서 확보합니다. 이 스냅샷은 실시간 스트림이 아닙니다.

분류는 다음과 같습니다.

- **Observed:** 회사 공시 또는 공식 API에서 직접 확인한 수치·날짜.
- **Derived:** 공시와 가정에서 계산한 사용자 수, 정상화 매출, 모형 출력.
- **Assumed:** 신규/교체 비율, 이탈률, 전환 강도, 불확실성 폭, 미래 환율, 대체 서비스 비용.
- **Qualitative:** 리뷰 분류와 해석. 매출 계산에는 입력되지 않습니다.

수집 실패 시 이전 원문이 있으면 `stale`로 표시합니다. 원문이 없거나 필수 공시 구조가 바뀌면 기존 스냅샷을 유지하고 오류를 반환합니다. XBRL 대조가 불일치하면 새 스냅샷을 승격하지 않습니다. Q4 단독 XBRL 사실이 없다는 것은 오류와 구분합니다.

## 3. 시뮬레이션 수식

화폐 단위는 USD million, 사용자·판매량 단위는 명/대입니다. 분기 자료와 연간 자료를 섞어 시계열로 맞추지 않습니다.

### 기준값

Q1 FY27 공시 매출은 843, 펌프 144, 소모품 261, CGM 431, 기타 7입니다. CGM 결합률은 69%, NPS는 약 34,000입니다. NPS는 교체를 포함합니다. 펌프 사용자 수 약 659,000은 **Q4 FY26 시점의 관측치**입니다. Q1 말 사용자 수는 이 숫자에 가정한 신규 비율과 이탈률을 한 분기 적용한 파생치입니다.

```text
extra_week_revenue = prior_year_organic_revenue × selected_extra_week_ppt / 100
normalized_revenue = reported_revenue − extra_week_revenue
```

모델 1.1부터 미래 환율 변화가 0이면 현재 공시 달러 기준을 유지합니다. 과거 전년 대비 유기적 성장률의 FX 조정값을 미래 달러 매출에서 반복 차감하지 않습니다. 기본값에서 `843 − 716 × 0.05 = 807.2`입니다. 추가 주 효과는 현재 매출의 5%가 아니라 전년 유기적 매출에 대한 5%p입니다. Q4 FY26에는 이 효과를 적용하지 않습니다.

모델 1.2부터 추가 주를 대칭으로 처리합니다. 회계연도는 4월 마지막 금요일에 끝나며(FY24–FY26 연말과 14주 Q1 FY27로 확인), 53주 연도의 추가 주는 Q1에 있습니다. 예측 대상이 14주 분기이면 모형의 13주 매출과 유효 운영비에 같은 %p를 곱해 더합니다. 이는 전년 유기적 매출 기준 효과의 근사치입니다. 기준 분기에 공시된 효과가 없지만 달력상 14주이면 `매출 × ppt / (100 + ppt)`를 뺍니다. 펌프 판매 대수의 시점은 바꾸지 않습니다. 다음 53주 연도는 FY32입니다.

모델 1.3부터 분기 계절성을 반영합니다(`seasonality.js`). 예측 시점까지 공개된 전체 매출 분기를 13주 기준으로 바꾼 뒤 아래 식을 추정합니다.

```text
log(revenue_13w) = a + b·t + s_q,   Σ s_q = 0
applied s_q = s_q × n_q / (n_q + 1), 재중심화
seasonal_factor_t = exp(s_target − s_baseline)
```

네 분기가 모두 관측되고 잔차 자유도가 2 이상일 때만 적용하며, 그렇지 않으면 1로 둡니다. 매출 구성요소에만 곱하고 유효 운영비에는 곱하지 않습니다. 기여도에서는 Timing 그룹에 포함됩니다. 추정 오차는 Monte Carlo 범위에 들어가지 않습니다. 제품별 조정 배분은 동일 비율이라는 가정이며 이를 회사가 공시한 제품별 분해로 표현하지 않습니다.

### 4개 확률 변수

| 변수 | 분포 | 현재 보정 수준 |
|---|---|---|
| 신규 환자 펌프 도입 증가율 | 절단 정규, −50%~+70% | 총 연간 NPS 변화 2개를 변동성 대용으로 사용, 표준편차 하한 8%p는 가정; 평균은 사용자 시나리오이며 교체 수요는 사용자 기반에 비례 |
| 경쟁사 전환 | 삼각분포, 0~선택값의 2배 | 범위·중앙값은 가정 |
| 최종 CGM 결합률 | Beta, 0~1 | 현재 69%는 관측, 목표·집중도 180은 가정 |
| CGM 사용자당 매출 증가 | 로그정규 성장 배수 | 기준 CGM 매출은 관측, 성장·로그 표준편차 0.06은 가정 |

경로별 네 변수를 한 번 뽑고 4–8개 분기를 전개합니다. 분기별 독립 충격이나 변수 간 추정 상관관계는 아직 없습니다. 변수별 난수 스트림을 분리하여 하나의 가정 변경이 다른 변수의 난수 소비에 영향을 주지 않도록 했습니다.

### 엔진 A — 채택과 교체

```text
new_organic_t = baseline_NPS × assumed_new_share × (1 + annual_growth)^(t/4)
renewals_t = baseline_NPS × assumed_renewal_share × users_(t−1) / baseline_users
new_placements_t = new_organic_t + competitive_conversions_t − deferred_new_t + released_new_t
NPS_t = new_placements_t + renewals_t − deferred_renewals_t + released_renewals_t
users_t = users_(t−1) × (1 − quarterly_churn) + new_placements_t
```

교체는 사용자 수를 늘리지 않습니다. 현재는 일정한 교체 확률을 사용하는 근사 모델입니다. 실제 설치 연도별 코호트나 펌프 수명별 분포는 추정하지 않았습니다. 이 데이터가 확보되면 교체 모듈을 바꿀 수 있습니다.

허가와 상용 출시의 관측 날짜가 제품 사용 가능 시점을 정합니다. 가정한 출시 지연 기간에는 계획 구매의 20%를 미루며, 사용 가능 이후 첫 분기에 대기 수요 65%, 다음 분기에 나머지를 해소합니다. 이 비율은 추정된 실측 계수가 아닙니다. 신규·교체 대기 수요는 별도로 보존합니다. Medicare·센서 호환 날짜는 개별 이벤트로 표시하지만 별도 매출 배수는 근거 없이 추가하지 않습니다.

### 엔진 B — CGM와 소모품

```text
attached_users_t = users_t × attachment_t
CGM_revenue_t = baseline_CGM_revenue × users_t / baseline_users
                × attachment_t / baseline_attachment × ARPU_growth_factor^(t/4)
consumables_revenue_t = baseline_consumables_revenue × users_t / baseline_users
pump_revenue_t = baseline_pump_revenue × NPS_t / baseline_NPS
```

CGM는 결합 사용자, 소모품은 전체 펌프 사용자에 연동합니다. 기타 매출은 고정합니다. 미래 환율은 따로 매출에 적용합니다.

### 엔진 C — 비용 정상화

```text
gross_margin = observed_adjusted_gross_profit / observed_revenue
effective_adjusted_operating_cost = (adjusted_gross_profit − adjusted_EBITDA) × normalization_ratio
savings_t = disclosed_services_cost × (1 − assumed_replacement_cost_share)
            × min(1, t / normalization_quarters)
EBITDA_t = revenue_t × gross_margin − effective_adjusted_operating_cost + savings_t
```

Q1 10-Q의 전환 서비스 비용 95만 사용합니다. Slow/Base/Fast는 각각 12/8/4분기에 가정한 절감액에 도달합니다. 서비스를 자체 운영하거나 대체하는 비용은 기본 90%를 남깁니다. 조정 EBITDA에서 이미 제외한 거래 비용 27은 다시 더하지 않습니다. 고정 매출총이익률·고정 유효 운영비는 가정이며 제품별 마진 또는 실제 독립회사 비용 계획을 완전히 복제하지 않습니다.

### 결과와 기여도

5,000 또는 10,000경로의 분기별 P5/P25/P50/P75/P95, 누적 매출, 최종분기 매출·EBITDA 마진 분포, 사용자 지정 매출 문턱 미달 확률을 계산합니다. UI의 큰 매출 숫자는 **예측 마지막 분기의 매출**이고 연간 매출이 아닙니다.

세 그룹(채택·수익화·시기/FX)의 8개 조합을 같은 경로에서 계산해 정확한 Shapley 값을 구합니다. 기여도는 평균 최종 매출과 공시 기준 매출 간 차이를 합계로 재현합니다. 중앙값과 평균 기여도를 혼동하지 않도록 합계에 평균이라고 명시합니다. `Model reconciliation`은 수치적 잔차로, 역사적 성장의 미설명 요인을 실증적으로 0으로 만들었다는 의미가 아닙니다.

## 4. 저장과 재현

SQLite를 기본 사용합니다. `MONGODB_URI`를 설정하면 같은 저장 인터페이스로 MongoDB를 사용합니다. 설정한 MongoDB 연결이 실패하면 시작이 실패하며 조용히 SQLite로 전환하지 않습니다. MongoDB는 아직 실제 계정으로 검증하지 않았습니다.

| 논리 컬렉션 | 저장 내용 |
|---|---|
| snapshots | 버전별 입력·출처·이벤트·리뷰 스냅샷 |
| runs | 입력, 모델 버전, 시드, 분포, 설명, 당시 출처 |
| scenarios | 이름과 run ID, 요약, 데이터 버전 |
| audit | 수집 전후 버전, 출처 변경, prior 전후와 차이 |
| annotations | 선택형 AI 주석과 검토 필요 상태 |

재실행은 현재 자료가 아니라 저장 시점의 스냅샷을 읽습니다. 모델 버전이 달라지면 재현을 거부합니다. JSON 내보내기는 스냅샷·입력·결과를 함께 포함합니다. 저장 파일은 `.minimed/minimed.sqlite`이며 소스 저장소에 커밋하지 않습니다.

## 5. AI와 리뷰

키가 없는 기본 모드에서 공시 추출은 규칙 기반이며, 리뷰는 6개 주제의 키워드 분류입니다. 1–3점 리뷰의 주제 언급 수를 최근 30일 전체 표본 수로 나누며, 이전 30일과 모두 10개 이상일 때만 추세를 표시합니다. 긍정 문장에서 키워드가 언급될 수도 있어 사람의 검토가 필요합니다. 최신 공개 RSS 한 페이지 표본이며 전체 사용자나 전체 리뷰를 대표하지 않습니다.

선택형 AI 연동은 `server/minimed/llm.js` 한 곳에서 공급자를 고릅니다. Claude(기본)는 구조화 출력(`output_config.format`), OpenAI는 [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)를 사용합니다. 환경변수로 키와 모델을 모두 설정한 후 사용자가 주석 생성을 눌렀을 때만 호출합니다. 보내는 자료는 공개 공시 발췌와 공개 앱 리뷰입니다. 원문을 신뢰할 수 없는 데이터로 처리하며 출처 ID를 제한·검증합니다. 출력은 `needsReview=true`이며 재무 가정을 자동 수정하지 않습니다. 실제 AI 호출 검증은 키 준비 이후 해야 합니다. 출처가 없는 임의 전망은 생성하지 않습니다.

## 6. 검증 기준과 한계

- 같은 시드·입력·데이터·모델의 결과 완전 일치.
- 10,000경로 × 8분기의 유한값·결합률 범위·히스토그램 경로 수.
- 신규 고객과 교체 고객의 사용자 수 회계, 대기 수요 보존.
- CGM/전환 증가, 이탈 증가, 비용 정상화 속도의 방향성.
- Shapley 합계, 원문 필수 필드 누락 실패, 출처 ID 완전성.
- 리뷰가 재무 결과를 변경하지 않는지 확인.
- 로컬 DB 재개방 후 보존, API 저장·재실행·내보내기, 잘못된 입력과 외부 Origin 거부.
- 수집 실패 시 stale 표시 및 이전 스냅샷 유지.

walk-forward는 Q4 FY26 발표일 2026-06-03까지 공개된 자료로 Q1 FY27을 예측하는 **1개** 전환입니다. 이후 발표된 10-K와 Q1 결과는 예측 입력에서 배제합니다. 미래 FX는 미포함입니다. 추가 주 효과는 모델 1.2부터 포함합니다. 계절성은 그 시점에 공개된 매출이 3개 분기뿐이라 추정되지 않습니다. EBITDA 비교는 하지 않습니다. 모델 1.1은 동일한 기준 정책으로 비교합니다. 환율 기준 수정 전후 비교는 개발 진단으로 표시하고, 이후 새로 발행한 예측의 실제 결과와 구분합니다. 이 한 번의 포함 여부를 검증된 적중률로 해석할 수 없습니다.

## 7. API

기본 경로: `/api/minimed`.

| Method | 경로 | 역할 |
|---|---|---|
| GET | /health | 저장소·AI 설정 여부·모델 버전 |
| GET | /data | 현재 정규화 스냅샷 |
| POST | /refresh | 공개 자료 갱신 및 감사 로그 |
| POST | /simulate | 검증된 입력으로 경로 계산 |
| POST | /evaluate | 방향성·holdout·제거 실험 |
| GET/POST | /scenarios | 목록 / 실행 결과에 이름 붙여 저장 |
| POST | /scenarios/:id/replay | 원본 데이터로 재현 |
| GET | /scenarios/:id/export | 전체 재현 자료 JSON |
| DELETE | /scenarios/:id | 시나리오 이름표 삭제 (원본 run과 snapshot 보존) |
| GET | /audit | 갱신·prior 변화 기록 |
| POST | /ai/annotate | 선택형 AI 주석 |
| GET | /ai/annotations | 저장된 AI 주석 |

서버는 127.0.0.1에만 바인딩하며 외부 Origin과 비로컬 Host를 거부합니다. 사용자 인증·조직별 권한·TLS·공개 배포는 이번 로컬 버전에 포함하지 않습니다. 인터넷에 공개하려면 그 단계를 별도로 구현해야 합니다. 작업자 스레드가 계산을 담당하고 동시 계산은 2개로 제한합니다.

## 8. 다음 공동 검토 지점

1. 신규 구매/교체 구매 분할이 공시되는지 추가 조사하고 기본 45/55 가정을 검토합니다.
2. 비용 대체율, 제품별 가격·마진, 계절성, 지역별 차이를 분석자가 검토합니다.
3. 분기 자료를 확충하고 사전에 정한 검증 기준으로 모델을 보정합니다.
4. 계정 준비 후 MongoDB Atlas·AI 실제 연결 검증을 진행합니다.
5. 배포가 필요해지면 사용자 인증·권한·운영 수집 작업과 모니터링을 추가합니다.

## 주요 공식 출처

- [FY26 10-K](https://www.sec.gov/Archives/edgar/data/2062583/000162828026045915/mdt-20260424.htm)
- [Q1 FY27 10-Q](https://www.sec.gov/Archives/edgar/data/2062583/000162828026060926/mdt-20260731.htm)
- [Q4 FY26 earnings](https://www.sec.gov/Archives/edgar/data/2062583/000162828026040036/exhibit991-fy26q4earningsr.htm)
- [Q1 FY27 earnings](https://www.sec.gov/Archives/edgar/data/2062583/000162828026059699/exhibit991-fy27q1earningsr.htm)
- [FDA K253743](https://api.fda.gov/device/510k.json?search=k_number:K253743)
- [Flex app](https://apps.apple.com/us/app/minimed/id6759810829)

모든 세부 URL·수집 시각·발췌는 앱의 Evidence room과 `data/minimed/snapshot.json`에서 확인할 수 있습니다.

## 8. 분석 대시보드와 독립 예측판 (2026-10-09 추가)

기존 Scenario lab은 사용자가 직접 가정을 바꾸는 시나리오 도구입니다. 기본 진입 화면을 **Analysis dashboard**로 변경하고 **Forecast** 메뉴를 별도로 추가했습니다.

```mermaid
flowchart LR
  Timer[서버 실행 중 6시간 주기] --> Collect[공개 자료 수집]
  Manual[수동 갱신] --> Collect
  Collect --> Validate[공시 추출·대조·출처 보존]
  Validate --> Reviewed[검토된 모델 입력]
  Validate --> Pending[새 공시 검토 대기]
  Reviewed --> Fingerprint[수치·정책·모델 버전 비교]
  Fingerprint --> Forecast[5천 경로 · 8분기 기준 예측]
  Forecast --> History[변경 이력과 원본 자료 보존]
  Later[발행 후 공개된 실적] --> Score[예측 오차·구간 포함 여부]
  History --> Score
  Collect --> Context[경쟁사 공시와 실제 실적 분석]
```

### 분석 화면

분기/연간 구분, 제품별 매출 변화, CGM 매출 비중, 결합률, 추가 주 효과를 제외한 유기적 성장률 범위, SEC 단독 분기 매출 이력을 보여줍니다. 연간 매출과 분기 매출을 같은 시계열로 섞지 않습니다. 4개 제품 매출의 차이는 회계적 변화이며 인과적 기여도라고 주장하지 않습니다.

추가한 실제 공개 자료는 Insulet(CIK 1145197)과 Dexcom(CIK 1093557)의 SEC Company Facts입니다. CIK와 회사명 모두 검증합니다. 70–110일 기간의 독립 분기 값만 사용하며 누적 6개월/9개월 값은 배제합니다. 공시일 기준 최신 재공시를 선택하고 과거 수치를 현재 시점에서 비교합니다. 따라서 이 이력은 point-in-time 백테스트 자료로 직접 사용하면 안 됩니다. 기간이 누락되면 임의 보간하지 않습니다. 원문 해시와 공시 링크, 수집 시각, 오류/캐시 상태를 남깁니다.

경쟁사 회사 전체 매출은 MiniMed 펌프 시장 점유율이 아닙니다. 이 자료는 시장 비교 맥락에만 쓰며 매출 모델에 임의 가중치를 넣지 않습니다. 추가 우선순위는 (1) 제품별 분기 시계열과 신규·교체 수요, (2) 보험 적용·보상 정책, (3) FDA 리콜·이상 사례, (4) CDC 환자 모집단입니다. FDA 보고 수는 노출량을 보정하지 않은 발생률로 사용할 수 없습니다.

### 별도 기준 예측

`shared/minimed/policy.js`의 `reference-1.2` 정책은 최신 검토 기준을 사용합니다. 신규 도입 성장의 중심은 공개 연간 총 NPS 변화의 평균을 잠정 대용으로 사용합니다. 제품 추세는 예측 시점까지 공개된 연간 공시만 사용하고 50% 감쇠합니다.

```text
attachment_target = logistic(logit(current) + 0.5 × mean Δlogit(annual attachment) × quarters/4)
ratio_growth      = exp(0.5 × mean Δlog(annual CGM / consumables)) − 1
arpu_growth       = (1 + ratio_growth) / (attachment_target / current)^(4/quarters) − 1
```

모형에서 CGM/소모품 매출 비율은 결합률 × 결합 사용자당 상대 매출이므로 이 비율이 식별되는 값입니다. 연간 공시가 2개 미만이면 결합률을 고정하고 사용자당 매출 성장을 0으로 둡니다. 소모품 가격·전환 증가·미래 FX·이연 구매 풀은 0, TSA 대체 비용은 100% 유지합니다. 신규/교체 비중과 이탈률은 여전히 가정입니다. 기존의 낙관적 Base 시나리오를 자동 전망으로 둔갑시키지 않습니다.

정책, 모델 버전, 기준 실적, 공시 패널, 모델 이벤트의 해시가 달라져야 새 예측을 저장합니다. 웹페이지 HTML이나 리뷰만 바뀌면 기존 예측을 유지합니다. 수집 시각, 예측 발행 시각, 실적 기준 분기, 다음 수집 예정 시각을 각각 표시합니다. 과거 예측은 수정하지 않으며, 발행 이후 공개된 **검토된** 실제 분기 실적만 오차와 구간 포함 여부 계산에 사용합니다. 아직 검토된 실제값이 없으면 대기 상태입니다. 같은 기준 분기인 예측끼리만 수정 폭을 계산합니다.

**한계:** 제품별 입력 파서는 현재 Q1 FY27까지 검토되었습니다. 새 10-Q·10-K·정정 공시·8-K는 발견 후 검토 대기에 표시하며 자동으로 미래 분기의 제품별 입력으로 승격하지 않습니다. 새 공시를 올바로 해석하는 매핑 작업은 계속 필요합니다. 이 기능은 자동 수집과 조건부 재계산이며 모든 미래 공시 형식을 자동 이해하는 시스템은 아닙니다. 90% 구간은 모델 가정하의 범위이고 보정된 통계적 신뢰구간이 아닙니다. 별도 기준 예측의 실전 평가 표본은 현재 0개입니다.

### 서버 갱신과 API

기본 실행에서 `MINIMED_REFRESH_HOURS=6`; 0은 끔, 1–168은 시간 간격입니다. 첫 실행이나 예정 시각이 지난 재시작 시 한 번 수집합니다. 중복 수집을 방지하고 실패해도 다음 주기에 재시도합니다. 브라우저를 닫아도 서버가 실행 중이면 작동하지만 컴퓨터 절전·종료 중에는 동작하지 않습니다. 지속 운영하려면 서버 배포와 작업 스케줄러 운영이 필요합니다.

- `GET /monitor`: 수집·예측 작업 상태, 마지막 시도/성공/실패, 다음 시각, 미반영 공시.
- `GET /forecasts`: 현재 기준 예측과 보존된 이력, 실제값 평가.
- `GET /forecasts/export`: 예측 이력과 관련 원본 스냅샷 JSON.
- `POST /refresh`: 공개 자료 갱신 → 검토 입력 변경 확인 → 필요한 경우 예측 발행.

프런트엔드는 30초마다 서버 상태를 읽습니다. 공개 기관에 30초마다 요청하는 구조가 아닙니다. Vite는 수집 캐시를 감시하지 않으므로 자료 저장 중 사용자가 보고 있는 화면이 강제로 새로고침되지 않습니다.


## 10. 예측 검증 보강 (모델 1.1–1.2)

전체 매출의 SEC 공시 원본 기간·공시일·accession을 `revenueFacts`에 보존합니다. `history.js`는 특정 날짜까지 공개된 수치만 사용하여 독립 분기 또는 인접 누적 기간 차이를 재구성합니다. Q4는 연간−9개월, Q2는 (9개월−Q3)−Q1 등으로 계산하며, 결과 공개일은 모든 피연산자 공개일의 최댓값보다 앞설 수 없습니다. 현재 전체 매출은 7분기, 검토된 제품별 운영 지표는 2분기입니다.

`backtest.js`는 최초 공개 이력을 사용하고, 뒤늦은 비교 분기를 예측 시점으로 세지 않습니다. 시점마다 당시 최신 분기 이후 1–8개 분기의 결과를 비교합니다. 운영 지표가 부족하면 구조 모델을 건너뛰고 이유를 남깁니다. 전 분기 유지, 전년 동기 유지, 최근 분기 변화, 고정 50% 감쇠 YoY 후보를 같은 시점 자료로 계산합니다. 서로 다른 표본의 평균을 직접 비교하지 않고, 동일 시점·목표 분기·기간의 쌍으로 MAE를 비교합니다. 최소 검토 기준을 충족하지 못하면 `insufficient-evidence`로 표시합니다.

모델 1.1은 공시 달러 매출을 예측합니다. 미래 FX 변화 0은 현재 공시 환율 기준 유지이며, 전년 대비 유기적 성장 계산의 FX 차액을 기본 매출에서 다시 빼지 않습니다. 기존 환율 기준을 적용한 결과는 별도 개발 진단으로만 계산합니다. 모델 1.2는 14주 예측 대상 분기에 추가 주를 더하므로 Q1 FY27 검증 사례의 오차가 $7.29m에서 $49.8m으로 커졌습니다. 1건의 사례로 환율 기준이나 모델 버전을 선택하지 않습니다. 교체 비중과 이탈률의 고정 가정을 바꾸는 6개 스트레스 테스트는 확률을 부여하지 않습니다.

`POST /evaluate` 결과는 스냅샷 버전과 함께 저장하고, `GET /validation`은 마지막 보고서, `GET /validation/export`는 원본 스냅샷을 포함한 보고서를 반환합니다. 발행 예측은 최초 공개된 SEC 매출로도 평가할 수 있으므로 제품별 기준 분기의 수동 승격을 기다릴 필요가 없습니다. 실전 결과는 모델·정책·기간별로 분리하며 동일 실적에 대한 여러 수정 예측을 독립 실적으로 세지 않도록 실제 분기 수도 표시합니다.

[실측 결과와 재현 방법](forecast-validation.md)을 참조하세요.


## Research workflow extension

The hypothesis workspace persists thesis revisions, evidence review baselines, tasks, observed KPI review triggers and scenario links. Shared sources and analyst-defined dependency groups remain visible without assigning an unsupported confidence score. Company guidance and manual consensus have publication dates, source links, fiscal periods and explicit bases; only compatible reported-USD revenue is compared. See [research-workflow.md](research-workflow.md).

| Endpoint | Purpose |
|---|---|
| `GET /api/minimed/research` | Current theses, evidence catalogue, alerts and suggested drafts |
| `POST /api/minimed/research/theses` | Create an analyst-owned thesis |
| `PUT /api/minimed/research/theses/:id` | Save a revision, requiring the current revision number |
| `GET /api/minimed/research/export` | Export research records and retained revision context |
| `GET /api/minimed/comparisons` | Source-dated benchmarks and compatible model comparisons |
| `POST /api/minimed/comparisons` | Add a sourced manual benchmark |
| `DELETE /api/minimed/comparisons/:id` | Archive a benchmark while retaining its source record |

Company identities and SEC endpoints are centralized in `shared/minimed/companies.js`; existing company-specific parsers remain explicit. Development runs watch API source changes, and browser/API/worker version checks prevent mixed model and policy versions from appearing current.
