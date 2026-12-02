"""Standalone Python configuration; never imported by the website."""
import os
from pathlib import Path

class Config:
    DATA_ROOT = Path(os.environ.get('NAVAI_DATA_ROOT', Path(__file__).parent / 'data'))
    MAX_CONTENT_LENGTH = 10 * 1024 * 1024
    MAX_ROWS = 100_000
    MAX_DATASETS = 20
    CORS_ORIGINS = os.environ.get('NAVAI_CORS_ORIGINS', 'http://localhost:8080,http://localhost:5173').split(',')
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SECURE = os.environ.get('NAVAI_HTTPS', '0') == '1'
    SESSION_COOKIE_SAMESITE = 'None' if SESSION_COOKIE_SECURE else 'Lax'
    SESSION_COOKIE_NAME = 'navai_session'
