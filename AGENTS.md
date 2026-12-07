# i484-svg-art

輪郭線なしの 2 トーン幾何学面構成で、エディトリアル品質の純 SVG アートを安定出力するための独立リポジトリ兼 Agent Skill です。

## 設計方針

- **ポータブル＆単独完結**：出力 `.svg` は呼び出し先プロジェクトにランタイム依存を持ち込まず、`<img>` や PDF でもフォールバック HEX で完結し、インライン `<svg>` では CSS 変数（`--art-bg`, `--art-light`, `--art-1`〜`--art-5`）で親テーマに追従します（デザインツールには焼き込み版、OGP には `export-png.mjs` を使用します）。
- **ハイブリッド品質保証**：LLM による幾何プリミティブ構成に加え、参照ガイド生成（`prep-ref.mjs`）・雛形生成（`new-art.mjs`）・構造リント（`lint-svg.mjs`）・パレット Bake／ID 名前空間化（`bake-svg.mjs`）・非破壊クロップ（`crop-svg.mjs`）・PNG 書き出し（`export-png.mjs`）・Playwright（Chromium）実ブラウザ視覚 QA（`render-qa.mjs`）を標準ワークフローとします。
- **複数スタイル拡張可能**：`skills/i484-svg-art/references/styles/` でスタイルを分離し、v1 は `editorial-geo` に特化しています。

## ディレクトリ構成

- `skills/i484-svg-art/`: 配布対象の Agent Skill 本体（[SKILL.md](skills/i484-svg-art/SKILL.md)・`references/`・ポータブル CLI 群 `scripts/`）
- `gallery/`: 検証済みマスター SVG 作例（6 点）
- `tests/`: `node:test` による自動テスト（`smoke.test.mjs`, `browser.test.mjs`）

## 主な検証コマンド

- `npm test`: パレット展開・ID 名前空間化・リント・CLI・ギャラリー全件の自動テスト（`tests/smoke.test.mjs`）
- `npm run test:browser`: Playwright（Chromium）による OKLCH 影色一致・OGP PNG・`prep-ref.mjs`・`render-qa.mjs` 実ブラウザテスト（`tests/browser.test.mjs`）
- `npm run lint:gallery`: `gallery/*.svg` の構造リント
- `npm run qa:gallery`: Playwright による 4 パレット比較シート・320px サムネ・`@media print` 検証（`.qa-output/gallery/` へ出力。環境変数 `PLAYWRIGHT_MODULE` で外部の Playwright モジュールも指定可能）

## 運用境界

- `skills/i484-svg-art/` や `scripts/` には個人環境の絶対パスやローカル専用ツールへの依存を含めないこと。
- 新規または編集した SVG は必ず `lint-svg.mjs`（PASS）と `render-qa.mjs` による目視確認を通すこと。
