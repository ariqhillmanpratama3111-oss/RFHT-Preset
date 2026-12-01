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
    allowed = {"remove-image": {".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif"}, "upscale-image": {".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif"}, "remove-video": {".mp4", ".mov", ".webm", ".mkv", ".gif"}, "upscale-video": {".mp4", ".mov", ".webm", ".mkv", ".avi"}}
    if suffix not in allowed[kind]:
        raise HTTPException(415, "Ekstensi file tidak didukung untuk engine ini.")
    if kind == "upscale-image":
        try:
            scale = max(1.0, min(4.0, float(opts.get("scale", 2))))
            sharp = max(0, min(100, int(opts.get("sharp", 35))))
        except (TypeError, ValueError):
            raise HTTPException(400, "Pengaturan upscale foto tidak valid.")
        opts.update({"scale": scale, "sharp": sharp})
    if kind == "upscale-video":
        with db() as conn:
            worker = conn.execute("SELECT last_seen FROM workers WHERE name='video2x'").fetchone()
        if not worker or time.time() - worker["last_seen"] > INTERNAL_HEARTBEAT_SECONDS:
            raise HTTPException(503, "Video2X GPU worker belum online. Server perlu GPU Vulkan dan service video2x-worker.")
        try:
            width, height = int(opts.get("width", 0)), int(opts.get("height", 0))
        except (TypeError, ValueError):
            raise HTTPException(400, "Resolusi output Video2X tidak valid.")
        if width < 320 or height < 320 or width > 3840 or height > 3840 or width * height > 3840 * 2160:
            raise HTTPException(400, "Resolusi output harus berada dalam batas maksimal 4K.")
        model = str(opts.get("model", "realesrgan-plus"))
        if model not in {"realesr-animevideov3", "realesrgan-plus-anime", "realesrgan-plus", "realesr-generalv3"}:
            raise HTTPException(400, "Model Video2X tidak dikenal.")
        opts.update({"width": width, "height": height, "model": model})
    with db() as conn:
        active = conn.execute("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('queued','running')").fetchone()["n"]
    if active >= int(os.getenv("RFHT_MAX_ACTIVE_JOBS", "2")):
        raise HTTPException(429, "Antrean media sedang penuh. Coba lagi setelah ada job selesai.")
    job_id = uuid.uuid4().hex
    job_dir = (JOBS_DIR / job_id).resolve()
    job_dir.mkdir(parents=True, exist_ok=False)
    input_path = job_dir / f"input{suffix}"
    output_suffix = ".png" if kind in {"remove-image", "upscale-image"} else (".webm" if kind == "remove-video" else ".mp4")
    output_path = job_dir / f"output{output_suffix}"
    total = 0
    try:
        with input_path.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_UPLOAD_BYTES:
                    raise HTTPException(413, f"File melebihi batas {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")
                out.write(chunk)
    except Exception:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise
    finally:
        await file.close()
    if total == 0:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise HTTPException(400, "File kosong.")
    if kind in {"remove-video", "upscale-video"}:
        fps, width, height, duration = probe_video(input_path)
        if duration <= 0 or duration > MAX_VIDEO_SECONDS:
            shutil.rmtree(job_dir, ignore_errors=True)
            raise HTTPException(413, f"Durasi video harus 1–{MAX_VIDEO_SECONDS} detik.")
        if width * height > 3840 * 2160:
            shutil.rmtree(job_dir, ignore_errors=True)
            raise HTTPException(413, "Resolusi sumber melebihi 4K.")
        if kind == "remove-video" and opts.get("mode", "human") not in {"human", "general"}:
            shutil.rmtree(job_dir, ignore_errors=True)
            raise HTTPException(400, "Mode background video tidak valid.")
        opts.update({"fps": fps, "source_width": width, "source_height": height, "duration": duration})
    now = time.time()
    output_name = f"rfht-{kind}-{job_id[:8]}{output_suffix}"
    with db() as conn:
        conn.execute("INSERT INTO jobs (id,kind,status,progress,message,input_path,output_path,input_name,output_name,options_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", (job_id,kind,"queued",0,"Menunggu engine server…",str(input_path),str(output_path),original_name,output_name,json.dumps(opts),now,now))
        conn.commit()
    if kind in {"remove-image", "remove-video", "upscale-image"}:
        background_tasks.add_task(run_background_remover, job_id)
    return {"id": job_id, "kind": kind, "status": "queued", "message": "Job masuk antrean server."}


