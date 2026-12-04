# i484-svg-art

輪郭線なしの 2 トーン幾何学面構成で、エディトリアル品質の純 SVG アートを安定出力するための独立リポジトリ兼 Agent Skill です。

## 設計方針

- **ポータブル＆単独完結**：出力 `.svg` は呼び出し先プロジェクトにランタイム依存を持ち込まず、`<img>`・OGP・PDF・デザインツールでもフォールバック HEX で完結し、インライン `<svg>` では CSS 変数（`--art-bg`, `--art-light`, `--art-1`〜`--art-5`）で親テーマに追従します。
- **ハイブリッド品質保証**：LLM による幾何プリミティブ構成に加え、構造リント（`lint-svg.mjs`）・パレット Bake／ID 名前空間化（`bake-svg.mjs`）・Playwright（Chromium）実ブラウザ視覚 QA（`render-qa.mjs`）を標準ワークフローとします。
- **複数スタイル拡張可能**：`skills/i484-svg-art/references/styles/` でスタイルを分離し、v1 は `editorial-geo` に特化しています。

## ディレクトリ構成

- `skills/i484-svg-art/`: Agent Skill 本体（[SKILL.md](skills/i484-svg-art/SKILL.md) および `references/`）
- `scripts/`: Node.js（ESM `.mjs`）製の構造リント・パレット Bake・Playwright QA CLI 群
- `gallery/`: 検証済みマスター SVG 作例（6 点）
- `tests/`: `node:test` による自動テスト（`smoke.test.mjs`）

## 主な検証コマンド

- `npm test`: パレット展開・ID 名前空間化・リント・CLI・ギャラリー全件の自動テスト
- `npm run lint:gallery`: `gallery/*.svg` の構造リント
- `npm run qa:gallery`: Playwright による 4 パレット比較シート・320px サムネ・`@media print` 検証（`.qa-output/gallery/` へ出力。環境変数 `PLAYWRIGHT_MODULE` で外部の Playwright モジュールも指定可能）

## 運用境界

- `skills/i484-svg-art/` や `scripts/` には個人環境の絶対パスやローカル専用ツールへの依存を含めないこと。
- 新規または編集した SVG は必ず `lint-svg.mjs`（PASS）と `render-qa.mjs` による目視確認を通すこと。
