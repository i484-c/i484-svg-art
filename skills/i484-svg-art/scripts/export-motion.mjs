#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadPlaywright } from './lib/playwright-loader.mjs';
import { getPreset, PRESETS } from './lib/presets.mjs';
import { extractRootSvgDimensions, parseViewBox, updateRootSvgAttrs } from './lib/svg-utils.mjs';
import { applyAmbientState } from '../assets/ambient-adapter.mjs';

function parseArgs(argv) {
  const opts = {
    inFile: null,
    outFile: null,
    mode: 'timelapse',
    fps: 30,
    duration: 6,
    preset: null,
    scale: 1,
    emitRemotion: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for flag "${a}"`);
      return argv[++i];
    };
    if (a === '--in' || a === '-i') opts.inFile = nextVal();
    else if (a === '--out' || a === '-o') opts.outFile = nextVal();
    else if (a === '--mode') opts.mode = nextVal();
    else if (a === '--fps') opts.fps = Number(nextVal());
    else if (a === '--duration') opts.duration = Number(nextVal());
    else if (a === '--preset') opts.preset = nextVal();
    else if (a === '--scale') opts.scale = Number(nextVal());
    else if (a === '--emit-remotion') opts.emitRemotion = nextVal();
    else if (a.startsWith('-')) throw new Error(`Unknown flag "${a}"`);
  }
  return opts;
}

function easeOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return 1 - (1 - x) ** 3;
}

function buildRemotionTsx(svgSource, { fps, duration, mode }) {
  const escapedSvg = JSON.stringify(svgSource);
  return `import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';

const RAW_SVG = ${escapedSvg};

export const ArtMotion: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps = ${fps}, durationInFrames = ${Math.round(fps * duration)} } = useVideoConfig();
  const progress = Math.min(1, frame / Math.max(1, durationInFrames));
  const hour = (6 + progress * 24) % 24;
  const mood = hour >= 5 && hour < 9 ? 'morning' : hour >= 9 && hour < 16 ? 'day' : hour >= 16 && hour < 20 ? 'dusk' : 'night';

  return (
    <AbsoluteFill
      data-mood={mood}
      data-motion-mode="${mode}"
      style={{ ['--art-progress' as string]: String(progress) }}
      dangerouslySetInnerHTML={{ __html: RAW_SVG }}
    />
  );
};
`;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
  if (!opts.inFile || !opts.outFile) {
    console.error(
      `Usage: node export-motion.mjs --in <art.svg> --out <dest.mp4> --mode timelapse|reveal --fps 30 --duration 6 [--preset ${Object.keys(PRESETS).join('|')}] [--scale 1|2] [--emit-remotion dest.tsx]`,
    );
    process.exit(2);
  }
  if (!['timelapse', 'reveal'].includes(opts.mode)) {
    console.error(`Invalid --mode "${opts.mode}". Use timelapse or reveal.`);
    process.exit(2);
  }
  if (!Number.isFinite(opts.fps) || opts.fps <= 0 || !Number.isFinite(opts.duration) || opts.duration <= 0) {
    console.error('Invalid --fps or --duration (must be positive numbers).');
    process.exit(2);
  }

  const svgRaw = fs.readFileSync(path.resolve(opts.inFile), 'utf8');
  const vb = parseViewBox(svgRaw, null);
  const rootDim = extractRootSvgDimensions(svgRaw);
  let width = Math.max(1, Math.round(rootDim?.width ?? vb?.width ?? 1280));
  let height = Math.max(1, Math.round(rootDim?.height ?? vb?.height ?? 720));
  if (opts.preset) {
    const p = getPreset(opts.preset);
    width = p.width;
    height = p.height;
  }

  const outPath = path.resolve(opts.outFile);
  const framesDir = path.join(path.dirname(outPath), 'frames');
  fs.mkdirSync(framesDir, { recursive: true });

  if (opts.emitRemotion) {
    const tsxPath = path.resolve(opts.emitRemotion);
    fs.mkdirSync(path.dirname(tsxPath), { recursive: true });
    fs.writeFileSync(tsxPath, buildRemotionTsx(svgRaw, opts), 'utf8');
  }

  const totalFrames = Math.max(1, Math.round(opts.fps * opts.duration));
  const styledSvg = updateRootSvgAttrs(svgRaw, {
    preserveAspectRatio: 'xMidYMid slice',
    style: 'display:block;width:100%;height:100%',
  });
  const html = `<!doctype html><html><body style="margin:0;overflow:hidden;width:${width}px;height:${height}px"><div id="host" style="width:${width}px;height:${height}px">${styledSvg}</div></body></html>`;

  const chromium = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: opts.scale });
    await page.setContent(html, { waitUntil: 'load', timeout: 30000 });

    for (let i = 0; i < totalFrames; i++) {
      const t = totalFrames > 1 ? i / (totalFrames - 1) : 0;
      if (opts.mode === 'timelapse') {
        // morning (6h) -> day (12h) -> dusk (18h) -> night (24h) -> morning (30h = 6h)
        const hour = (6 + t * 24) % 24;
        const { tokens } = applyAmbientState(null, { hour, weather: 'clear' });
        const nightOp = t >= 0.65 && t <= 0.85 ? Math.sin(((t - 0.65) / 0.2) * Math.PI) : 0;
        await page.evaluate(({ tok, nOp }) => {
          const host = document.getElementById('host');
          for (const [k, v] of Object.entries(tok)) host.style.setProperty(k, v);
          for (const el of host.querySelectorAll('.art-mood-night-only')) {
            el.style.opacity = String(Number(nOp.toFixed(3)));
          }
        }, { tok: tokens, nOp: nightOp });
      } else {
        // reveal mode: staggered data-depth="0..4"
        const depths = [0, 1, 2, 3, 4].map((d) => {
          const start = d * 0.14;
          const local = (t - start) / 0.44;
          const e = easeOutCubic(local);
          return { d, op: Number(e.toFixed(3)), ty: Number(((1 - e) * 12).toFixed(2)) };
        });
        await page.evaluate((arr) => {
          const host = document.getElementById('host');
          for (const { d, op, ty } of arr) {
            for (const el of host.querySelectorAll(`[data-depth="${d}"]`)) {
              el.style.opacity = String(op);
              el.style.transform = `translateY(${ty}px)`;
            }
          }
        }, depths);
      }
      const frameName = `frame-${String(i + 1).padStart(4, '0')}.png`;
      await page.screenshot({ path: path.join(framesDir, frameName), clip: { x: 0, y: 0, width, height }, timeout: 30000 });
    }
  } finally {
    await browser.close();
  }

  let encodedMp4 = false;
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 5000 });
    execFileSync(
      'ffmpeg',
      ['-y', '-framerate', String(opts.fps), '-i', path.join(framesDir, 'frame-%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', outPath],
      { stdio: 'pipe', timeout: 60000 },
    );
    encodedMp4 = true;
  } catch {
    console.warn(`ffmpeg not available; kept ${totalFrames} PNG frames in ${framesDir}. Run:\n  ffmpeg -y -framerate ${opts.fps} -i ${path.join(framesDir, 'frame-%04d.png')} -c:v libx264 -pix_fmt yuv420p ${outPath}`);
  }

  console.log(JSON.stringify({ mode: opts.mode, frames: totalFrames, framesDir, outPath: encodedMp4 ? outPath : null, encodedMp4, remotionTsx: opts.emitRemotion ? path.resolve(opts.emitRemotion) : null }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
