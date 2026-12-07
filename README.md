# i484-svg-art

輪郭線なしの面構成・一貫光源の 2 トーン陰影・限定 5〜6 色の調和パレットで、**エディトリアル品質の純 SVG アート** を安定出力するための Agent Skill および検証ツールキットです。

スライド（`i484-slides` 等）・Web サイトのヒーロー・記事アイキャッチ／OGP・README バナー・アプリの空状態イラストなど、プロジェクトを問わず再利用できます。

## 主な特徴

- **単独完結 × テーマ追従の両立**：すべての色にフォールバック HEX を埋め込んだ汎用 CSS 変数（`--art-bg`, `--art-light`, `--art-1`〜`--art-5`）を採用。`<img>` や PDF でも崩れず、インライン `<svg>` では親ページの配色テーマに自動追従します（デザインツールには焼き込み版 `--bake`、OGP には PNG 書き出しを使用します）。
- **印刷安全な紙グレイン**：`<feTurbulence>` による微細な紙の質感は `.art-grain`＋`@media print { .art-grain { display: none; } }` で印刷・PDF 時のラスタライズ崩れを防ぎます。
- **構造リント＆Playwright 視覚 QA**：`lint-svg.mjs` で構造・フォールバック・ID 整合を自動チェックし、`render-qa.mjs` で 4 パレット比較・320px サムネ・印刷メディアの PNG を出力して目視検品できます。
- **Reference-to-SVG（引き算再構成）対応**：参照写真からそのままトレースせず、象徴要素へ大胆に引き算して 30% 以上の余白と強いシルエットを再設計するワークフローをガイド化しています。

## クイックスタート

```bash
# 依存のインストール（Playwright 視覚 QA を使う場合）
npm install

# 自動テストの実行
npm test

# ギャラリー作例の構造リント
npm run lint:gallery

# Playwright 視覚 QA（4 パレット比較シート・320px サムネ・@media print 出力）
npm run qa:gallery
```

### パレット焼き込み・ID 名前空間化 CLI

```bash
# インライン用にフォールバック HEX と ID プレフィックスを更新
node skills/i484-svg-art/scripts/bake-svg.mjs --in gallery/01-skyline-bridge.svg --out dist/hero.svg --palette deep-teal --ns hero

# 外部配布・印刷用に完全 HEX 焼き込み＆グレイン除去
node skills/i484-svg-art/scripts/bake-svg.mjs --in gallery/01-skyline-bridge.svg --out dist/hero.print.svg --palette warm-ivory --bake --strip-grain

# OGP 用 PNG 書き出し（1200x630 / 2x = 2400x1260px）
node skills/i484-svg-art/scripts/export-png.mjs --in gallery/01-skyline-bridge.svg --out dist/ogp.png --preset ogp --palette warm-ivory --scale 2
```

## ギャラリー作例（`gallery/`）

| ファイル | 題材 | 着地パターン |
|---|---|---|
| `01-skyline-bridge.svg` | 都市スカイライン＋アーチ橋 | 抽象化水面リフレクション |
| `02-geo-landscape.svg` | 幾何学山並み＋灯台パビリオン | 湖面リフレクション |
| `03-abstract-arch.svg` | 抽象アーキテクチャ・オブジェ | 建築プラットフォーム＋映り込み |
| `04-monument-valley.svg` | モニュメントバレー（写真抽象化） | 大地の段丘（水面なし） |
| `05-santorini-oia.svg` | サントリーニ島イア（引き算ポスター） | 白い段々階段＋エーゲ海水平線 |
| `06-golden-gate.svg` | ゴールデンゲートブリッジ（写真抽象化） | 海面への斜め落ち影（鏡面反射なし） |

## 詳細ドキュメント

- スキル定義：[skills/i484-svg-art/SKILL.md](skills/i484-svg-art/SKILL.md)
- v1 スタイル造形文法（`editorial-geo`）：[skills/i484-svg-art/references/styles/editorial-geo.md](skills/i484-svg-art/references/styles/editorial-geo.md)
- CSS 変数トークン契約・プリセット：[skills/i484-svg-art/references/token-contract.md](skills/i484-svg-art/references/token-contract.md)
- 標準 4 パレット定義：[skills/i484-svg-art/references/palettes.md](skills/i484-svg-art/references/palettes.md)

## License

MIT
