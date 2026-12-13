@echo off
cd /d "%~dp0"
uv run --python 3.12 python build_dist.py
pause
