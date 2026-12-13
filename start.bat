@echo off
cd /d "%~dp0"
echo Iniciando CS2 Pixels Mobile...
uv run --python 3.12 python server.py
pause
