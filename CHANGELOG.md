# 変更履歴

## [Unreleased]

- **Phase 24 | Tool Studio → VRChat・Unity 素材**（`Ctrl+K` で `studio:vrchat-assets`）を追加。プロシージャルテクスチャ＆アイコン（MatCap / Toon ランプ / Expression アイコン / Emission マスク / シームレス PBR 3 マップ PNG）、VRChat アバターギミック＆PhysBone（256 bit 同期予算検証・SDK3 / Modular Avatar 用 Unity Editor C#）、ワールド・Unity 6 URP 素材パック（UdonSharp / XRI 3.x 切替・Stereo シェーダー・`AssetPostprocessor`）、簡易 3D プロップ GLB 生成＆Unity Prefab セットアップ C# の 4 モードを統合しました（フロントエンド 64 ファイル・762 テスト / Rust 99 テスト）。

## [v0.2.0]

Phase 14〜23 と Stage 1〜3 を収録。テスト構成はフロントエンド 60 ファイル・715 テストと Rust 98 テストです。

### 追加

- **Phase 14〜17** では Calculators に「MR プレイエリア」、Tool Studio に「ハンドトラッキング」、3D Lab に「テクスチャ圧縮・VRAM」、Devices に「クラッシュ解析」を追加。MR の安全設計、OpenXR 26 関節のジェスチャー設計、テクスチャ圧縮と VRAM の試算、匿名化したクラッシュレポートの出力に対応しました。
- **Phase 18〜20** では Calculators に「フォービエーション」、3D Lab に「VR カラー・OLED」、Tool Studio に「XR 回帰 CI」を追加。視線追跡を使った描画負荷の推定、黒レベル・Black Smear・HDR トーンマッピングの比較、GitHub Actions 用の XR 予算検証バンドル生成に対応しました。
- **Stage 2 | Academy ＆ Portfolio Studio** では Phase 14〜20 の専門用語 12 語と対応ツールへのリンクを追加し、用語集を計 124 語に拡充。MR 安全設計、ハンドトラッキング、テクスチャ圧縮、XR 回帰 CI の STAR テンプレート 4 種と、提出前のテンプレート未記入検出を追加しました。
- **Stage 3 | Phase 21「ボトルネック診断」**（Calculators）は CPU / GPU、VRAM、メモリ帯域、サーマル、遅延・再投影から原因候補の上位 3 件と優先対策を提示します。対策から関連ツールを開き、診断レポートを Markdown で出力できます。`Ctrl+K` で `bottleneck-wizard` を検索します。
- **Stage 3 | Phase 22「HMD 比較・移植」**（Calculators）は 15 種の HMD プロファイルから最大 6 台を横並びで比較し、移植元と移植先の差分、推定難易度、優先順のチェックリストを Markdown に出力できます。`Ctrl+K` で `hmd-porting` を検索します。
- **Stage 3 | Phase 23「XR シナリオ」**（Tool Studio）は 6DoF、ハンドジェスチャー、OSC、予算アサーションを使った決定論的リプレイと回帰テスト用のシナリオを作成できます。4 トラックの SVG タイムラインと JSON / Node.js / Unity C# 出力に対応しました。`Ctrl+K` で `studio:xr-scenario` を検索します。

### 変更

- **Track 1 | ビジュアル QA** で、Phase 14〜17 のタブの横スクロール表示、ファイル選択ボタンの日本語ラベル、空状態の案内を改善しました。
- **Stage 1 | 最終ビジュアル QA** で、Phase 14〜20 のパネルを調整し、フォービエーションの判定結果や XR 回帰 CI の出力パネルを見やすくしました。
- **Track 2 | ビルド** で、Vite 8 のチャンク分割により初期エントリを 150 kB 未満に縮小しました。`pnpm build:win` で Windows ポータブル EXE を生成できます。
- **Track 3 | Rust のローカル監査と実機ログ** では Unity・Unreal・Godot の XR 設定監査とパッチ適用を拡充し、接続中の Android XR 実機から直近の Logcat 500 行をクラッシュ解析へ 1 クリックで取り込めるようにしました。

## [v0.1.0]

### 追加

- **Phase 1〜5** の初回リリース。Devices の ADB 操作・Logcat・OpenXR 診断、4 エンジン向けプロジェクト雛形とローカル監査、3D Lab の WebXR プレビュー・GLSL 編集・GLB / VRM 監査、仮想 6DoF / VMC / VRChat OSC、Dashboard ランチャーと `Ctrl+K` のコマンドパレットを収録しました。
- **Phase 6〜9** ではワイヤレス ADB・APK デプロイ・実機性能計測、OpenXR Action Map、GLB / VRM のテクスチャ軽量化、空間 UI 可読性と VAC のチェックを追加しました。
- **Phase 10〜13** ではストア審査プリフライト、空間オーディオ・ハプティクス、ADB ファイル管理、マルチプレイヤー VR のネットコード帯域・同期遅延の試算を追加しました。
