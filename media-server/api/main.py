from __future__ import annotations

import asyncio
import hmac
import json
import os
import re
import shutil
import sqlite3
import subprocess
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import httpx
from fastapi import BackgroundTasks, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse

DATA_DIR = Path(os.getenv("RFHT_MEDIA_DATA", "/data")).resolve()
JOBS_DIR = DATA_DIR / "jobs"
DB_PATH = DATA_DIR / "jobs.sqlite3"
API_TOKEN = os.getenv("RFHT_MEDIA_API_TOKEN", "")
VOICEBOX_URL = os.getenv("VOICEBOX_API_URL", "http://voicebox:17493").rstrip("/")
VOICEBOX_MODEL = os.getenv("VOICEBOX_MODEL", "qwen")
VOICEBOX_VOICE = os.getenv("VOICEBOX_DEFAULT_VOICE", "")
REMOTION_API_URL = os.getenv("REMOTION_API_URL", "http://remotion-renderer:3001").rstrip("/")
MAX_MOTION_AUDIO_BYTES = int(os.getenv("RFHT_MAX_MOTION_AUDIO_BYTES", str(50 * 1024 * 1024)))
MAX_UPLOAD_BYTES = int(os.getenv("RFHT_MAX_UPLOAD_BYTES", str(80 * 1024 * 1024)))
MAX_IMAGE_PIXELS = int(os.getenv("RFHT_MAX_IMAGE_PIXELS", "40000000"))
MAX_PHOTO_OUTPUT_PIXELS = int(os.getenv("RFHT_MAX_PHOTO_OUTPUT_PIXELS", "40000000"))
MAX_VIDEO_SECONDS = int(os.getenv("RFHT_MAX_VIDEO_SECONDS", "120"))
MAX_VIDEO_FRAMES = int(os.getenv("RFHT_MAX_VIDEO_FRAMES", "7200"))
INTERNAL_HEARTBEAT_SECONDS = int(os.getenv("VIDEO2X_HEARTBEAT_TTL", "60"))

app = FastAPI(title="RFHT Media Engine", version="1.0.0", docs_url=None, redoc_url=None)


@contextmanager
def db():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("""CREATE TABLE IF NOT EXISTS jobs (
            id TEXT PRIMARY KEY, kind TEXT NOT NULL, status TEXT NOT NULL,
            progress INTEGER NOT NULL DEFAULT 0, message TEXT NOT NULL DEFAULT '',
            input_path TEXT NOT NULL, output_path TEXT NOT NULL, input_name TEXT NOT NULL,
            output_name TEXT NOT NULL, options_json TEXT NOT NULL DEFAULT '{}',
            error TEXT NOT NULL DEFAULT '', created_at REAL NOT NULL, updated_at REAL NOT NULL
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS workers (
            name TEXT PRIMARY KEY, last_seen REAL NOT NULL, version TEXT NOT NULL DEFAULT '',
            active_job_id TEXT
        )""")
        worker_columns = {row["name"] for row in conn.execute("PRAGMA table_info(workers)").fetchall()}
        if "active_job_id" not in worker_columns:
            conn.execute("ALTER TABLE workers ADD COLUMN active_job_id TEXT")
        conn.execute("CREATE TABLE IF NOT EXISTS usage_events (id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT NOT NULL, kind TEXT NOT NULL, created_at REAL NOT NULL)")
        conn.commit()
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def record_usage(ip: str, kind: str, limit: int, global_limit: int | None = None) -> None:
    ip = ip[:64] if ip else "unknown"
    now = time.time()
    with db() as conn:
        conn.execute("DELETE FROM usage_events WHERE created_at < ?", (now - 3600,))
        count = conn.execute("SELECT COUNT(*) AS n FROM usage_events WHERE ip=? AND kind=? AND created_at >= ?", (ip, kind, now - 3600)).fetchone()["n"]
        if count >= limit:
            raise HTTPException(429, "Batas penggunaan per alamat jaringan tercapai. Coba lagi dalam satu jam.")
        if global_limit is not None:
            total = conn.execute("SELECT COUNT(*) AS n FROM usage_events WHERE kind=? AND created_at >= ?", (kind, now - 3600)).fetchone()["n"]
            if total >= global_limit:
                raise HTTPException(429, "Kuota global engine media per jam telah tercapai. Coba lagi nanti.")
        conn.execute("INSERT INTO usage_events(ip,kind,created_at) VALUES(?,?,?)", (ip, kind, now))


