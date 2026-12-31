# 로봇 그리퍼 설계 대회 · 작업 규칙

- 공개 저장소: christian289-playground/dotnetwasm-gripper. GitHub CLI와 원격 git 작업 전에 환경 변수 GH_TOKEN/GITHUB_TOKEN을 해제하고 gh api user --jq .login으로 christian289 확인, 다르면 gh auth switch -u christian289. 한국어로 결과를 보고한다.
- 커밋은 관례형 접두사와 한글 요약으로 쓴다. 요청한 배포 범위에서 검증 후 master로 한 번만 푸시한다. 강제 푸시, 검사 우회, 브랜치 보호 완화 금지.

## 사용 기술과 역할

- .NET 11(net11.0) WebAssembly로 C# 계산을 실행한다. Blazor 없이 Microsoft.NET.Sdk.WebAssembly와 JSExport로 연결한다. Three.js가 기본 화면과 모형 읽기·시점 조작, Sculta WASM이 실제 형상 생성, NVIDIA SimReady GLB가 대상 물체를 담당한다.
- 화면 렌더러는 기본 Three.js와 선택형 Silk.NET 두 가지다. `silk/`는 별도 .NET 프로젝트와 연결 모듈이며, 사용자가 고를 때만 `./silk/_framework`를 내려받는다. C#(`Frame.cs`, `Resources.cs`, `Space.cs`)이 컬링·정렬·그림자 맵·유니폼·그리기 호출을, `bridge.js`가 Three.js 장면 전달을, `switch.js`가 전환 버튼과 실패 시 복귀를 맡는다. 재질 셰이더 코드는 Three.js가 제공한다. 물체 버튼의 작은 그림(`Stage.portrait`)은 시작할 때 Three.js가 그린다.
- 독립 앱이며 목록은 https://christian289-playground.github.io/dotnetwasm-toy/ 이다. 이 저장소만 빌드·배포한다.

## 구현 방식

- src/는 .NET 프로젝트, web/는 esbuild 브라우저 모듈, src/wwwroot/는 정적 화면·모형이다. npm ci --ignore-scripts → npm run build → npm test 후 필요시 npm start 로 /dotnetwasm-gripper/를 확인한다. GitHub Actions는 검사된 artifacts/site/를 Jekyll 없이 Pages에 직접 게시한다. _framework 누락 금지.
- Three.js를 쓰는 앱 8개(moving, physics, goldberg, logistics, gripper, ct, vision, maker)는 `silk/`와 `scripts/renderers.mjs`를 똑같이 복사해 쓴다. 고치면 나머지 저장소에도 같은 내용을 반영한다. `createSwitch`는 `WebGLRenderer`를 만든 직후 호출하고, 시험대 화면은 `renderer.render` 대신 `Stage.output.render`로 그린다.
- `bridge.js`의 `VIEW`·`ITEM`·`LIGHT`·`MATERIAL` 크기와 필드 순서는 `Frame.cs`의 구조체와 같아야 한다. 좌표는 Three.js처럼 배정밀도로 계산하고 GPU에 넘길 때 한 번만 반올림한다. `npm test`가 첫 시험이 끝나 멈춘 화면에서 두 렌더러의 픽셀을 비교한다.
- Silk.NET은 함수 포인터로 GL을 호출한다. 인자 형태가 새로운 GL 함수를 쓰면 `silk/Signatures.cs`에도 선언한다. 빠뜨리면 빌드는 되지만 브라우저에서 .NET 런타임이 중단된다.
- `silk/`는 네이티브 빌드라 `dotnet workload install wasm-tools --skip-manifest-update`가 필요하다. Actions도 같은 명령을 먼저 실행한다.
- 접촉 판정은 모두 C#이다. Field.cs는 삼각형을 닫는 축(x) 방향 높이장으로 바꾸고 STL 부피를 잰다. Gripper.cs는 재료량·휨, Contact.cs는 패드 탄성 접촉과 마찰 한계, Item.cs는 물체와 세로 평면 강체 운동, Trial.cs는 한 번의 집고 놓기, Lab.cs는 JSExport 진입점이다. web/shapes.js의 Sculta 코드가 형상의 유일한 원본이며 같은 STL이 계산과 화면에 쓰인다.
- 난수는 위치·각도·질량·가속 오차에만 쓰고 시드로 고정한다. 성공 여부를 난수나 고정값으로 정하지 않는다. 같은 문제 번호와 설계는 항상 같은 점수여야 한다.
- 물체를 바꾸면 web/objects.js의 질량·마찰을 GLB의 KHR_physics_rigid_bodies 기록과 맞추고, 기록이 없어 가정한 값은 assumed로 표시하며 credits.txt도 고친다.
- 자산과 WASM은 상대 경로, 대량 자료는 픽셀별 호출 대신 버퍼로 일괄 전달한다. SimReady 원저작자 NVIDIA, codepawl 변환 출처, CC BY 4.0 링크 및 변경 내역을 유지한다.

## 기술적 한계

- GitHub Pages는 정적 호스팅이다. 서버, 교차 출처 격리 헤더, 공유 메모리에 의존하지 않는다. .NET은 단일 스레드로 실행하고 별도 Worker는 메시지로 통신한다. 사용자 자료는 브라우저 안에서만 처리한다.
- 물체 회전은 이동 방향 세로 평면(y, z)에서만 계산한다. 무게중심은 겉모양을 균일 밀도로 채워 구하며(망치 파일의 무게중심 기록은 머리 반대쪽이라 쓰지 않는다), 찌그러짐 한계와 일부 마찰은 가정값이다. 화면의 '계산 방식과 한계'와 함께 고친다.
- Silk.NET 렌더러는 점, 스키닝, 모프, 와이어프레임, 배경 텍스처, 점광원 그림자를 지원하지 않는다. 장면에 들어오면 안내 문구를 띄우고 Three.js로 돌아간다. Three.js의 `renderer.properties`와 `shadow` 내부 구조에 기대므로 Three.js 버전을 올리면 픽셀 비교부터 확인한다.
- WebGL 2 지원 브라우저가 필요하다. 변환된 모형과 단순화된 시뮬레이션은 실제 물체의 정밀 측정·판정을 대신하지 않는다.
