# ai_ethics — 인공지능 텍스트 분류 · 윤리 수행평가 사이트

고등학교 정보 수업 수행평가용 웹앱이다. 학생은 텍스트 분류 모델을 직접 만들어 테스트하고, 그 결과를 바탕으로 인공지능 윤리 주의점 3가지를 서술해 제출한다. 교사는 실시간 대시보드로 진행 상황을 관리한다.

- 저장소: https://github.com/godskyson/ai_ethics (`main` 브랜치)
- 배포: GitHub Pages (`https://godskyson.github.io/ai_ethics/`)
- 디자인·분류기 참고 원본: https://godskyson.github.io/infoclass/text-classifier.html
  (로컬 사본: `../text-classifier.html`. 참고만 하고 수정하지 않는다)
- Firebase 프로젝트: `ai-ethics-3bb57` (수행평가 전용)
- **상세 설계는 `spec.md`를 따른다.** 이 문서와 spec.md가 다르면 spec.md가 기준이고, 다른 점을 발견하면 두 문서를 함께 고친다.
- 사용자: 학생(고등학생, 학교 크롬북/PC), 교사 1명
- 모든 UI 문구, 주석, 커밋 메시지는 **한국어**로 쓴다.

---

## 1. 기술 구성

| 항목 | 결정 |
|---|---|
| 프론트엔드 | 빌드 도구가 없는 정적 HTML + 바닐라 JS (ES modules). 프레임워크와 npm은 쓰지 않는다 |
| 백엔드 | Firebase Realtime Database + Firebase Auth (찬반투표 프로젝트 `../찬반투표/web`과 같은 방식) |
| SDK | `https://www.gstatic.com/firebasejs/10.12.2/firebase-{app,database,auth}.js` (버전 고정) |
| 폰트 | Pretendard Variable (jsDelivr CDN) |
| 분류 모델 | 참고 원본의 나이브 베이즈 분류기(단어 + 글자 1·2-gram 토큰, 라플라스 스무딩, softmax)를 그대로 옮긴다. 학습은 브라우저에서만 한다 |

### 파일 구조 (목표)

```
index.html            학생 화면 (로그인 → 대기 → 평가 → 제출)
teacher.html          교사 화면 (로그인 → 대시보드)
js/firebase-config.js Firebase 웹 설정값 (공개되어도 되는 값만)
js/classifier.js      tokenize / train / predict (참고 원본에서 이식)
js/common.js          공통 유틸: 해시, 학번 형식 검사, 시간 포맷
css/style.css         공통 스타일 (참고 원본의 디자인 토큰)
database.rules.json   Realtime Database 보안 규칙 (반드시 함께 관리)
README.md             교사용 사용 설명 (Firebase 설정 방법 포함)
```

새 파일을 만들기 전에 이 구조에 맞는지 확인한다. 구조를 바꾸면 이 문서도 함께 고친다.

---

## 2. 학생 화면 흐름 (`index.html`)

1. **로그인**: 학번(예: `20301` 형식. 반과 번호는 교사가 등록한 명단 기준)과 숫자 4자리 비밀번호를 입력한다.
   - 교사가 등록하지 않은 학번은 로그인할 수 없다.
   - 초기 비밀번호는 `0000`이다.
2. **비밀번호 변경 (첫 로그인 때 필수)**: 비밀번호가 `0000`이거나 교사가 초기화한 상태면, 새 4자리 비밀번호를 두 번 입력해야 다음으로 넘어간다. `0000`은 새 비밀번호로 쓸 수 없다.
   - 안내 문구에 다음 내용을 꼭 넣는다: "새 비밀번호를 꼭 기억하세요. 잊어버리면 선생님께 초기화를 요청하세요."
