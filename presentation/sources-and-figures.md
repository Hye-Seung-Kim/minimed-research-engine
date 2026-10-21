# 출처 및 사용한 수치 목록

확인 기준: 2026-10-20. 1차 작성은 revision `52357c4` + 미커밋 완료 수정 기준이었고, 2차 수정은 commit `bbbab22`(AI 공시 추출·검토 추가, 작업 트리 깨끗함)을 복사해 다시 실행했습니다. 실행 중 API는 모델 `1.6.0`, 정책 `reference-1.2`, 저장소 `SQLite · local`을 반환했습니다.

라벨: **Observed** = 공시/공식 API 값, **Derived** = 공개 값에서 계산, **Model** = 시뮬레이션 결과, **Assumed** = 공시되지 않은 가정, **Check** = 소프트웨어 검사 결과.

## 1. 회사 실적과 사업 지표

| 수치 | 값 | 기간·단위 | 라벨 | 출처 | 사용 슬라이드 |
|---|---|---|---|---|---|
| 매출 | $843m | Q1 FY27 (2026-07-31 종료, 14주), USD | Observed | Q1 FY27 earnings release (2026-09-01), 10-Q | 3, 5, 9, B1 |
| 제품별 매출 | 펌프 $144m, 소모품 $261m, CGM $431m, 기타 $7m | Q1 FY27 | Observed | Q1 FY27 release | 3 |
| 소모품 + CGM | $692m | Q1 FY27 | Derived (261+431) | 위 값의 합 | 3 |
| CGM 매출 비중 | 51.1% | Q1 FY27 | Derived | Analysis dashboard | B1 |
| 4분기 대비 제품 변화 | CGM +$11m, 소모품 +$12m, 기타 −$15m | Q4 FY26 → Q1 FY27 | Derived | Analysis dashboard (Q4: 146/249/420/22) | B1 |
| 펌프 판매(NPS) | ≈34,000 (교체 포함) | Q1 FY27, 대 | Observed | Q1 FY27 release | 3 |
| 설치 사용자 | ≈659,000 | Q4 FY26 말, 명 | Observed | Q4 FY26 release | 3 |
| CGM 결합률 | 69% (Q1 FY27), 68% (Q4 FY26) | % | Observed | 실적 발표 | 3, 5, 7, B2 |
| 연간 결합률 | 52% → 59% → 66% | FY24–FY26 | Observed | FY26 10-K | 7 |
| 유기적 성장률 | 15.8% (추가 주 효과 4–6pp 포함) | Q1 FY27 | Observed | Q1 FY27 release | 2 |
| 제품 사건 | FDA 510(k) 12 Mar 2026; Flex + Simplera 출시 17 Jun; Medicare 22 Jul; Flex + Instinct 배송 17 Aug | 날짜 | Observed (사건) | openFDA K253743, 회사 발표 3건 | 3 |
| 신규 공시 | 8-K 2026-10-13, 2026-10-16 (검토 대기) | 날짜 | Observed | SEC Submissions, `/api/minimed/monitor` | 6, B1 |

## 2. 회사 가이던스

| 수치 | 값 | 기준 | 출처 | 사용 |
|---|---|---|---|---|
| FY27 보고 기준 매출 | ≈$3,430m | reported USD, 최근 환율 | Q1 FY27 earnings presentation slide 15 (2026-09-01) | 8, 13 |
| FY27 유기적 성장률 | ≈10.5% | organic growth % (비교 차단) | Q1 FY27 earnings release (2026-09-01) | 8 |

## 3. 모델 결과 (예측 정확도의 증거가 아님)

