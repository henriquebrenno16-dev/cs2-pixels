import io
import json
import os
import re
import socket
import time
import uuid
from pathlib import Path
from typing import Optional

import segno
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
UPLOADS_DIR = BASE_DIR / "uploads"
STATIC_DIR = BASE_DIR / "static"
LINEUPS_FILE = DATA_DIR / "lineups.json"

DATA_DIR.mkdir(exist_ok=True)
UPLOADS_DIR.mkdir(exist_ok=True)
STATIC_DIR.mkdir(exist_ok=True)

ALLOWED_VIDEO_EXTS = {".mp4", ".webm", ".mov", ".m4v", ".gif"}
ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}

app = FastAPI(title="CS2 Pixels · Lineups Mobile")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def load_db() -> dict:
    if not LINEUPS_FILE.exists():
        return {"maps": [], "lineups": [], "execs": []}
    with open(LINEUPS_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def save_db(db: dict) -> None:
    tmp = LINEUPS_FILE.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(db, f, ensure_ascii=False, indent=2)
    tmp.replace(LINEUPS_FILE)


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def extract_youtube_id(url: str) -> Optional[str]:
    if not url:
        return None
    patterns = [
        r"(?:youtube\.com/watch\?v=|youtu\.be/|youtube\.com/shorts/|youtube\.com/embed/)([A-Za-z0-9_-]{11})",
    ]
    for pat in patterns:
        m = re.search(pat, url)
        if m:
            return m.group(1)
    return None


class LineupCreate(BaseModel):
    map_id: str
    title: str
    side: str  # T | CT
    grenade: str  # smoke | flash | molly | he
    throw_type: str  # Botão Esq | Jumpthrow | W+Jumpthrow | Botão Dir | Esq+Dir | Run+Throw
    difficulty: str = "Fácil"
    from_callout: str
    to_callout: str
    from_x: float  # 0..100 normalized map coord
    from_y: float
    to_x: float
    to_y: float
    aim_guide: str
    why_use: str = ""
    setpos: str = ""
    youtube_url: str = ""
    video_start: int = 0
    video_end: int = 0


class VideoAttach(BaseModel):
    youtube_url: str = ""
    video_start: int = 0
    video_end: int = 0


@app.get("/api/info")
def api_info():
    ip = get_lan_ip()
    port = int(os.environ.get("PORT", "8085"))
    return {
        "lan_ip": ip,
        "port": port,
        "mobile_url": f"http://{ip}:{port}",
        "local_url": f"http://localhost:{port}",
    }


@app.get("/api/qr.svg")
def api_qr_svg():
    ip = get_lan_ip()
    port = int(os.environ.get("PORT", "8085"))
    url = f"http://{ip}:{port}"
    qr = segno.make(url, error="m")
    buf = io.BytesIO()
    qr.save(buf, kind="svg", scale=6, border=2, dark="#0f172a", light="#ffffff")
    return Response(content=buf.getvalue(), media_type="image/svg+xml")


@app.get("/api/data")
def api_get_data():
    return load_db()


@app.post("/api/lineups")
def api_create_lineup(payload: LineupCreate):
    db = load_db()
    new_item = {
        "id": f"px-{uuid.uuid4().hex[:8]}",
        "map_id": payload.map_id,
        "title": payload.title.strip(),
        "side": payload.side.upper(),
        "grenade": payload.grenade.lower(),
        "throw_type": payload.throw_type,
        "difficulty": payload.difficulty,
        "from_callout": payload.from_callout.strip(),
        "to_callout": payload.to_callout.strip(),
        "from_x": round(payload.from_x, 1),
        "from_y": round(payload.from_y, 1),
        "to_x": round(payload.to_x, 1),
        "to_y": round(payload.to_y, 1),
        "aim_guide": payload.aim_guide.strip(),
        "why_use": payload.why_use.strip(),
        "setpos": payload.setpos.strip(),
        "video_url": "",
        "thumb_url": "",
        "youtube_id": extract_youtube_id(payload.youtube_url) or "",
        "video_start": max(0, int(payload.video_start or 0)),
        "video_end": max(0, int(payload.video_end or 0)),
        "favorite": True,
        "custom": True,
        "created_at": int(time.time()),
    }
    db["lineups"].insert(0, new_item)
    save_db(db)
    return new_item


@app.post("/api/lineups/{lineup_id}/favorite")
def api_toggle_favorite(lineup_id: str):
    db = load_db()
    for item in db["lineups"]:
        if item["id"] == lineup_id:
            item["favorite"] = not bool(item.get("favorite", False))
            save_db(db)
            return {"id": lineup_id, "favorite": item["favorite"]}
    raise HTTPException(status_code=404, detail="Pixel não encontrado")


@app.post("/api/lineups/{lineup_id}/youtube")
def api_attach_youtube(lineup_id: str, payload: VideoAttach):
    yt_id = extract_youtube_id(payload.youtube_url)
    if payload.youtube_url and not yt_id:
        raise HTTPException(status_code=400, detail="Link do YouTube inválido")
    db = load_db()
    for item in db["lineups"]:
        if item["id"] == lineup_id:
            item["youtube_id"] = yt_id or ""
            item["video_start"] = max(0, int(payload.video_start or 0))
            item["video_end"] = max(0, int(payload.video_end or 0))
            if yt_id:
                item["video_url"] = ""
            save_db(db)
            return item
    raise HTTPException(status_code=404, detail="Pixel não encontrado")


@app.post("/api/lineups/{lineup_id}/upload")
async def api_upload_media(lineup_id: str, file: UploadFile = File(...)):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_VIDEO_EXTS and ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"Formato não suportado ({ext}). Use MP4, WebM, MOV, GIF, PNG ou JPG.",
        )
    db = load_db()
    target = None
    for item in db["lineups"]:
        if item["id"] == lineup_id:
            target = item
            break
    if not target:
        raise HTTPException(status_code=404, detail="Pixel não encontrado")

    fname = f"{lineup_id}_{uuid.uuid4().hex[:6]}{ext}"
    dest = UPLOADS_DIR / fname
    content = await file.read()
    with open(dest, "wb") as out:
        out.write(content)

    if ext in ALLOWED_VIDEO_EXTS:
        target["video_url"] = f"/uploads/{fname}"
        target["youtube_id"] = ""
    else:
        target["thumb_url"] = f"/uploads/{fname}"
    save_db(db)
    return target


