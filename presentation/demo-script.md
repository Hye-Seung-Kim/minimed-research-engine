# 라이브 데모 진행 대본 (3분 30초)

같은 리서치 질문 “Does higher CGM attachment translate into sustainable recurring revenue?”를 다섯 화면으로 따라갑니다. 모든 메뉴를 순회하지 않습니다. 버튼과 패널 이름은 2026-10-20 실행 화면(모델 1.6.0 / 정책 reference-1.2)에서 확인한 실제 표기입니다.

## 1. 데모 전 준비 (발표 10분 전)

1. 프로젝트 폴더에서 네트워크 갱신 없이 실행합니다. 갱신을 끄면 시작 시 공개 자료를 다시 수집하지 않으므로, 네트워크 상태와 무관하게 같은 화면이 나옵니다.

   ```sh
   npm run build
   MINIMED_REFRESH_HOURS=0 npm start
   ```

   주소는 http://127.0.0.1:4100/ 입니다. (개발 모드를 쓰려면 `MINIMED_REFRESH_HOURS=0 npm run dev`, 주소 http://127.0.0.1:5173/)
2. 상단에 “Scheduled checks off”가 보이면 정상입니다. 갱신을 끈 상태라는 뜻이며 예측과 연구 기록에는 영향이 없습니다.
3. 브라우저 탭 네 개를 미리 열어 둡니다. 앱은 주소의 `#` 뒤 이름으로 첫 화면을 고릅니다.
   - `http://127.0.0.1:4100/#analysis`
   - `http://127.0.0.1:4100/#research`
   - `http://127.0.0.1:4100/#forecast`
   - `http://127.0.0.1:4100/#simulate`
4. 각 탭이 로드된 것을 확인합니다. Scenario lab 탭은 열릴 때 기본 시뮬레이션을 한 번 계산합니다(“5,000 paths · 4 quarters · seed 20260901”).
5. 화면 글자가 작으므로 브라우저 확대를 125–150%로 맞춥니다.
6. Forecast 탭에서 “Guidance & consensus”의 slide 15 카드에 “What drives the gap”이 펼쳐져 있는지 확인합니다.
7. 발표 슬라이드에서 B1–B5 위치를 확인해 둡니다(데모 대체 화면).

**하지 않을 것**: Refresh data & forecast, Save thesis, Mark current evidence reviewed, Archive thesis, 시나리오 저장, Add benchmark, Run validation. 이 버튼들은 연구 기록·검증 기록을 새로 만들거나 바꿉니다. 데모는 읽기와 저장하지 않는 계산만 합니다.

## 2. 진행 대본

### 0:00–0:35 · Analysis dashboard (탭 1)

- **화면**: 상단 카드 네 장 → 오른쪽 “What changed in the revenue mix?” 표 → 상단 노란 알림.
- **말할 것**: “1분기 매출 8억 4,300만 달러는 공시값이라 Observed, CGM 매출 비중 51.1%는 계산값이라 Derived로 표시됩니다. 제품 구성을 보면 CGM이 1,100만 달러 늘었지만, 화면에도 적혀 있듯이 이건 회계상 변화지 원인이 아닙니다. 위쪽 알림은 10월 8-K 두 건을 발견했지만, 검토 전이라 예측이 여전히 1분기 기준이라는 뜻입니다.”
- **시선 유도**: 카드 아래 Observed / Derived 라벨, 알림의 “Forecast remains based on Q1 FY27”.

### 0:35–1:15 · Research workspace (탭 2)

- **화면**: 왼쪽 “Your theses”의 DRAFT 카드 “Does CGM attachment sustain recurring revenue?”가 선택된 상태 → “What would disprove or change this view?” → 아래 “Build the case”의 근거 카드.
- **말할 것**: “가설에는 사업 동인이 CGM attachment로 연결되어 있고, 무엇이 나오면 생각을 바꿀지 먼저 적어 둡니다. 근거마다 Relation to thesis가 있습니다. 4분기 결합률은 Context only, 1분기 결합률은 Supports인데, 메모에 인과를 입증하지 않는다고 적어 두었습니다.”
- **주의**: 입력란을 클릭하거나 수정하지 않습니다. 수정하면 저장 안내가 뜹니다.

### 1:15–2:05 · Forecast (탭 3)

- **화면**: 상단 “Q2 FY27 revenue · median” → 스크롤해서 “Guidance & consensus”의 “MiniMed · Q1 FY27 earnings presentation, slide 15” 카드 → “What drives the gap” → “To match the benchmark, one assumption alone would need to be (approximate)”.
- **말할 것**: “기준 예측의 2분기 중앙값은 8억 2,910만 달러, 90% 모델 범위는 7억 8,850만에서 8억 7,520만 달러입니다. 연간으로는 회사 가이던스보다 3,540만 달러 낮고, 이 차이를 설치 기반, 결합률, 사용자당 매출, 계절성으로 나눠 보여줍니다. 가정 하나로 메우려면 결합률이 82.4%가 되어야 합니다. 왼쪽 유기적 성장 가이던스는 기준이 달라 비교를 막아 두었습니다.”
- **시간이 남으면**: 페이지 아래 “Automatic policy & explicit assumptions”에서 Derived / Assumed 배지를 보여줍니다.

