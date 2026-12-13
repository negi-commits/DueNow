#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
PY=$(command -v python3 || command -v python)
[ -z "$PY" ] && { echo "Python 3.10+ required."; exit 1; }
[ -d .venv ] || "$PY" -m venv .venv
source .venv/bin/activate
pip install -q --upgrade pip && pip install -q -r requirements.txt
[ -f .env ] || cp .env.example .env
PORT="${PORT:-8000}"
echo; echo "  Operations Tracker → http://localhost:${PORT}"; echo
exec uvicorn app.main:app --host 0.0.0.0 --port "$PORT"
