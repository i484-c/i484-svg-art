#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { lintSvg } from './lib/lint-core.mjs';

const args = process.argv.slice(2);
let jsonMode = false;
let allowCustomViewBox = false;
const files = [];

for (const a of args) {
  if (a === '--json') jsonMode = true;
  else if (a === '--custom') allowCustomViewBox = true;
  else if (a.startsWith('-')) {
    console.error(`Unknown flag "${a}". Usage: node lint-svg.mjs [--json] [--custom] <file.svg...>`);
    process.exit(2);
  } else {
    files.push(a);
  }
}

if (files.length === 0) {
  console.error('Usage: node lint-svg.mjs [--json] [--custom] <file.svg...>');
  process.exit(2);
}

const results = [];
let hasFailure = false;

for (const file of files) {
  const abs = path.resolve(file);
  try {
    const src = fs.readFileSync(abs, 'utf8');
    const res = lintSvg(src, path.basename(file), { allowCustomViewBox });
    results.push(res);
    if (!res.pass) hasFailure = true;
  } catch (err) {
    hasFailure = true;
    results.push({
      name: path.basename(file),
      pass: false,
      issues: [`Failed to read file "${file}": ${err.message}`],
      warnings: [],
      byteSize: 0,
      elementCount: 0,
    });
  }
}

if (jsonMode) {
  console.log(JSON.stringify(results, null, 2));
} else {
  for (const r of results) {
    const status = r.pass ? 'PASS' : 'FAIL';
    const kb = (r.byteSize / 1024).toFixed(1);
    console.log(`[${status}] ${r.name} (${r.elementCount} shapes, ${kb} KB)`);
    for (const issue of r.issues) console.log(`  - ERROR: ${issue}`);
    for (const warn of r.warnings) console.log(`  - WARN:  ${warn}`);
  }
}

process.exit(hasFailure ? 1 : 0);