3. **대기 화면**: 교사가 **내 학급의** 평가를 시작하기 전(`exam/classes/{학급}/status` 값이 `ready`)에는 "선생님이 평가를 시작할 때까지 기다려 주세요" 화면만 보여 준다. 상태가 바뀌면 새로고침 없이 바로 전환한다.
4. **평가 단계**: 참고 원본과 같은 스텝퍼 UI를 쓴다.
   1. 모델 이름 정하기
   2. 학습 데이터 입력하기 (클래스 2개 이상, 클래스마다 문장 5개 이상)
   3. 학습하기 (진행률 애니메이션)
   4. 테스트하기: 자유 테스트 외에 **제출용 테스트 문장 3개**를 입력하고, 문장마다 분류 결과(1순위 클래스와 클래스별 확률)를 기록한다.
   5. 윤리 서술: 테스트 결과를 근거로 아래 3가지를 쓴다.
      - 개인정보 활용 시 주의점
      - 인공지능 편향 주의점
      - 인공지능 판단(결과를 믿고 따를 때) 주의점
      - 각 항목 옆에 학생이 입력한 테스트 문장 3개와 결과를 보여 주어 근거로 쓰게 한다.
      - 항목마다 최소 글자 수를 둔다 (기본값 50자. 상수로 관리).
   6. 제출 확인 → 제출 완료 화면. 평가가 종료되기 전까지는 학생이 `수정하기`로 다시 고치고 다시 제출할 수 있다. 수정하는 동안에도 제출 상태(`submitted:true`)는 유지되고 `step`만 5가 된다.
   - 제출용 테스트 문장마다 `?` 버튼으로 채점 기준을 보여 준다 (`js/exam.js`의 `TEST_RUBRIC`, 기준은 spec.md §6). 입력 자체를 검사하거나 막지는 않는다. 제한 시간 타이머는 두지 않는다.
5. **평가 종료**: 내 학급의 상태가 `ended`가 되면 입력을 막고 "평가가 종료되었습니다" 화면을 띄운다. 그 직전까지 입력한 내용은 이미 자동 저장되어 있어야 한다.

### 자동 저장과 이탈 감지

- 단계가 바뀔 때마다, 그리고 글을 입력하는 동안에는 디바운스(약 2초)를 걸어 진행 상태를 DB에 저장한다. 새로고침하거나 다시 로그인하면 저장된 단계부터 이어서 한다.
- 화면 이탈 감지: `visibilitychange`, `blur`/`focus` 이벤트가 생기면 `presence`에 현재 상태(`focused`/`away`)를 쓰고, 이탈 횟수와 마지막 이탈 시각을 누적해 기록한다. 제출 완료한 학생은 상태만 쓰고 횟수·시간은 누적하지 않는다.
- 접속 여부: `.info/connected`와 `onDisconnect()`로 `online` 값을 관리한다.
- 평가 화면의 모든 입력칸에서 붙여넣기·끌어다 놓기·복사·잘라내기를 막는다 (`js/exam.js`). 태블릿·스마트폰 키보드의 클립보드·자동 완성처럼 한 번에 5글자 이상 들어오는 입력도 되돌린다. 이런 시도와 붙여넣기·끌어다 놓기를 시도한 횟수는 `pasteCount`로 기록해 교사가 참고하게 한다.

---

## 3. 교사 화면 (`teacher.html`)

- **교사 로그인**: Firebase Auth 이메일/비밀번호 방식. 교사 권한은 보안 규칙에서 교사 계정 **uid**로 판별한다 (`database.rules.json`, `js/firebase-config.js`의 `TEACHER_UID`). 이메일로 판별하지 않는다.
- **명단 관리**: 학번을 추가·삭제한다. **학생 이름은 저장하지 않는다.** 반은 학번에서 계산한다(`20301` → 2-3). 여러 학번을 한 번에 붙여넣는 일괄 등록과, 학년·반·번호 범위로 한꺼번에 만드는 기능을 둔다. 새로 등록한 학생의 비밀번호는 `0000`이다.
- **평가 제어 (학급별)**: 학급마다 평가 시간이 다르므로 교사가 **평가 학급을 고른 뒤** `평가 시작` / `평가 종료` / `다시 평가 준비`를 누른다. 버튼은 고른 학급에만 적용되고, 다른 학급 학생은 대기 화면에 그대로 있다. 상태는 학급마다 `ready → running → ended` 순서로 바뀐다. 종료하는 순간 그 학급 학생의 진행 상황을 `results/{학급}_{examId}`에 스냅샷으로 복사해 보관한다.
- **대시보드**: 반 필터를 두고, 학생마다 카드나 표의 한 행으로 아래 내용을 실시간으로 보여 준다.
  - 접속 상태 (온라인 / 오프라인), 현재 화면 상태 (집중 / 이탈)
  - 현재 단계 (로그인 전 · 대기 · 1~6단계 · 제출 완료)
  - 이탈 횟수, 마지막 이탈 시각, 붙여넣기 횟수
  - 마지막 활동 시각
  - 상단 요약: 전체 인원, 접속 인원, 단계별 인원, 제출 인원, 지금 이탈 중인 인원