def require_token(authorization: str | None) -> None:
    if not API_TOKEN:
        raise HTTPException(503, "Media server belum dikonfigurasi: RFHT_MEDIA_API_TOKEN kosong.")
    supplied = authorization or ""
    expected = f"Bearer {API_TOKEN}"
    if not hmac.compare_digest(supplied, expected):
        raise HTTPException(401, "Unauthorized media engine request.")


def update_job(job_id: str, **values: Any) -> None:
    if not values:
        return
    allowed = {"status", "progress", "message", "error", "updated_at", "output_name"}
    if set(values) - allowed:
        raise ValueError("Invalid job update fields")
    values["updated_at"] = time.time()
    assignments = ",".join(f"{key} = ?" for key in values)
    with db() as conn:
        conn.execute(f"UPDATE jobs SET {assignments} WHERE id = ?", (*values.values(), job_id))
        conn.commit()


def job_record(job_id: str) -> sqlite3.Row | None:
    with db() as conn:
        return conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()


def safe_options(raw: str) -> dict[str, Any]:
    try:
        value = json.loads(raw or "{}")
    except json.JSONDecodeError as exc:
        raise HTTPException(400, "Opsi pemrosesan bukan JSON valid.") from exc
    if not isinstance(value, dict):
        raise HTTPException(400, "Opsi pemrosesan harus berupa objek.")
    return value


def probe_video(path: Path) -> tuple[float, int, int, float]:
    try:
        result = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate:format=duration", "-of", "json", str(path)],
            capture_output=True, text=True, timeout=20, check=True,
        )
        payload = json.loads(result.stdout)
        stream = payload["streams"][0]
        num, den = (stream.get("r_frame_rate") or "30/1").split("/", 1)
        fps = float(num) / max(1.0, float(den))
        duration = float(payload.get("format", {}).get("duration", 0) or 0)
        return fps, int(stream["width"]), int(stream["height"]), duration
    except Exception as exc:
        raise HTTPException(400, f"Metadata video tidak bisa dibaca: {exc}") from exc


