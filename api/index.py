"""Vercel entry point.

Vercel's Python runtime imports `app` from this module and serves it as an
ASGI application. Everything else lives in the app package exactly as it does
when you run uvicorn locally, so there is one codebase for both.
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("SERVERLESS", "1")

from app.main import app            # noqa: E402  (path set up above)

__all__ = ["app"]
