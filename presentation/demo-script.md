# 라이브 데모 진행 대본 (3분 30초, 네 장면)

슬라이드 9에서 슬라이드 4의 네 단계를 그대로 보여줍니다. 공시 검토 → 가설 → 시나리오 → 검증 상태. Analysis 화면과 가이던스 카드는 슬라이드 3·8에서 설명했으므로 데모에서 열지 않습니다. 버튼과 패널 이름은 2026-10-20 commit `bbbab22` 실행 화면(모델 1.6.0 / 정책 reference-1.2)의 실제 표기입니다.

## 1. 발표 전 준비 (10분 전)

1. 네트워크 갱신 없이 실행합니다.

   ```sh
   npm run build
   MINIMED_REFRESH_HOURS=0 npm start
   ```

   주소는 http://127.0.0.1:4100/ 입니다. 상단의 “Scheduled checks off”는 정상입니다.
2. **공시 검토 초안을 한 번 만듭니다.** `.env`에 `ANTHROPIC_API_KEY`가 있는 상태에서 Evidence room의 “Filing extraction & review”로 갑니다. Public filing은 “Q1 FY27 earnings · Exhibit 99.1 · 2026-09-01”, Target fiscal quarter는 “Q1 FY27”로 두고 **Extract with AI**를 누릅니다. 외부 API를 한 번 호출하며, 초안 기록만 저장되고 데이터와 예측은 바뀌지 않습니다. 결과 상자가 “Mechanical checks passed · analyst review required”인지 확인합니다. 키나 네트워크가 없으면 건너뛰고 데모에서 B2를 씁니다.
3. 탭 네 개를 열어 둡니다.
   - `http://127.0.0.1:4100/#evidence` (Filing extraction & review까지 스크롤, 초안 선택)
   - `http://127.0.0.1:4100/#research`
   - `http://127.0.0.1:4100/#simulate`
   - `http://127.0.0.1:4100/#forecast`
4. 브라우저 확대를 125–150%로 맞춥니다.
5. 발표 슬라이드에서 B2·B3·B5·B6 위치를 확인합니다.

**무대에서 누르지 않을 것**: Extract with AI, Approve operating history / Approve data & update baseline, Save edits & recheck, Reject draft, Refresh data & forecast, Save thesis, 시나리오 저장, Run validation.

## 2. 진행 대본

### 0:00–0:50 · 공시 검토 (탭 1, 대체 B2)

- **화면**: 초안 “Q1 FY27 · Anthropic Claude · draft · r1” → “Net revenue” 카드의 Exact source quote → 검사 결과 상자 → 원문 확인 체크박스와 비활성 승인 버튼.
- **말할 것**: “발표 전에 Claude로 1분기 실적 발표에서 초안을 뽑아 두었습니다. 값마다 원문 인용이 붙고, 시스템이 인용 위치, 단위, 제품 매출 합계, SEC 매출을 대조합니다. 다 통과해도 바로 들어가지 않습니다. 원문의 기간과 회계 기준을 확인했다는 체크와 메모가 있어야 승인 버튼이 열립니다. 첫 실행에서는 단위 오류 때문에 여기서 막혔고, 추출 지시문을 보완한 뒤 다시 돌렸습니다.”

### 0:50–1:35 · 가설 (탭 2, 대체 B3)

- **화면**: “Your theses”의 DRAFT 카드 → Business driver “CGM attachment” → “What would disprove or change this view?” → “Build the case”의 Relation to thesis.
- **말할 것**: “가설은 사업 동인에 연결되고, 무엇이 나오면 생각을 바꿀지 먼저 적습니다. 근거마다 지지, 반대, 맥락을 표시합니다. 1분기 결합률은 지지 근거지만, 인과를 입증하지 않는다고 메모해 두었습니다. 가설에는 저장한 시나리오를 연결할 수도 있습니다.”
- 입력란을 클릭하지 않습니다.

### 1:35–2:40 · 시나리오 (탭 3, 대체 B5)

- **화면**: “CGM attachment target” 슬라이더(기본 76%)를 클릭하고 ←를 7번 눌러 69% → **Run simulation** → 상단 결과 카드.
- **말할 것** (실행 전): “이 화면은 기준 예측이 아니라 별도의 분석가 시나리오입니다. 기준 예측은 8분기, 신규 환자 성장 약 0.7%, 사용자당 CGM 매출 연 −1.0%를 쓰지만, 시나리오는 4분기, 신규 환자 성장 5%, 사용자당 CGM 매출 연 +2%, 전환율 8% 같은 자체 기본값을 씁니다. 여기서 다른 가정은 그대로 두고 결합률 목표만 현재 수준 69%로 낮춥니다. 같은 데이터, 같은 시드입니다.”
- **말할 것** (결과 후): “Q1 FY28 분기 매출 중앙값이 9억 2,350만에서 8억 7,820만 달러로, 8억 4,300만 달러 아래로 떨어질 확률이 9.4%에서 26%로 바뀝니다. 모델이 이 가정에 얼마나 민감한지를 보여주는 것이고, 인과의 증거는 아닙니다. 시나리오 기본값은 기준 예측과 다른 가정이고, 저장하지 않으니 기준 예측은 그대로입니다.”
- **기대값** (2026-10-20 확인, 5,000경로, seed 20260901):

  | 항목 | 76% | 69% |
  |---|---:|---:|
  | Terminal quarterly revenue (Q1 FY28 분기 매출 중앙값) | $924m ($923.5m) | $878m ($878.2m) |
  | Revenue below $843m | 9.4% | 26.0% |

### 2:40–3:30 · 검증 상태 (탭 4, 대체 B6)

- **화면**: 맨 위 “Forecast reliability” → “Insufficient evidence for an accuracy claim” → 기준 7 / 8, 1 / 8, 1 / 20 → 아래로 내려 “Issued forecast performance”의 “Awaiting actuals”.
- **말할 것**: “시스템은 스스로 정확도를 주장하기엔 근거가 부족하다고 표시합니다. 발행한 예측의 성적표는 모든 기간이 0건이고, 측정하지 않은 값은 0%가 아니라 ‘측정 안 됨’입니다. 첫 채점은 2분기 실적입니다.”
- 슬라이드 10(Verification status)으로 돌아갑니다.

## 3. 실패 시 대체 흐름

**판단 기준**: 5초 이상 반응이 없거나, 오류가 뜨거나, 숫자가 기대값과 다르면 전환합니다.

**10초 안에 할 말**: “화면이 느려서, 같은 화면을 정지 화면으로 이어서 보여드리겠습니다.”

| 멈춘 장면 | 이동할 슬라이드 | 이후 |
|---|---|---|
| 공시 검토 (초안 없음 포함) | B2 | B3 → B5 → B6 |
| 가설 | B3 | B5 → B6 |
| 시나리오 | B5 | B6 |
| 검증 상태 | B6 | 슬라이드 10 |

B1(Analysis)과 B4(가이던스 카드)는 Q&A용입니다.

## 4. 데모 이후

- Scenario lab 탭을 새로 고치면 기본값으로 돌아갑니다(저장 기록 없음).
- 준비용 공시 초안은 승인하지 않은 상태로 남고, 데이터에는 반영되지 않습니다.
- 평소 사용할 때는 `MINIMED_REFRESH_HOURS` 없이 실행하면 6시간 자동 갱신이 켜집니다.