def normalize_motion_project(raw: str) -> dict[str, Any]:
    if len(raw or "") > 80_000:
        raise HTTPException(413, "Storyboard terlalu besar. Maksimal 80 KB per proyek.")
    try:
        payload = json.loads(raw or "{}")
    except json.JSONDecodeError as exc:
        raise HTTPException(400, "Storyboard Motion bukan JSON yang valid.") from exc
    if not isinstance(payload, dict):
        raise HTTPException(400, "Data Motion harus berupa objek JSON.")

    resolution = str(payload.get("resolution", "1080p")).lower()
    resolution = {"hd": "720p", "full hd": "1080p", "2k": "1440p", "4k": "2160p"}.get(resolution, resolution)
    if resolution not in {"720p", "1080p", "1440p", "2160p"}:
        raise HTTPException(400, "Resolusi Motion harus HD, Full HD, 2K, atau 4K.")
    ratio = str(payload.get("ratio", "16:9"))
    if ratio not in {"16:9", "9:16", "1:1", "4:5"}:
        raise HTTPException(400, "Rasio video tidak didukung.")
    try:
        duration = int(payload.get("duration", 15))
        fps = int(payload.get("fps", 30))
    except (TypeError, ValueError) as exc:
        raise HTTPException(400, "Durasi atau FPS Motion tidak valid.") from exc
    duration_cap = {"720p": 60, "1080p": 60, "1440p": 45, "2160p": 30}[resolution]
    if duration < 5 or duration > duration_cap:
        raise HTTPException(400, f"Durasi maksimal untuk {resolution.upper()} adalah {duration_cap} detik.")
    fps = 24 if resolution == "2160p" else fps
    if fps not in {24, 30}:
        raise HTTPException(400, "FPS yang didukung adalah 24 atau 30.")

    # Long-edge presets are bounded by the 4K UHD pixel budget.
    long_edge = {"720p": 1280, "1080p": 1920, "1440p": 2560, "2160p": 3840}[resolution]
    if ratio == "16:9":
        width, height = long_edge, round(long_edge * 9 / 16)
    elif ratio == "9:16":
        width, height = round(long_edge * 9 / 16), long_edge
    elif ratio == "4:5":
        width, height = round(long_edge * 4 / 5), long_edge
    else:
        width = height = long_edge
    pixel_scale = min(1.0, (8_294_400 / max(1, width * height)) ** 0.5, 3840 / max(width, height))
    # Floor to even dimensions so chroma-subsampled H.264 output never exceeds
    # the UHD pixel budget due to rounding upward.
    width = max(320, int((width * pixel_scale) // 2) * 2)
    height = max(320, int((height * pixel_scale) // 2) * 2)
    while width * height > 8_294_400 or max(width, height) > 3840:
        width = max(320, ((width - 2) // 2) * 2)
        height = max(320, ((height - 2) // 2) * 2)
    if width * height > 8_294_400 or max(width, height) > 3840:
        raise HTTPException(400, "Resolusi melebihi batas render server 4K UHD.")

    scenes = payload.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        raise HTTPException(400, "Storyboard belum memiliki scene. Generate atau isi storyboard terlebih dahulu.")
    scenes = scenes[:12]
    normalized_scenes: list[dict[str, Any]] = []
    for scene in scenes:
        if not isinstance(scene, dict):
            continue
        duration_value = scene.get("duration", 1)
        try:
            scene_duration = max(0.5, min(float(duration), float(duration_value)))
        except (TypeError, ValueError):
            scene_duration = 1.0
        color = str(scene.get("color", "#9b83ff"))
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
            color = "#9b83ff"
        shape = str(scene.get("shape", "torus"))
        if shape not in {"cube", "sphere", "torus", "knot"}:
            shape = "torus"
        normalized_scenes.append({
            "duration": scene_duration,
            "headline": str(scene.get("headline") or scene.get("visual") or scene.get("title") or "").strip()[:100],
            "label": str(scene.get("label") or scene.get("camera") or scene.get("transition") or "").strip()[:32],
            "visual": str(scene.get("visual", "")).strip()[:220],
            "action": str(scene.get("action", "")).strip()[:220],
            "camera": str(scene.get("camera", "")).strip()[:80],
            "transition": str(scene.get("transition", "")).strip()[:80],
            "narration": str(scene.get("narration", "")).strip()[:300],
            "layout": str(scene.get("layout", "")).strip() if str(scene.get("layout", "")) in {"hero", "split", "editorial", "kinetic", "quote", "closing"} else "",
            "shape": shape,
            "color": color,
        })
    if not normalized_scenes:
        raise HTTPException(400, "Tidak ada scene storyboard yang dapat dirender.")

    styles = {"Modern manga", "Cinematic 2D", "Stylized 3D", "Soft minimal", "Neon cyberpunk", "Photoreal-inspired 3D"}
    style = str(payload.get("style", "Cinematic 2D"))
    if style not in styles:
        style = "Cinematic 2D"
    return {
        "title": str(payload.get("title") or "RFHT Motion").strip()[:90] or "RFHT Motion",
        "titleText": str(payload.get("titleText") or payload.get("title") or "RFHT Motion").strip()[:90] or "RFHT Motion",
        "narrative": str(payload.get("narrative", "")).strip()[:2000],
        "style": style,
        "mood": str(payload.get("mood", "")).strip()[:80],
        "width": width,
        "height": height,
        "fps": fps,
        "durationInFrames": duration * fps,
        "scenes": normalized_scenes,
        "resolution_label": resolution,
        "ratio": ratio,
        "duration_seconds": duration,
    }


async def run_remotion_render(job_id: str, project: dict[str, Any]) -> None:
    row = job_record(job_id)
    if not row or row["status"] == "cancelled":
        return
    update_job(job_id, status="running", progress=1, message="Menghubungkan antrean Remotion…")
    headers = {"Authorization": f"Bearer {API_TOKEN}"}
    timeout = httpx.Timeout(45.0, connect=8.0)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            try:
                start = await client.post(f"{REMOTION_API_URL}/internal/renders", headers=headers, json={"job_id": job_id, "project": project})
            except Exception as exc:
                raise RuntimeError(f"Remotion renderer tidak dapat dijangkau: {exc}") from exc
            if start.status_code >= 400:
                detail = ""
                try:
                    detail = str(start.json().get("error", ""))
                except Exception:
                    detail = start.text[:500]
                raise RuntimeError(detail or f"Remotion menolak render · HTTP {start.status_code}")
            deadline = time.monotonic() + 3600
            while time.monotonic() < deadline:
                current = job_record(job_id)
                if not current or current["status"] == "cancelled":
                    try:
                        await client.post(f"{REMOTION_API_URL}/internal/renders/{job_id}/cancel", headers=headers)
                    except Exception:
                        pass
                    return
                state_response = await client.get(f"{REMOTION_API_URL}/internal/renders/{job_id}", headers=headers)
                if state_response.status_code == 404:
                    raise RuntimeError("Status render Remotion hilang. Periksa apakah renderer melakukan restart.")
                if state_response.status_code >= 400:
                    raise RuntimeError(f"Gagal membaca status Remotion · HTTP {state_response.status_code}")
                state = state_response.json()
                status_value = str(state.get("status", "running"))
                progress = max(1, min(99, int(state.get("progress", 0) or 0)))
                update_job(job_id, progress=progress, message=str(state.get("message") or "Remotion sedang merender…")[:240])
                if status_value == "succeeded":
                    output_path = Path(current["output_path"])
                    if not output_path.is_file() or output_path.stat().st_size < 1024:
                        raise RuntimeError("Renderer menyatakan selesai tetapi file MP4 tidak ditemukan atau kosong.")
                    update_job(job_id, status="succeeded", progress=100, message="Render Remotion selesai · MP4 siap diunduh.")
                    return
                if status_value in {"failed", "cancelled"}:
                    if status_value == "cancelled":
                        update_job(job_id, status="cancelled", progress=0, message="Render dibatalkan.")
                        return
                    raise RuntimeError(str(state.get("error") or "Remotion render gagal.")[:1800])
                await asyncio.sleep(2)
        raise RuntimeError("Render melewati batas 60 menit. Periksa kapasitas server lalu submit ulang.")
    except Exception as exc:
        current = job_record(job_id)
        if current and current["status"] != "cancelled":
            update_job(job_id, status="failed", progress=0, error=str(exc)[:1800], message="Remotion render gagal.")


def public_job(row: sqlite3.Row) -> dict[str, Any]:
    output = Path(row["output_path"])
    result_ready = row["status"] == "succeeded" and output.is_file()
    result_bytes = output.stat().st_size if result_ready else 0
    return {
        "id": row["id"], "kind": row["kind"], "status": row["status"],
        "progress": row["progress"], "message": row["message"], "error": row["error"],
        "created_at": row["created_at"], "updated_at": row["updated_at"],
        "result_ready": result_ready, "result_bytes": result_bytes,
        "result_name": row["output_name"] if result_ready else None,
    }


_cleanup_task: asyncio.Task | None = None
BG_PROCESS_LOCK = asyncio.Lock()
VOICEBOX_PROCESS_LOCK = asyncio.Lock()


async def cleanup_loop() -> None:
    retention_hours = max(1, int(os.getenv("RFHT_JOB_RETENTION_HOURS", "24")))
    while True:
        cutoff = time.time() - retention_hours * 3600
        try:
            with db() as conn:
                rows = conn.execute("SELECT id FROM jobs WHERE updated_at < ?", (cutoff,)).fetchall()
                for row in rows:
                    shutil.rmtree(JOBS_DIR / row["id"], ignore_errors=True)
                conn.execute("DELETE FROM jobs WHERE updated_at < ?", (cutoff,))
                conn.commit()
        except Exception:
            pass
        await asyncio.sleep(3600)


@app.on_event("startup")
async def startup() -> None:
    global _cleanup_task
    JOBS_DIR.mkdir(parents=True, exist_ok=True)
    with db() as conn:
        conn.execute("UPDATE jobs SET status='failed', error='Media server restarted during processing. Please submit again.', updated_at=? WHERE status='running'", (time.time(),))
        conn.commit()
    _cleanup_task = asyncio.create_task(cleanup_loop())


@app.on_event("shutdown")
async def shutdown() -> None:
    if _cleanup_task:
        _cleanup_task.cancel()
        try:
            await _cleanup_task
        except asyncio.CancelledError:
            pass


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "rfht-media-engine"}


@app.get("/api/v1/status")
async def status(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    require_token(authorization)
    with db() as conn:
        counts = {row["status"]: row["n"] for row in conn.execute("SELECT status, COUNT(*) AS n FROM jobs GROUP BY status")}
        worker = conn.execute("SELECT last_seen, version FROM workers WHERE name='video2x' ").fetchone()
    video2x_online = bool(worker and time.time() - worker["last_seen"] <= INTERNAL_HEARTBEAT_SECONDS)
    voicebox_online = False
    remotion_status: dict[str, Any] = {"online": False, "ready": False}
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            r = await client.get(f"{VOICEBOX_URL}/health")
            voicebox_online = r.status_code < 500
    except Exception:
        pass
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            r = await client.get(f"{REMOTION_API_URL}/health")
            if r.status_code < 500:
                remotion_status = r.json()
                remotion_status["online"] = True
                remotion_status["ready"] = bool(remotion_status.get("ready"))
    except Exception:
        pass
    return {
        "available": True,
        "engines": {
            "background_remove_image": True,
            "background_remove_video": True,
            "video_upscale": video2x_online,
            "voicebox_tts": voicebox_online,
            "photo_upscale": True,
            "remotion_motion": bool(remotion_status.get("ready")),
        },
        "remotion": remotion_status,
        "video2x_worker": {"online": video2x_online, "last_seen": worker["last_seen"] if worker else None, "version": worker["version"] if worker else None},
        "voicebox": {"online": voicebox_online, "model": VOICEBOX_MODEL},
        "queue": counts,
        "limits": {"upload_bytes": MAX_UPLOAD_BYTES, "video_seconds": MAX_VIDEO_SECONDS, "motion_audio_bytes": MAX_MOTION_AUDIO_BYTES},
    }


@app.post("/api/v1/jobs")
async def create_job(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    kind: str = Form(...),
    options: str = Form("{}"),
    authorization: str | None = Header(default=None),
    client_ip: str | None = Header(default=None, alias="X-RFHT-Client-IP"),
) -> dict[str, Any]:
    require_token(authorization)
    if kind not in {"remove-image", "remove-video", "upscale-image", "upscale-video"}:
        raise HTTPException(400, "Jenis job tidak didukung.")
    record_usage(client_ip or "unknown", "media-job", int(os.getenv("RFHT_JOBS_PER_IP_PER_HOUR", "5")))
    opts = safe_options(options)
    original_name = Path(file.filename or "upload.bin").name[:180]
    suffix = Path(original_name).suffix.lower()
    allowed = {"remove-image": {".png", ".jpg", ".jpeg", ".webp", ".heic", 