| 수치 | 값 | 조건 | 라벨 | 출처 |
|---|---|---|---|---|
| Q2 FY27 매출 중앙값 | $829.06m | 예측 ID 7402c0a2…, 발행 2026-10-20T01:48:47Z | Model | `output/verification/2026-10-20/forecast-ledger.csv`, Forecast 화면 |
| Q2 FY27 90% 모델 범위 | $788.49m–$875.23m | 같은 예측 | Model | 위와 같음 |
| FY27 연간 중앙값 | $3,394.6m (90% 범위 $3,225.4m–$3,571.5m) | 실적 Q1 + 시뮬레이션 Q2–Q4 | Model | `/api/minimed/comparisons` |
| 가이던스 백분위 | 66번째 | 연간 분포 기준 | Model | 위와 같음 |
| 가이던스 차이 | −$35.4m (−1.0%) | | Model | 위와 같음 |
| 차이 분해 | 출발점 $3,264.6m; 설치 기반 +$55.4m; 신규 환자 +$0.5m; 결합률 +$27.0m; 사용자당 CGM −$6.6m; 계절성 +$55.6m; 시뮬레이션 −$1.9m | Shapley, 중앙 경로 | Model | 위와 같음 |
| 단일 가정 필요값 | 결합률 목표 82.4% (Q1 FY29) = FY27 말 74.0%; 사용자당 CGM +4.29%/년; 신규 성장 28.13%/년; 일괄 +1.39% | 근사치, 각각 단독, 동시 조건 아님 | Model | 위와 같음; FY27 말 값은 `shared/minimed/model.js`의 선형 경로(69 + (목표−69)×3/8)로 계산 |
| 기준 정책 결합률 | 69.0% (Q1 FY27) → 71.2% (FY27 말) → 74.9% (Q1 FY29) | 결정론적 중앙 경로 | Derived | 같은 계산 |
| 정책 값 | 신규 성장 0.70%/년; 결합률 69.0% → 74.9%(8분기); 사용자당 CGM −1.02%/년; 계절성 Q1 −1.7, Q2 −0.4, Q3 +0.3, Q4 +1.8% | reference-1.2 | Derived | Forecast 화면 “Automatic policy & explicit assumptions” |
| 구조 가정 | 교체 비중 55%, 분기 이탈 1%, 소모품 사용자당 매출 고정 | | Assumed | 같은 화면 |
| 교체·이탈 스트레스 | 종료 분기 $824.7m–$995.0m | 확률 없음 | Model | Forecast 화면 sensitivity 표 |
| 충격 가정 민감도 (+8Q 90%) | 독립 $761.0–1,073.8m; 지속 $702.8–1,144.8m; 반전 $777.0–1,062.5m; 큰 충격 혼합 $767.0–1,085.0m | 1,000경로 | Model | `docs/forecast-validation.md`, Forecast 화면 |
| 시나리오 (데모) | 별도 분석가 시나리오(기본값 4분기, 신규 환자 성장 5%, 사용자당 CGM 매출 연 +2%, 전환율 8%)에서 결합률 목표 76% → 69%: Q1 FY28 분기 매출 중앙값 $923.5m → $878.2m; CGM 기여(평균) +$52.6m → +$8.3m; $843m 미만 확률 9.4% → 26.0%; EBITDA 마진 16.2% → 14.1% | 5,000경로, seed 20260901, 다른 입력은 Scenario lab 기본값 | Model | `/api/minimed/simulate` 및 화면에서 2026-10-20 재실행, 저장 안 함 |

## 4. 검증

| 항목 | 값 | 라벨 | 출처 |
|---|---|---|---|
| 자동 테스트 | 110/110 통과 | Check | commit bbbab22 복사본에서 `npm test` 재실행 (1차 작성 시점 100/100) |
| 코드 검사·빌드 | 통과 | Check | `npm run lint`, `npm run build` 재실행 |
| 저장된 예측 버전 | 6개 (모델 1.0, 1.1, 1.3, 1.4, 1.5, 1.6) | Check | `forecast-ledger.csv` |
| 채점 가능한 실적 | 0건 (적중률 0%가 아님) | Check | `verification.md`, Issued forecast performance |
| 사후 검증 1건 | 기준일 2026-06-03 → Q1 FY27: 예측 $892.8m, 실제 $843.0m, 오차 $49.8m (5.91%) | Model vs Observed | `verification.md`, `forecast-validation.md` |
| 같은 사례 단순 모형 | 직전 분기 $837.0m, 오차 $6.0m | Observed 기반 | 위와 같음 |
| 당시 90% 범위 | $881m–$906m, 실제값 미포함 (0/1) | Model | README 예측 검증 현황 |
| 오차 원인 | 계절성 부재 약 $30m, 나머지 성장 과대 | Derived (사후 진단) | `scripts/diagnose-backtest.mjs`, `backtest-diagnosis.md` |
| 이전 버전 같은 사례 | 1.0: $799.5m (오차 $43.5m); 1.1: $850.3m ($7.3m) | Model | `forecast-validation.md` |
| 검토 기준 | 연속 이력 7/8, 예측 시점 1/8, 범위 사례 1/20, 단순 모형 대비 MAE 미달 | Check | Forecast reliability 화면 |

## 4-1. AI 공시 추출 확인 (추출 정확도나 예측 성능의 증거가 아님)