@app.delete("/api/lineups/{lineup_id}")
def api_delete_lineup(lineup_id: str):
    db = load_db()
    before = len(db["lineups"])
    db["lineups"] = [x for x in db["lineups"] if x["id"] != lineup_id]
    if len(db["lineups"]) == before:
        raise HTTPException(status_code=404, detail="Pixel não encontrado")
    save_db(db)
    return {"deleted": lineup_id}


@app.get("/api/practice-cfg")
def api_practice_cfg():
    cfg = """// =======================================================
// CS2 PIXELS · CFG DE TREINO DE GRANADAS (brnJESUS)
// Salve em: .../Counter-Strike Global Offensive/game/csgo/cfg/treino_granadas.cfg
// No console do CS2 (em mapa local): exec treino_granadas
// =======================================================
sv_cheats 1
mp_limitteams 0
mp_autoteambalance 0
mp_roundtime 60
mp_roundtime_defuse 60
mp_maxmoney 60000
mp_startmoney 60000
mp_freezetime 0
mp_buytime 9999
mp_buy_anywhere 1
sv_infinite_ammo 1
ammo_grenade_limit_total 5
sv_grenade_trajectory_prac_pipreview 1
sv_grenade_trajectory_prac_trailtime 6
sv_showimpacts 1
bot_kick
mp_warmup_end
mp_restartgame 1

// Atalhos úteis (altere as teclas se quiser):
// bind "n" "noclip"
// bind "p" "sv_rethrow_last_grenade"
// bind "l" "ent_fire smokegrenade_projectile kill; stopsound"

echo ">>> [CS2 PIXELS] CFG de treino carregada!"
"""
    return PlainTextResponse(
        content=cfg,
        headers={"Content-Disposition": 'attachment; filename="treino_granadas.cfg"'},
    )


app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
def serve_index():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/manifest.json")
def serve_manifest():
    return FileResponse(STATIC_DIR / "manifest.json", media_type="application/manifest+json")


@app.get("/sw.js")
def serve_sw():
    return FileResponse(STATIC_DIR / "sw.js", media_type="application/javascript")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8085"))
    ip = get_lan_ip()
    print("=" * 60)
    print("  CS2 PIXELS · MOBILE APP RODANDO!")
    print(f"  No PC:      http://localhost:{port}")
    print(f"  No Celular: http://{ip}:{port}  (mesmo Wi-Fi)")
    print("=" * 60)
    uvicorn.run(app, host="0.0.0.0", port=port)
