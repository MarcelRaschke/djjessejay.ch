#!/usr/bin/env node
// Share the reviewed public allowlist with GitHub Pages.
import { execFileSync } from 'node:child_process';
execFileSync(process.execPath, ['scripts/stage-pages-site.mjs', 'dist'], { stdio: 'inherit' });
execFileSync('python3', ['scripts/check-public-provenance.py', 'dist', '--write'], { stdio: 'inherit' });
