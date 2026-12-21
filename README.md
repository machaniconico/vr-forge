# VR Forge

VR 開発会社への就職レベル到達と、学んだ知識・制作した VR ツールのポートフォリオ提出を一貫支援するデスクトップアプリ（Tauri v2 + React 19 + TypeScript + Three.js + Rust）。

## 主な機能（7 ワークスペース）
1. **Dashboard**: 6 軸スキルレーダー、就職準備度スコア、ポートフォリオ提出チェックリスト。
2. **Calculators**: 光学 PPD/FOV 計算機、フレームバジェット & GPU/VRChat 最適化監査（Blender/Unity/Unreal 監査 JSON 読込・Markdown レポート出力）、IPD/VR 酔い診断、4 座標系（OpenXR / Unity / Unreal / Blender）変換。
3. **3D Lab**: Three.js 4 シーン（Stereo Frustum / 4 座標系 & Quaternion / Locomotion & Vignette / GPU Profiler & Overdraw）、計器オーバーレイ（`H`）、高解像度 PNG 撮影（`Ctrl+Shift+S`）と作品添付。
4. **Tool Studio**: Rust 実 UDP OSC 送受信テスター（Pause・アドレス絞込対応）＆ 8 種の実務コード/連携ブリッジ生成器（Unity XRI / Unity Editor Bridge / UdonSharp / URP VR Shader / OpenXR C++ / Blender Python Add-on / Unreal Engine VR Audit & `DefaultEngine.ini` / VRChat OSC）。
5. **Devices**（`Ctrl+5`）で Meta Quest / Android XR の接続確認、APK 管理、Logcat、スクリーンショットの作品添付、MP4 録画、PCVR の OpenXR 診断ができます。実機操作にはデスクトップ版と Android SDK Platform-Tools が必要です。
6. **Academy**: 6 トラック 24 レッスン、基礎クイズ 24 問、技術面接・実務トラブル演習 12 問、専門用語集 112 語(超入門 / 基礎 / 現場の難易度とやさしいひとこと解説付き)。「入門・機材ガイド」は HTML をかじった程度の初学者向けの Level 0〜4(コピーして動く A-Frame サンプル付き)と、VR 機材のハードウェア開発を扱う H-1〜H-3(6 大サブシステム、BOM 構成比の公開推定、EVT / DVT / PVT の試作ゲート)の 8 モジュールで、用語は単語辞書、検証は Calculators / 3D Lab / Tool Studio へ 1 クリックで移れます。用語はどの画面からでも「単語辞書」(Ctrl+Shift+D)で開けます。
7. **Portfolio Studio**: STAR・Before/After 数値・自作範囲編集、外部 PNG/WebP 添付、3D Lab 条件復元、ライブプレビュー＆ 3 形式提出出力（スタンドアロン HTML + PDF 印刷 / GitHub リポジトリ一式 / STAR Markdown）。
- **AI Engine Hub**: Local LLM（Ollama / LM Studio / llama.cpp）および Cloud CLI（Codex / Claude Code / Gemini / Grok）への統一接続（面接添削・コードレビュー・STAR 推敲）。

## 開発・ビルドコマンド
```bash
pnpm install
pnpm dev              # Web プレビュー (http://localhost:1420)
pnpm tauri dev        # Tauri v2 デスクトップ起動
pnpm typecheck        # TypeScript 型チェック
pnpm test             # Vitest 単体テスト
pnpm build            # Frontend 本番ビルド
cargo test --manifest-path src-tauri/Cargo.toml
```

> WSL2 / Linux で `.deb` や `.AppImage` バンドルを作成する場合のみ `sudo apt install librsvg2-dev` が必要です。
