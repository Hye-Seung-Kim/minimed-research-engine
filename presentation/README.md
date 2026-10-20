# presentation/

MiniMed Research Engine 발표 자료 (2026-10-20 기준, 모델 1.6.0 / 정책 reference-1.2).
30분 세션 = 발표·라이브 데모 20분 + Q&A 10분.

| 파일 | 내용 |
|---|---|
| Slides 아티팩트 “MiniMed Research Engine” | **편집용 원본.** 본문 13장 + 부록 A1–A5 + 데모 대체 화면 B1–B5, 각 장에 한국어 발표자 노트 |
| `MiniMed_Research_Engine_deck.pdf` | 배포용 PDF (24쪽, 16:9) |
| `speaker-notes-ko.md` | 한국어 발표자 노트 전체 (시간·전환 문장 포함) |
| `timing.md` | 슬라이드별 시간표와 분량 점검 |
| `demo-script.md` | 라이브 데모 준비·대본·실패 시 대체 흐름 |
| `qa.md` | 예상 질문 13개와 30–60초 답변 |
| `sources-and-figures.md` | 사용한 모든 수치의 값·기간·라벨·출처 |
| `deck-source/` | 슬라이드 원본 HTML과 `deck.json` (아티팩트와 동일한 내용) |
| `screenshots/` | 슬라이드에 쓴 실제 앱 화면 원본 (표시 위치 마크 포함) |

## 수정과 PowerPoint 내보내기

- 문구·배치 수정은 Slides 아티팩트에서 직접 하거나, Claude에게 슬라이드 번호와 바꿀 내용을 알려 주세요.
- **편집 가능한 PPTX**는 아티팩트의 Share › Export에서 PowerPoint로 받을 수 있습니다. 받은 파일을 이 폴더에 두면 됩니다.
- 이 폴더의 PDF는 `deck-source/`를 Manrope 폰트로 렌더링한 것입니다. 아티팩트를 수정하면 PDF도 아티팩트에서 다시 내보내 주세요.

## 이 자료가 하지 않은 일

- 모델, 정책, 저장된 예측, 연구 기록, 검증 기록을 수정하지 않았습니다. 화면 촬영과 테스트는 작업 트리 복사본에서 실행했습니다.
- 발표 수치는 2026-10-20 실행 화면과 API, `output/verification/2026-10-20`에서 다시 확인했습니다. 이전 문서(`MiniMed_Implementation_Notes_EN.pdf` 등)의 오래된 수치는 쓰지 않았습니다.
- `_work/source-snapshot.tgz`는 촬영용 복사본을 만들 때 생긴 임시 파일입니다(소스와 `.minimed` 데이터 포함, `node_modules` 제외). 필요 없으면 삭제해도 됩니다. 저장소에 커밋하지 마세요.
