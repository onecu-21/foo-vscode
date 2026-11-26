# foo for VS Code — BOJ Helper

**Less setup. More solving.**

[English](README.md) · 한국어

백준 온라인 저지(BOJ)용 Rust CLI인 [`foo`](https://github.com/onecu-21/foo)에 GUI를 입힌 VS Code 확장입니다. 편집기 안에서 문제집을 살펴보고, 문제를 이동하고, 로컬 테스트를 실행하고, 풀이를 GitHub에 올립니다.

## 설치와 시작

VS Code 1.100 이상, `foo` CLI, 사용할 언어의 컴파일러 또는 인터프리터가 필요합니다. `foo`는 Rust의 Cargo로 설치합니다.

```sh
cargo install --git https://github.com/onecu-21/foo --locked
```

이어서 이 저장소의 루트에서 확장을 빌드해 설치합니다.

```sh
npm install
npm run package
code --install-extension foo-vscode-0.0.1.vsix
```

활동 표시줄의 **foo** 보기를 엽니다. `foo`를 아직 설정하지 않았다면 톱니바퀴 버튼을 눌러 언어와 작업 폴더를 고르고 저장합니다. 터미널에서 `foo init`을 실행하지 않아도 됩니다. VS Code가 `foo`를 찾지 못하면 `foo.executablePath`를 지정합니다.

## 문제집 등록과 풀이

BOJ는 사이트 스크래핑을 금지하므로 `foo`와 이 확장은 백준 페이지를 가져오지 않습니다. **추가**를 눌러 브라우저에서 직접 저장한 문제집 또는 단계별 문제 페이지를 가져오거나, 제목과 문제 번호를 입력합니다.

| 위치 | 동작 |
| --- | --- |
| 트리 | 문제집과 문제 목록입니다. 문제를 누르면 브라우저에 문제 페이지를, VS Code에 문제 폴더를 열고 해당 문제집을 활성화합니다. |
| 시작 / 이전 / 다음 | 활성 문제집의 현재, 이전, 다음 문제를 엽니다. |
| 체크박스 | 백준에서 정답을 받았는지 직접 남기는 메모입니다. 확장은 백준을 확인할 수 없습니다. |
| 상태 표시줄 | `2557 · 1/13 · C++`처럼 표시합니다. 누르면 명령 메뉴가 열리며, 번호로 문제를 열 수도 있습니다. |
| 톱니바퀴 | `foo`의 기본 언어, 작업 폴더, 컴파일러, VS Code 경로를 바꾸고 확장 설정으로 이동합니다. |

언어 목록에는 설치된 `foo`가 지원하는 언어가 표시됩니다.

## 실행과 코드 복사

문제 폴더에서 `F5`를 누르면 파일을 저장하고, **문제의 소스 코드를 클립보드에 복사한 뒤** 빌드하고 실행합니다. 백준 제출창에 바로 붙여 넣으면 됩니다. 클립보드를 그대로 두려면 `foo.copyOnF5`를 `false`로 설정합니다. 디버깅이 멈춰 있을 때의 `F5`는 기존처럼 계속 실행합니다.

## 로컬 테스트

테스트 케이스는 문제 폴더의 `tests/`에 있는 `<이름>.in`과 `<이름>.out`(또는 `.ans`) 파일 쌍입니다.

- **테스트 케이스 추가**는 붙여 넣을 빈 파일 쌍을 만듭니다.
- **예제 가져오기**는 HTML로 저장한 문제 페이지에서 예제와 제목을 읽습니다.
- **테스트 실행**은 케이스마다 `AC`, `WA`, `TLE`, `ERR`(컴파일 또는 런타임 오류)를 표시합니다. 케이스마다 다시 빌드하므로 시간 제한에는 빌드 시간이 포함됩니다.

| 설정 | 기본값 | 의미 |
| --- | --- | --- |
| `foo.test.directory` | `tests` | 문제 폴더 안의 테스트 케이스 폴더 |
| `foo.test.timeoutMs` | `10000` | 빌드를 포함한 케이스당 시간 제한 |
| `foo.test.compare` | `lenient` | `lenient`는 줄 끝 공백과 끝의 빈 줄을 무시합니다. `exact`, `tokens`, `float`도 있습니다. |
| `foo.test.floatTolerance` | `0.000001` | `float` 방식에서 허용하는 절대 또는 상대 오차 |
| `foo.test.stopOnFirstFailure` | `false` | 처음 실패한 케이스에서 멈춥니다. |
| `foo.test.revealOutput` | `onFailure` | 출력 패널을 여는 시점: `onFailure`, `always`, `never` |

## GitHub 업로드

문제의 GitHub 버튼을 누릅니다. 기본 설정에서는 VS Code의 GitHub 계정으로 로그인하고, 저장소(`owner/name`)를 물어본 뒤, 없으면 비공개로 만들고, 커밋하기 전에 확인을 받습니다. `foo.github.method`를 `git`으로 바꾸면 로컬 클론에 본인의 git 인증 정보로 커밋합니다.

| 설정 (`foo.github.…`) | 기본값 | 의미 |
| --- | --- | --- |
| `method` | `api` | `api`(GitHub API) 또는 `git`(로컬 클론) |
| `repository`, `branch` | 비어 있음 | `api`의 대상. 브랜치가 비어 있으면 기본 브랜치 |
| `createIfMissing`, `visibility` | `true`, `private` | 없는 저장소 만들기 (`api`) |
| `localPath`, `push` | 비어 있음, `true` | 로컬 클론 경로와 커밋 후 push 여부 (`git`) |
| `directoryTemplate` | `{lang}/{id}` | 문제별 폴더 |
| `commitMessageTemplate` | `[{langLabel}] BOJ {id}` | 커밋 메시지 |
| `readmeTemplate` | 설정 화면 참고 | 문제 폴더에 쓰는 README |
| `include` | `source`, `readme` | 올릴 항목: `source`, `tests`, `readme` |
| `trigger` | `manual` | `onTestsPass` 또는 `onMarkSolved` 때 자동 업로드 |
| `requireTestsPass` | `false` | 로컬 테스트를 통과한 문제만 업로드 |
| `confirmBeforeUpload` | `true` | 파일과 커밋 메시지를 먼저 보여줌 |
| `onExisting` | `overwrite` | 소스 파일이 이미 있을 때: `overwrite`, `skip`, `rename` |
| `updateIndex`, `indexFile` | `true`, `README.md` | 저장소에 푼 문제 표를 유지 |
| `openAfterUpload` | `false` | 업로드한 커밋을 브라우저에서 열기 |

템플릿에는 `{id}`, `{title}`, `{lang}`, `{langLabel}`, `{ext}`, `{source}`, `{workbook}`, `{index}`, `{index3}`, `{url}`, `{result}`, `{date}`를 쓸 수 있습니다.

## 기타 설정

| 설정 | 기본값 | 의미 |
| --- | --- | --- |
| `foo.executablePath` | `foo` | `foo` 실행 파일 |
| `foo.openBrowser` | `true` | 문제를 이동할 때 문제 페이지 열기 |
| `foo.openFolderIn` | `currentWindow` | 또는 `newWindow` |
| `foo.copyOnF5` | `true` | `F5`를 누를 때 소스 코드 복사 |

## 파일

문제집, 풀이 위치, `foo` 설정은 `foo`의 `config.toml`과 `state.toml`에 있습니다. 확장은 CLI를 통해서만 바꾸므로 터미널과 확장의 상태가 같게 유지됩니다. 테스트 결과, 정답 표시, 문제 제목은 문제 폴더가 아니라 VS Code에 저장합니다.

## 개발과 검증

```sh
npm run typecheck
npm test            # Node 23.6 이상
npm run build       # 또는 npm run watch
npm run package     # .vsix 생성
```

이 저장소에서 `F5`를 누르면 Extension Development Host가 실행됩니다. 로그인, 자동 제출, 백준 페이지 가져오기는 구현 범위에서 제외합니다.

## 라이선스

[MIT License](LICENSE)로 배포합니다.