### 2:05–2:55 · Scenario lab (탭 4)

- **화면**: 왼쪽 “Assumptions” 패널의 “CGM attachment target” 슬라이더(기본 76%) → 69%로 이동 → “Run simulation” 클릭 → 상단 결과 카드와 “What is driving the difference?”.
- **말할 것** (클릭 전): “다른 가정은 그대로 두고 결합률 목표만 현재 수준 69%로 내려 보겠습니다. 같은 데이터, 같은 시드입니다.”
- **말할 것** (결과 후): “4분기 뒤 중앙값이 9억 2,400만에서 8억 7,800만 달러로, 아래쪽 CGM monetization 기여가 5,260만에서 830만 달러로 줄었습니다. 매출이 8억 4,300만 달러 아래로 떨어질 확률은 9.4%에서 26%로 올라갑니다. 우리 질문에서 결합률 가정이 얼마나 큰지 보여줍니다. 저장하지 않았으니 기준 예측은 그대로입니다.”
- **기대값** (2026-10-20 확인):

  | 항목 | 76% (기본) | 69% |
  |---|---:|---:|
  | Terminal quarterly revenue (중앙값) | $924m ($923.5m) | $878m ($878.2m) |
  | Revenue below $843m | 9.4% | 26.0% |
  | CGM monetization (평균 기여) | +$52.6m | +$8.3m |
  | Adjusted EBITDA margin | 16.2% | 14.1% |

- **슬라이더 조작 팁**: 키보드 방향키(←)로 1%p씩 내리면 정확합니다. 슬라이더를 클릭한 뒤 ←를 7번 누릅니다.

### 2:55–3:30 · Forecast로 복귀 (탭 3)

- **화면**: 맨 위로 올려 “Forecast reliability” → “Insufficient evidence for an accuracy claim” → 기준 4개(7 / 8, 1 / 8, 1 / 20, paired MAE) → 아래로 내려 “Issued forecast performance”의 “Awaiting actuals”, “Not measured”.
- **말할 것**: “여기가 이 시스템이 스스로를 어떻게 평가하는지입니다. 정확도를 주장하기에는 근거가 부족하다고 화면에 씁니다. 실제 발행한 예측의 성적표는 모든 기간이 0건이고, 측정하지 않은 값은 0%가 아니라 ‘측정 안 됨’으로 표시합니다. 첫 채점은 2분기 실적이 나올 때입니다.”
- 슬라이드 11로 돌아갑니다.

## 3. 실패 시 대체 흐름

**판단 기준**: 어떤 화면이 5초 이상 반응하지 않거나, 오류 메시지가 뜨거나, 숫자가 위 기대값과 다르면 즉시 전환합니다.

**10초 안에 할 말**: “화면이 느려서, 같은 화면을 정지 화면으로 이어서 보여드리겠습니다.”

**전환 방법**: 발표 슬라이드로 돌아가 해당 구간의 대체 슬라이드로 바로 이동합니다.

| 멈춘 구간 | 이동할 슬라이드 | 이후 |
|---|---|---|
| Analysis | B1 | B2 → B5 순서로 진행 |
| Research workspace | B2 | B3 → B5 |
| Forecast | B3 | B4 → B5 |
| Scenario lab | B4 | B5 |
| 마지막 상태 확인 | B5 | 슬라이드 11로 |

대체 슬라이드에는 숫자를 크게 다시 적어 두었고, 각 노트에 그 구간의 대본이 있습니다. 시간은 라이브와 같게 유지합니다.

**흔한 문제와 대응**

- 화면에 모델·정책 버전 불일치 경고가 뜸: 서버를 재시작하지 말고 B 슬라이드로 전환합니다(코드를 바꾼 뒤 서버를 재시작하지 않았을 때 나옵니다).
- Scenario lab 결과가 기대값과 다름: 슬라이더가 69%인지, 다른 슬라이더를 건드리지 않았는지 확인할 시간은 없으므로 B4로 전환합니다. 데모 후 페이지를 새로 고치면 기본값으로 돌아갑니다.
- 포트 충돌: `PORT=4101 MINIMED_REFRESH_HOURS=0 npm start` 후 탭 주소의 4100을 4101로 바꿉니다(발표 전 준비 단계에서만).

## 4. 데모 이후

- Scenario lab 탭을 새로 고쳐 기본값으로 되돌립니다(저장된 기록은 없습니다).
- 일상 사용으로 돌아갈 때는 `MINIMED_REFRESH_HOURS` 없이 다시 실행하면 기본 6시간 자동 갱신이 켜집니다.
