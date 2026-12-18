#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "🐵 Launching MONK PLUSH VR for Meta Quest 3 & Desktop..."

if [ ! -d "node_modules" ]; then
  echo "📦 Installing packages..."
  npm install
fi

node scripts/serve-quest.mjs --open
