import json
import uuid
import aiosqlite
from app.config import settings


async def init_db() -> None:
    async with aiosqlite.connect(settings.db_path) as db:
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS geocode_cache (
                query_norm TEXT PRIMARY KEY,
                display_name TEXT NOT NULL,
                lat REAL NOT NULL,
                lon REAL NOT NULL,
                country TEXT,
                bbox_json TEXT,
                boundary_geojson TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS cities (
                city_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                display_name TEXT NOT NULL,
                lat REAL NOT NULL,
                lon REAL NOT NULL,
                radius_km REAL NOT NULL,
                status TEXT NOT NULL,
                progress INTEGER NOT NULL DEFAULT 0,
                stage TEXT NOT NULL DEFAULT 'queued',
                message TEXT NOT NULL DEFAULT '',
                stats_json TEXT DEFAULT '{}',
                warnings_json TEXT DEFAULT '[]',
                error_message TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS simulations (
                sim_id TEXT PRIMARY KEY,
                city_id TEXT NOT NULL,
                sim_type TEXT NOT NULL,
                label TEXT NOT NULL,
                params_json TEXT NOT NULL,
                metrics_json TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        await db.commit()


async def get_city(city_id: str) -> dict | None:
    async with aiosqlite.connect(settings.db_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM cities WHERE city_id = ?", (city_id,)) as cur:
            row = await cur.fetchone()
            if not row:
                return None
            data = dict(row)
            data["stats"] = json.loads(data.pop("stats_json") or "{}")
            data["warnings"] = json.loads(data.pop("warnings_json") or "[]")
            return data


async def list_cities() -> list[dict]:
    async with aiosqlite.connect(settings.db_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT * FROM cities WHERE status = 'ready' ORDER BY updated_at DESC"
        ) as cur:
            rows = await cur.fetchall()
            out = []
            for row in rows:
                item = dict(row)
                item["stats"] = json.loads(item.pop("stats_json") or "{}")
                item["warnings"] = json.loads(item.pop("warnings_json") or "[]")
                out.append(item)
            return out


async def upsert_city(
    city_id: str,
    name: str,
    display_name: str,
    lat: float,
    lon: float,
    radius_km: float,
    status: str,
    progress: int,
    stage: str,
    message: str,
    stats: dict | None = None,
    warnings: list[str] | None = None,
    error_message: str | None = None,
) -> None:
    async with aiosqlite.connect(settings.db_path) as db:
        await db.execute(
            """
            INSERT INTO cities (
                city_id, name, display_name, lat, lon, radius_km,
                status, progress, stage, message, stats_json, warnings_json, error_message
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(city_id) DO UPDATE SET
                status = excluded.status,
                progress = excluded.progress,
                stage = excluded.stage,
                message = excluded.message,
                stats_json = excluded.stats_json,
                warnings_json = excluded.warnings_json,
                error_message = excluded.error_message,
                updated_at = CURRENT_TIMESTAMP
            """,
            (
                city_id,
                name,
                display_name,
                lat,
                lon,
                radius_km,
                status,
                progress,
                stage,
                message,
                json.dumps(stats or {}),
                json.dumps(warnings or []),
                error_message,
            ),
        )
        await db.commit()


async def update_city_progress(
    city_id: str,
    *,
    status: str | None = None,
    progress: int | None = None,
    stage: str | None = None,
    message: str | None = None,
    stats: dict | None = None,
    warnings: list[str] | None = None,
    error_message: str | None = None,
) -> None:
    fields = ["updated_at = CURRENT_TIMESTAMP"]
    values = []
    if status is not None:
        fields.append("status = ?")
        values.append(status)
    if progress is not None:
        fields.append("progress = ?")
        values.append(progress)
    if stage is not None:
        fields.append("stage = ?")
        values.append(stage)
    if message is not None:
        fields.append("message = ?")
        values.append(message)
    if stats is not None:
        fields.append("stats_json = ?")
        values.append(json.dumps(stats))
    if warnings is not None:
        fields.append("warnings_json = ?")
        values.append(json.dumps(warnings))
    if error_message is not None:
        fields.append("error_message = ?")
        values.append(error_message)

    values.append(city_id)
    async with aiosqlite.connect(settings.db_path) as db:
        await db.execute(f"UPDATE cities SET {', '.join(fields)} WHERE city_id = ?", values)
        await db.commit()


async def save_simulation(
    city_id: str, sim_type: str, label: str, params: dict, metrics: dict
) -> str:
    sim_id = f"{sim_type}_{uuid.uuid4().hex[:8]}"
    async with aiosqlite.connect(settings.db_path) as db:
        await db.execute(
            """
            INSERT INTO simulations (sim_id, city_id, sim_type, label, params_json, metrics_json)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (sim_id, city_id, sim_type, label, json.dumps(params), json.dumps(metrics)),
        )
        await db.commit()
    return sim_id


async def get_simulation(sim_id: str) -> dict | None:
    async with aiosqlite.connect(settings.db_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM simulations WHERE sim_id = ?", (sim_id,)) as cur:
            row = await cur.fetchone()
            if not row:
                return None
            d = dict(row)
            d["params"] = json.loads(d.pop("params_json"))
            d["metrics"] = json.loads(d.pop("metrics_json"))
            return d


async def list_simulations(city_id: str | None = None) -> list[dict]:
    async with aiosqlite.connect(settings.db_path) as db:
        db.row_factory = aiosqlite.Row
        if city_id:
            q = "SELECT * FROM simulations WHERE city_id = ? ORDER BY created_at DESC LIMIT 30"
            args = (city_id,)
        else:
            q = "SELECT * FROM simulations ORDER BY created_at DESC LIMIT 30"
            args = ()
        async with db.execute(q, args) as cur:
            rows = await cur.fetchall()
            out = []
            for row in rows:
                d = dict(row)
                d["params"] = json.loads(d.pop("params_json"))
                d["metrics"] = json.loads(d.pop("metrics_json"))
                out.append(d)
            return out