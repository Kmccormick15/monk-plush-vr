#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
}

function main() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    console.log('🔨 dist/ missing — running npm run build...');
    const res = spawnSync('npm', ['run', 'build'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      shell: process.platform === 'win32'
    });
    if (res.status !== 0) {
      console.error('❌ Build failed.');
      process.exit(1);
    }
  }

  let remoteUrl = '';
  try {
    remoteUrl = runGit(['remote', 'get-url', 'origin'], ROOT_DIR);
  } catch {
    console.error('❌ No git remote "origin" configured.');
    process.exit(1);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'monk-plush-gh-pages-'));
  try {
    fs.cpSync(DIST_DIR, tmpDir, { recursive: true });
    // Prevent GitHub Pages Jekyll from skipping anything
    fs.writeFileSync(path.join(tmpDir, '.nojekyll'), '', 'utf8');

    runGit(['init', '-b', 'gh-pages'], tmpDir);
    // Copy user name/email from repo/global config if available
    try {
      const name = runGit(['config', 'user.name'], ROOT_DIR);
      if (name) runGit(['config', 'user.name', name], tmpDir);
    } catch { /* fallback */ }
    try {
      const email = runGit(['config', 'user.email'], ROOT_DIR);
      if (email) runGit(['config', 'user.email', email], tmpDir);
    } catch { /* fallback */ }

    runGit(['add', '-A'], tmpDir);
    runGit(
      ['commit', '-m', `Deploy MONK PLUSH VR to GitHub Pages (${new Date().toISOString()})`],
      tmpDir
    );
    runGit(['remote', 'add', 'origin', remoteUrl], tmpDir);

    console.log('🚀 Pushing production dist/ to gh-pages branch...');
    execFileSync('git', ['push', '--force', 'origin', 'gh-pages'], {
      cwd: tmpDir,
      stdio: 'inherit'
    });

    console.log('\n✅ Deployed to GitHub Pages!');
    console.log('🥽 Meta Quest 3 HTTPS URL: https://kmccormick15.github.io/monk-plush-vr/\n');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