- **학생 상세 보기**: 모델 이름, 학습 데이터, 테스트 문장 3개와 결과, 윤리 서술 3개를 확인한다.
- **접속 기록**: 로그아웃 옆 버튼. 교사 화면에 들어올 때마다 `teacherLog`에 IP·시각·기기를 남기고(최근 30개), 이전 접속을 보여 준다. IP는 공개 IP 서비스에 묻는다 (`js/accesslog.js`).
- **비밀번호 초기화**: 학생마다 버튼을 둔다. 누르면 비밀번호가 `0000`으로 돌아가고 `mustChange` 값이 켜진다.
- **결과 보기와 내보내기**: 종료한 평가의 스냅샷을 조회하고 CSV로 다운로드한다 (엑셀에서 한글이 깨지지 않도록 BOM을 붙인다).

---

## 4. 데이터 모델 (Realtime Database)

```
exam/
  status: "ready" | "running" | "ended"
  classes/{classId}: { status, examId, startedAt, endedAt, resultId }  // 학급별 평가 상태
  minChars: number
  startedAt, endedAt: number (serverTimestamp)
roster/{studentId}: { classId, addedAt }                 // 교사만 쓴다. 이름 없음
pins/{studentId}: { hash, mustChange: bool }             // hash는 아무도 읽을 수 없다 (규칙 참고)
claims/{uid}: { sid, hash, at }                          // 로그인에 성공한 익명 uid와 학번의 연결
progress/{studentId}:
  step: number, updatedAt
  modelName, dataset: [{label, texts[]}]
  tests: [{text, top, probs:{label:prob}}] (3개)
  ethics: { privacy, bias, judgment }
  submitted: bool, submittedAt, submitCount
presence/{studentId}: { online, state: "focused"|"away", awayCount, lastAwayAt, pasteCount, lastSeen }
results/{classId}_{examId}: { meta: {classId, examId, ...}, students/{studentId}: progress·presence 스냅샷 } (종료 때 교사가 기록)
```

### 학생 인증 방식 (중요)

학생은 Firebase **익명 로그인**을 한 뒤 학번과 비밀번호로 "학번 소유권"을 얻는다.

- 비밀번호는 평문으로 저장하지 않는다. `SHA-256("ai_ethics:" + studentId + ":" + pin)`의 hex 값을 저장한다 (Web Crypto 사용).
- `pins`는 `.read: false`로 둔다. 로그인은 `claims/{auth.uid}`에 학번을 쓰면서 함께 보낸 해시가 `pins/{studentId}/hash`와 같을 때만 쓰기가 허용되도록 **보안 규칙으로 검증**한다. 그래서 클라이언트가 해시를 읽어 비교하는 코드는 만들지 않는다.
- `progress/{sid}`, `presence/{sid}`에는 claim의 `sid`가 일치하고 claim의 `hash`가 현재 `pins/{sid}/hash`와 같은 학생만 쓸 수 있다 (비밀번호가 바뀌거나 초기화되면 기존 로그인은 자동으로 무효가 된다). `progress`는 **그 학생 학급의** `exam/classes/{classId}/status === 'running'`일 때만 쓸 수 있다 (학급은 `roster/{sid}/classId`로 찾는다). 규칙 전문은 spec.md §5.4에 있다.
- 비밀번호 변경은 본인(claims 일치)만 할 수 있다. 초기화는 교사만 할 수 있다.
- 한계: 4자리 비밀번호라서 무차별 대입에 약하다. 수업 안에서 쓰는 수준의 보호로 받아들이고, README에 이 한계를 적는다.