| 실행 (claude-sonnet-5-5, 2026-10-20) | 기준 항목 일치 | 만들어낸 값 | 검사 | 승인 가능 | 출처 |
|---|---|---|---|---|---|
| Q1 FY27 실적 발표, 첫 실행 | 9/11 (2개는 추가 주 효과 단위 `%` 오류) | 0 | 합계·SEC 통과, 단위 오류 2건 | 차단 | `output/ai-check/anthropic-q1-fy27/report.json` |
| Q1 FY27, 추출 지시문 보완 후 | 11/11 | 0 | 합계·SEC 통과 | 검토 후 가능 | `output/ai-check/anthropic-q1-fy27-unit-rule/report.json` |
| Q4 FY26 실적 발표 | 10/10 | 0 | 합계·SEC 통과 | 검토 후 가능 | `output/ai-check/anthropic-q4-fy26/report.json` |

- 보완한 추출 지시문은 Q1 첫 결과를 본 뒤 작성했고, 기준값은 개발 중 확인한 값입니다(`docs/ai-filing-review.md`).
- OpenAI(`gpt-5.4-mini-2026-03-17`)는 인증은 됐지만 실제 추출 두 번이 HTTP 429로 실패했습니다.
- 승인 취소·롤백, 자동 충돌 처리는 구현되지 않았습니다.
- 슬라이드 B2의 화면은 위 두 Q1 실행의 기록된 출력을 로컬 사본에서 재현해 찍은 것입니다. 승인하지 않았고, 사용자 데이터에는 초안도 만들지 않았습니다.

## 5. 데이터 스냅샷과 운영

| 항목 | 값 | 출처 |
|---|---|---|
| 스냅샷 | 핵심 출처 11개, 경쟁사 2개, 지표 49개, 리뷰 41개; 수집 2026-10-20 19:51 UTC; data version 502ed081f2b21a5c | `/api/minimed/data`, `/monitor` |
| 기준 예측의 원본 스냅샷 | d7a8a920610cd029 | `/api/minimed/forecasts` |
| 경쟁사 | Insulet $801.7m (YoY 23.5%), Dexcom $1,308.4m (13.1%), 분기 종료 2026-06-30 — 발표에서는 수치를 쓰지 않음 | Analysis dashboard |
| 저장소·연동 | SQLite만 검증. Claude 공시 추출은 실제 호출 확인, OpenAI 추출은 HTTP 429로 미확인, AI 근거 주석과 MongoDB는 미검증 | README, `docs/ai-filing-review.md` |

## 6. 사용하지 않은 자료

- 첨부된 `MiniMed_Implementation_Notes_EN.pdf`(v0.1.0, 2026-10-09)는 모델 1.0.0, 테스트 30개, 사후 검증 예측 $801.4m 등 **이전 버전 수치**를 담고 있어 발표 수치로 쓰지 않았습니다. 구조 설명 확인용으로만 참고했습니다.
- `docs/research-workflow.md`의 테스트 76개, 모델 1.5.0 표기도 이전 시점 기록이라 쓰지 않았습니다.
- 회의 기록(office hours) 링크는 설계 배경 자료이므로 발표에 인용하지 않았습니다.

## 7. 원문 링크

- [SEC Company Facts, MiniMed (CIK 2062583)](https://data.sec.gov/api/xbrl/companyfacts/CIK0002062583.json)
- [FY26 10-K](https://www.sec.gov/Archives/edgar/data/2062583/000162828026045915/mdt-20260424.htm)
- [Q1 FY27 10-Q](https://www.sec.gov/Archives/edgar/data/2062583/000162828026060926/mdt-20260731.htm)
- [Q4 FY26 earnings release](https://www.sec.gov/Archives/edgar/data/2062583/000162828026040036/exhibit991-fy26q4earningsr.htm)
- [Q1 FY27 earnings release](https://www.sec.gov/Archives/edgar/data/2062583/000162828026059699/exhibit991-fy27q1earningsr.htm)
- [Q1 FY27 earnings presentation, slide 15](https://mmx.prnewswire.com/media/MS1979079/Earnings-Presentation-FY27Q1-FINAL.pdf?id=OA2922048&p=original#page=15)
- [openFDA 510(k) K253743](https://api.fda.gov/device/510k.json?search=k_number:K253743)

## 8. 스크린샷

분석·예측·시나리오 화면은 2026-10-20 1차 작업 트리 복사본을 `MINIMED_REFRESH_HOURS=0`으로 실행해 촬영했습니다(그래서 “Scheduled checks off”로 보입니다). 시나리오 변경은 저장하지 않았고, 사용자 폴더의 데이터베이스와 연구 기록은 변경하지 않았습니다. 원본 이미지는 `presentation/screenshots/`에 있습니다(`fr-*.jpg`가 공시 검토 화면).
