# Web Integration Guide (`<i484-art>`, Seed Themes, Multi-Tenant SaaS)

`i484-svg-art` は **Light DOM** ベースのゼロ依存アセット（`assets/`）を提供しており、フレームワークを問わずテーマ追従・レスポンシブ画角クロップ・視差モーションを組み込めます。

## 1. `<i484-art>` Web Component（素の HTML / Astro / Vite）

```html
<link rel="stylesheet" href="./assets/art-seed-theme.css" />
<link rel="stylesheet" href="./assets/art-moods.css" />
<link rel="stylesheet" href="./assets/art-motion.css" />
<script type="module" src="./assets/i484-art-element.mjs"></script>

<i484-art
  src="/assets/01-colosseum.svg"
  mood="dusk"
  focus="0.5,0.4"
  fit="cover"
  parallax
  interactive
  style="width: 100%; height: 60vh;"
></i484-art>
```

- Shadow DOM を使わず Light DOM にインライン `<svg>` を展開するため、親の CSS 変数・`view-transition-name`・`@media print` がそのまま効きます。
- 複数インスタンス配置時も ID は `i484-inst-<n>-` で自動プレフィックス化されます。

## 2. React / Next.js（マルチテナント SaaS 向け 1 シード配色）

テナントごとのブランド色 1 色（`--art-seed`）だけを渡せば、7 トークンと影色が自動調和します。

```tsx
export function TenantHero({ tenantBrandHex, dark, svgMarkup }: {
  tenantBrandHex: string;
  dark?: boolean;
  svgMarkup: string;
}) {
  return (
    <div
      className="art-seed-theme art-reveal"
      data-theme={dark ? 'dark' : 'light'}
      style={{
        ['--art-seed' as string]: tenantBrandHex,
        ['--art-bg' as string]: dark ? '#141413' : '#F8F8F6',
      }}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
}
```

## 3. ビルド時マルチフォーマット展開（`build-bundle.mjs`）

```bash
node skills/i484-svg-art/scripts/build-bundle.mjs \
  --in gallery/01-colosseum.svg \
  --out dist/hero \
  --ns hero \
  --focus 0.5,0.4 \
  --seed "#1D4ED8" --bg "#F8F8F6" \
  --mobile-ratio 4:5 \
  --ogp-scale 2
```

Vite / Astro のビルドフックからは ES モジュールとして `import { buildBundle } from '.../scripts/build-bundle.mjs'` で直接呼び出せます。

## 4. トークンブリッジ（VitePress / Docusaurus / 独自 Design System）

`assets/bridges/` の CSS を読み込むだけで既存のドキュメントフレームワークのブランド色・ダークモードへ自動連動します。
- `assets/bridges/bridge-design-system.css`
- `assets/bridges/bridge-vitepress.css`
- `assets/bridges/bridge-docusaurus.css`