`database.rules.json`을 바꾸면 Firebase 콘솔에도 반영해야 한다는 점을 사용자에게 알린다.

---

## 5. 디자인 규칙

- 참고 원본의 디자인 언어를 따른다: 모눈종이 배경, 2px 검은 테두리, 오프셋 그림자(`--shadow*`), 노란 강조색(`--accent: #ffd23f`), 클래스 색 `--c0`~`--c5`, Pretendard 폰트.
- 디자인 토큰(CSS 변수)은 `css/style.css`의 `:root`에서만 정의한다.
- 학생 화면은 너비 720px 이하의 1열 레이아웃으로, 모바일과 크롬북에서 가로 스크롤이 생기지 않게 한다. 교사 화면은 넓은 화면(1280px 이상)에 맞춘 대시보드 레이아웃이다.
- 접근성: 모든 입력에 label이나 aria-label을 단다. 키보드만으로 전체 흐름을 진행할 수 있어야 한다. `prefers-reduced-motion`을 존중한다.
- 대상이 고등학생이므로 안내 문구는 짧고 친근한 존댓말(해요체)로 쓴다.

---

## 6. 작업 규칙

- 개인정보: 앱은 학생 이름을 수집하지 않는다. 실제 학번을 코드, 커밋, 예시 데이터에 넣지 않고, 예시는 `10101`처럼 가짜 값만 쓴다. 상위 폴더(`../1반` 등)의 학생 자료는 이 저장소에 복사하지 않는다.
- Firebase 설정값(`firebase-config.js`)은 공개 웹 설정만 담는다. 서비스 계정 키, 교사 비밀번호 같은 비밀값은 저장소에 절대 넣지 않는다.
- 교사 계정 이메일과 비밀번호는 사용자가 Firebase 콘솔에서 직접 만든다. Claude가 대신 계정을 만들거나 비밀번호를 입력하지 않는다.
- 커밋과 푸시는 사용자가 요청할 때만 한다. 브랜치는 `main` 하나를 쓴다 (GitHub Pages가 배포하는 브랜치).
- 외부 스크립트는 버전을 고정한 CDN 주소만 쓴다.

## 7. 확인 방법

- 로컬 미리보기: 저장소 폴더에서 `node tools/serve.mjs`를 실행한 뒤 (이 PC에는 Python이 없다. `.claude/launch.json`의 `ai-ethics` 설정과 같다) `http://localhost:8000/`(학생)과 `/teacher.html`(교사)을 연다. ES module이라서 `file://`로 열면 동작하지 않는다.
- 기능을 바꾼 뒤에는 브라우저 창 두 개(교사 1개, 학생 1개)로 다음 시나리오를 확인한다.
  1. 교사가 학생 등록 → 학생이 `0000`으로 로그인 → 비밀번호 변경 강제 확인
  2. 대기 화면 → 교사가 한 학급만 평가 시작 → 그 학급 학생만 자동 전환, 다른 학급은 대기·저장 거부
  3. 학생이 다른 탭으로 이동 → 교사 대시보드에 이탈 표시와 횟수 증가
  4. 1~6단계 진행 → 새로고침 → 이어서 하기 → 제출
  5. 교사가 비밀번호 초기화 → 학생이 `0000`으로 다시 로그인
  6. 교사가 한 학급만 평가 종료 → 그 학급만 입력 차단, 다른 학급은 계속 진행 → 결과에 그 학급 학생만 있는지와 CSV 확인
- 분류기는 참고 원본과 같은 입력에 같은 확률을 내는지 확인한다.
- 보안 규칙은 Firebase 콘솔의 Rules Playground로 다음을 확인한다: 다른 학생의 `progress`에 쓰기 거부, `pins` 읽기 거부, 평가가 진행 중이 아닐 때 쓰기 거부.