@app.post("/api/v1/motion/renders")
async def create_motion_render(
    background_tasks: BackgroundTasks,
    project: str = Form(...),
    audio: UploadFile | None = File(default=None),
    authorization: str | None = Header(default=None),
    client_ip: str | None = Header(default=None, alias="X-RFHT-Client-IP"),
) -> dict[str, Any]:
    require_token(authorization)
    normalized = normalize_motion_project(project)
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            engine = await client.get(f"{REMOTION_API_URL}/health")
        if engine.status_code >= 500 or not bool(engine.json().get("ready")):
            raise HTTPException(503, "Remotion renderer belum siap. Pastikan service remotion-renderer online dan selesai membangun bundle.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(503, f"Remotion renderer tidak dapat dijangkau: {exc}") from exc
    record_usage(
        client_ip or "unknown", "remotion-motion",
        int(os.getenv("RFHT_MOTION_PER_IP_PER_HOUR", "3")),
        int(os.getenv("RFHT_MOTION_GLOBAL_PER_HOUR", "12")),
    )
    with db() as conn:
        active = conn.execute("SELECT COUNT(*) AS n FROM jobs WHERE kind='motion-render' AND status IN ('queued','running')").fetchone()["n"]
    if active >= int(os.getenv("RFHT_REMOTION_MAX_ACTIVE_JOBS", "3")):
        raise HTTPException(429, "Antrean Motion server penuh. Tunggu render sebelumnya selesai.")

    job_id = uuid.uuid4().hex
    job_dir = (JOBS_DIR / job_id).resolve()
    job_dir.mkdir(parents=True, exist_ok=False)
    project_path = job_dir / "project.json"
    output_path = job_dir / "output.mp4"
    audio_name = ""
    try:
        if audio is not None:
            original = Path(audio.filename or "voiceover.bin").name
            suffix = Path(original).suffix.lower()
            mime = (audio.content_type or "").split(";", 1)[0].lower()
            mime_suffix = {"audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/mp4": ".m4a", "audio/aac": ".aac", "audio/ogg": ".ogg", "audio/webm": ".webm"}
            if suffix not in {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".webm"}:
                suffix = mime_suffix.get(mime, "")
            if not suffix:
                raise HTTPException(415, "Format audio harus MP3, WAV, M4A, AAC, OGG, atau WebM.")
            audio_path = job_dir / f"audio{suffix}"
            total_audio = 0
            with audio_path.open("wb") as handle:
                while True:
                    chunk = await audio.read(1024 * 1024)
                    if not chunk:
                        break
                    total_audio += len(chunk)
                    if total_audio > MAX_MOTION_AUDIO_BYTES:
                        raise HTTPException(413, f"Audio voice-over melebihi batas {MAX_MOTION_AUDIO_BYTES // (1024 * 1024)} MB.")
                    handle.write(chunk)
            if total_audio == 0:
                raise HTTPException(400, "Audio voice-over kosong.")
            audio_name = original[:180]
        project_path.write_text(json.dumps(normalized, ensure_ascii=False), encoding="utf-8")
    except Exception:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise
    finally:
        if audio is not None:
            await audio.close()

    now = time.time()
    output_name = f"rfht-motion-{job_id[:8]}.mp4"
    with db() as conn:
        conn.execute(
            "INSERT INTO jobs (id,kind,status,progress,message,input_path,output_path,input_name,output_name,options_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (job_id, "motion-render", "queued", 0, "Menunggu antrean Remotion…", str(project_path), str(output_path), normalized["title"][:180], output_name, json.dumps({"audio": bool(audio_name), "resolution": normalized["resolution_label"], "ratio": normalized["ratio"], "duration": normalized["duration_seconds"], "fps": normalized["fps"], "width": normalized["width"], "height": normalized["height"]}), now, now),
        )
        conn.commit()
    background_tasks.add_task(run_remotion_render, job_id, normalized)
    return {"id": job_id, "kind": "motion-render", "status": "queued", "message": "Motion masuk antrean Remotion server."}


@app.post("/api/v1/motion/renders/{job_id}/cancel")
async def cancel_motion_render(job_id: str, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    require_token(authorization)
    if not (len(job_id) == 32 and all(ch in "0123456789abcdef" for ch in job_id)):
        raise HTTPException(400, "ID job tidak valid.")
    row = job_record(job_id)
    if not row or row["kind"] != "motion-render":
        raise HTTPException(404, "Job Motion tidak ditemukan.")
    if row["status"] in {"succeeded", "failed", "cancelled"}:
        return {"id": job_id, "status": row["status"], "message": "Job sudah berhenti."}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(8.0, connect=3.0)) as client:
            await client.post(f"{REMOTION_API_URL}/internal/renders/{job_id}/cancel", headers={"Authorization": f"Bearer {API_TOKEN}"})
    except Exception:
        pass
    update_job(job_id, status="cancelled", progress=0, message="Render dibatalkan pengguna.", error="")
    return {"id": job_id, "status": "cancelled", "message": "Permintaan pembatalan dikirim."}


async def run_background_remover(job_id: str) -> None:
    # U²-Net/PyTorch can be memory-heavy on CPU servers. Serialize model work
    # so simultaneous uploads do not multiply peak RAM consumption.
    async with BG_PROCESS_LOCK:
        await _run_background_remover_locked(job_id)


def upscale_photo_server(input_path: Path, output_path: Path, scale: float, sharpness: int) -> tuple[int, int]:
    from PIL import Image, ImageFilter, ImageOps
    try:
        import pillow_heif
        pillow_heif.register_heif_opener()
    except ImportError:
        pass

    with Image.open(input_path) as opened:
        image = ImageOps.exif_transpose(opened)
        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise ValueError(f"Foto sumber melebihi {MAX_IMAGE_PIXELS // 1_000_000} megapiksel.")
        has_alpha = "A" in image.getbands() or "transparency" in image.info
        image = image.convert("RGBA" if has_alpha else "RGB")
        target_w = max(2, round(image.width * scale))
        target_h = max(2, round(image.height * scale))
        max_factor = min(1.0, (MAX_PHOTO_OUTPUT_PIXELS / max(1, target_w * target_h)) ** 0.5, 8000 / max(target_w, target_h))
        target_w = max(2, int(target_w * max_factor))
        target_h = max(2, int(target_h * max_factor))
        # Port the supplied MatzPastiHd photo path: incremental 1.5x
        # resampling to reduce a single large interpolation jump.
        current = image
        while current.width < target_w or current.height < target_h:
            next_w = min(target_w, max(current.width + 1, round(current.width * 1.5)))
            next_h = min(target_h, max(current.height + 1, round(current.height * 1.5)))
            current = current.resize((next_w, next_h), Image.Resampling.LANCZOS)
        if current.size != (target_w, target_h):
            current = current.resize((target_w, target_h), Image.Resampling.LANCZOS)
        if sharpness > 0 and target_w * target_h <= 20_000_000:
            # A restrained unsharp mask; avoids aggressive halos around text/edges.
            current = current.filter(ImageFilter.UnsharpMask(radius=1.35, percent=80 + int(sharpness * 1.25), threshold=3))
        current.save(output_path, format="PNG", optimize=True)
        return target_w, target_h


async def _run_background_remover_locked(job_id: str) -> None:
    row = job_record(job_id)
    if not row:
        return
    update_job(job_id, status="running", progress=5, message="Memuat BackgroundRemover dan model…")
    try:
        options = json.loads(row["options_json"])
        input_path, output_path = Path(row["input_path"]), Path(row["output_path"])
        if row["kind"] == "upscale-image":
            options = json.loads(row["options_json"])
            update_job(job_id, progress=20, message="Membesarkan foto bertahap 1,5× di media server…")
            width, height = await asyncio.to_thread(
                upscale_photo_server, input_path, output_path,
                float(options.get("scale", 2)), int(options.get("sharp", 35)),
            )
            update_job(job_id, progress=95, message=f"Menajamkan foto dan menyimpan PNG {width} × {height}…")
        elif row["kind"] == "remove-image":
            from backgroundremover.bg import remove
            model = options.get("model", "u2net")
            if model not in {"u2net", "u2netp", "u2net_human_seg"}:
                model = "u2net"
            update_job(job_id, progress=25, message=f"Segmentasi foto dengan {model} + alpha matting…")
            data = input_path.read_bytes()
            from PIL import Image
            import io
            with Image.open(io.BytesIO(data)) as image:
                if image.width * image.height > MAX_IMAGE_PIXELS:
                    raise ValueError(f"Foto melebihi batas {MAX_IMAGE_PIXELS // 1_000_000} megapiksel.")
            result = await asyncio.to_thread(remove, data, model_name=model, alpha_matting=bool(options.get("alpha_matting", True)), alpha_matting_foreground_threshold=options.get("foreground_threshold", 240), alpha_matting_background_threshold=options.get("background_threshold", 10), alpha_matting_erode_structure_size=options.get("erode_size", 8), alpha_matting_base_size=options.get("base_size", 1200))
            output_path.write_bytes(bytes(result))
        else:
            opts_model = options.get("mode", "human")
            model = "u2net_human_seg" if opts_model == "human" else "u2net"
            frame_limit = min(MAX_VIDEO_FRAMES, max(1, int(options.get("frame_limit", MAX_VIDEO_FRAMES))))
            fps = float(options.get("fps", 30))
            command = [
                "backgroundremover", "-i", str(input_path), "-m", model,
                "-fr", "-1", "-fl", str(frame_limit),
                "-gb", "1", "-wn", "1", "-tv", "--alpha-codec", "libvpx-vp9",
                "--alpha-pix-fmt", "yuva420p", "-o", str(output_path),
            ]
            update_job(job_id, progress=10, message=f"Memproses frame video dengan {model}. Audio akan dipertahankan jika pipeline sumber mendukungnya.")
            result = await asyncio.to_thread(subprocess.run, command, capture_output=True, text=True, timeout=3600, check=False)
            if result.returncode != 0:
                raise RuntimeError((result.stderr or result.stdout or "BackgroundRemover gagal memproses video.")[-1200:])
        if not output_path.is_file() or output_path.stat().st_size < 100:
            raise RuntimeError("Engine selesai tetapi file output tidak ditemukan atau kosong.")
        update_job(job_id, status="succeeded", progress=100, message="Pemrosesan selesai.")
    except Exception as exc:
        update_job(job_id, status="failed", progress=0, error=str(exc)[:1800], message="Pemrosesan gagal.")


@app.get("/api/v1/jobs/{job_id}")
async def get_job(job_id: str, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    require_token(authorization)
    if not (len(job_id) == 32 and all(ch in "0123456789abcdef" for ch in job_id)):
        raise HTTPException(400, "ID job tidak valid.")
    row = job_record(job_id)
    if not row:
        raise HTTPException(404, "Job tidak ditemukan.")
    return public_job(row)


@app.get("/api/v1/jobs/{job_id}/result")
async def get_result(job_id: str, authorization: str | None = Header(default=None)) -> FileResponse:
    require_token(authorization)
    if not (len(job_id) == 32 and all(ch in "0123456789abcdef" for ch in job_id)):
        raise HTTPException(400, "ID job tidak valid.")
    row = job_record(job_id)
    if not row:
        raise HTTPException(404, "Job tidak ditemukan.")
    if row["status"] != "succeeded":
        raise HTTPException(409, "Hasil belum siap.")
    path = Path(row["output_path"]).resolve()
    if JOBS_DIR not in path.parents or not path.is_file():
        raise HTTPException(404, "File hasil tidak tersedia.")
    media_type = "image/png" if path.suffix == ".png" else ("video/webm" if path.suffix == ".webm" else "video/mp4")
    return FileResponse(path, media_type=media_type, filename=row["output_name"], headers={"Cache-Control": "private, no-store"})


def stream_file_range(path: Path, start: int, end: int, chunk_size: int = 1024 * 1024):
    with path.open("rb") as handle:
        handle.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            chunk = handle.read(min(chunk_size, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


@app.get("/api/v1/motion/renders/{job_id}/preview")
async def preview_motion_render(
    job_id: str,
    request: Request,
    authorization: str | None = Header(default=None),
) -> Response:
    require_token(authorization)
    if not (len(job_id) == 32 and all(ch in "0123456789abcdef" for ch in job_id)):
        raise HTTPException(400, "ID job tidak valid.")
    row = job_record(job_id)
    if not row or row["kind"] != "motion-render":
        raise HTTPException(404, "Hasil Motion tidak ditemukan.")
    if row["status"] != "succeeded":
        raise HTTPException(409, "Hasil MP4 belum siap.")
    path = Path(row["output_path"]).resolve()
    if JOBS_DIR not in path.parents or not path.is_file():
        raise HTTPException(404, "File MP4 tidak tersedia.")
    size = path.stat().st_size
    headers = {"Accept-Ranges": "bytes", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
    range_header = request.headers.get("range")
    if not range_header:
        headers["Content-Length"] = str(size)
        return StreamingResponse(stream_file_range(path, 0, max(0, size - 1)), media_type="video/mp4", headers=headers)
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", range_header.strip())
    if not match or (not match.group(1) and not match.group(2)):
        return Response(status_code=416, headers={**headers, "Content-Range": f"bytes */{size}"})
    if match.group(1):
        start = int(match.group(1))
        end = int(match.group(2)) if match.group(2) else size - 1
    else:
        suffix_length = int(match.group(2))
        start = max(0, size - suffix_length)
        end = size - 1
    if start >= size or end < start:
        return Response(status_code=416, headers={**headers, "Content-Range": f"bytes */{size}"})
    end = min(end, size - 1)
    headers.update({"Content-Range": f"bytes {start}-{end}/{size}", "Content-Length": str(end - start + 1)})
    return StreamingResponse(stream_file_range(path, start, end), status_code=206, media_type="video/mp4", headers=headers)


@app.post("/api/v1/tts")
async def voicebox_tts(payload: dict[str, Any], authorization: str | None = Header(default=None), client_ip: str | None = Header(default=None, alias="X-RFHT-Client-IP")) -> Response:
    require_token(authorization)
    text = str(payload.get("text", "")).strip()
    if not text or len(text) > 2000:
        raise HTTPException(400, "Teks TTS harus berisi 1–2.000 karakter.")
    profile = str(payload.get("profile", "narrator"))
    if profile not in {"news", "narrator", "promo"}:
        raise HTTPException(400, "Preset Voicebox tidak dikenal.")
    if VOICEBOX_PROCESS_LOCK.locked():
        raise HTTPException(429, "Voicebox sedang membuat audio lain. Coba lagi sebentar.")
    record_usage(
        client_ip or "unknown", "voicebox-tts",
        int(os.getenv("RFHT_TTS_PER_IP_PER_HOUR", "15")),
        int(os.getenv("RFHT_TTS_GLOBAL_PER_HOUR", "60")),
    )
    try:
        speed = max(0.7, min(1.3, float(payload.get("speed", 1.0))))
    except (TypeError, ValueError):
        raise HTTPException(400, "Kecepatan TTS tidak valid.")
    instructions = {
        "news": "Speak Indonesian clearly as a professional news presenter. Keep diction precise, confident, and measured.",
        "narrator": "Speak Indonesian as a calm, warm narrator. Keep a natural pace and smooth phrasing.",
        "promo": "Speak Indonesian in an upbeat promotional delivery. Be energetic but clear and not rushed.",
    }[profile]
    body: dict[str, Any] = {
        # Public callers cannot choose a model or cloned voice. The server owner
        # configures the engine and approved default voice in the private service.
        "model": VOICEBOX_MODEL,
        "input": text,
        "response_format": "mp3",
        "speed": speed,
        "instructions": instructions,
    }
    if VOICEBOX_VOICE:
        body["voice"] = VOICEBOX_VOICE
    try:
        async with VOICEBOX_PROCESS_LOCK:
            async with httpx.AsyncClient(timeout=httpx.Timeout(240.0, connect=8.0)) as client:
                upstream = await client.post(f"{VOICEBOX_URL}/v1/audio/speech", json=body)
    except Exception as exc:
        raise HTTPException(503, f"Voicebox tidak dapat dijangkau: {exc}") from exc
    if upstream.status_code >= 400:
        detail = upstream.text[:1200]
        raise HTTPException(upstream.status_code if upstream.status_code < 500 else 502, f"Voicebox TTS gagal: {detail}")
    content_type = upstream.headers.get("content-type", "audio/mpeg")
    if not content_type.startswith("audio/") or not upstream.content:
        raise HTTPException(502, "Voicebox tidak mengembalikan file audio.")
    return Response(upstream.content, media_type=content_type, headers={"Content-Disposition": "attachment; filename=rfht-voicebox.mp3", "Cache-Control": "no-store"})


@app.post("/internal/heartbeat")
async def worker_heartbeat(payload: dict[str, Any], authorization: str | None = Header(default=None)) -> dict[str, Any]:
    require_token(authorization)
    version = str(payload.get("version", "unknown"))[:80]
    now = time.time()
    job_id = str(payload.get("job_id", "")).strip() or None
    startup = bool(payload.get("startup", False))
    with db() as conn:
        previous = conn.execute("SELECT last_seen,active_job_id FROM workers WHERE name='video2x'").fetchone()
        if previous and previous["active_job_id"] and (startup or now - previous["last_seen"] > INTERNAL_HEARTBEAT_SECONDS):
            conn.execute(
                "UPDATE jobs SET status='failed',progress=0,message='Video2X worker restarted during rendering.',error='GPU worker restarted or lost its heartbeat. Submit the video again.',updated_at=? WHERE id=? AND status='running'",
                (now, previous["active_job_id"]),
            )
        conn.execute(
            "INSERT INTO workers(name,last_seen,version,active_job_id) VALUES('video2x',?,?,?) "
            "ON CONFLICT(name) DO UPDATE SET last_seen=excluded.last_seen,version=excluded.version,active_job_id=excluded.active_job_id",
            (now, version, job_id),
        )
        conn.commit()
    return {"ok": True}


@app.post("/internal/claim")
async def claim_video2x(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    require_token(authorization)
    with db() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM jobs WHERE kind='upscale-video' AND status='queued' ORDER BY created_at LIMIT 1").fetchone()
        if not row:
            conn.commit()
            return {"job": None}
        conn.execute("UPDATE jobs SET status='running', progress=3, message='Video2X sedang menjalankan model AI…', updated_at=? WHERE id=?", (time.time(), row["id"]))
        conn.commit()
    opts = json.loads(row["options_json"])
    return {"job": {"id": row["id"], "input_path": row["input_path"], "output_path": row["output_path"], "width": int(opts["width"]), "height": int(opts["height"]), "model": opts.get("model", "realesrgan-plus")}}


@app.post("/internal/jobs/{job_id}/progress")
async def video2x_progress(job_id: str, payload: dict[str, Any], authorization: str | None = Header(default=None)) -> dict[str, Any]:
    require_token(authorization)
    progress = max(3, min(99, int(payload.get("progress", 10))))
    message = str(payload.get("message", "Video2X processing…"))[:180]
    update_job(job_id, progress=progress, message=message)
    return {"ok": True}


@app.post("/internal/jobs/{job_id}/complete")
async def video2x_complete(job_id: str, payload: dict[str, Any], authorization: str | None = Header(default=None)) -> dict[str, Any]:
    require_token(authorization)
    row = job_record(job_id)
    if not row or row["kind"] != "upscale-video":
        raise HTTPException(404, "Upscale job tidak ditemukan.")
    output = Path(row["output_path"]).resolve()
    success = bool(payload.get("success")) and JOBS_DIR in output.parents and output.is_file() and output.stat().st_size > 100
    with db() as conn:
        conn.execute("UPDATE workers SET active_job_id=NULL,last_seen=? WHERE name='video2x'", (time.time(),))
        conn.commit()
    if success:
        update_job(job_id, status="succeeded", progress=100, message="AI video upscale selesai.")
        return {"ok": True, "status": "succeeded"}
    error = str(payload.get("error", "Video2X worker gagal memproses video."))[:1800]
    update_job(job_id, status="failed", progress=0, error=error, message="AI video upscale gagal.")
    return {"ok": True, "status": "failed"}
