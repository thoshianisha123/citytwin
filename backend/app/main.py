from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.db import init_db
from app.routers.assistant import router as assistant_router
from app.routers.cities import router as cities_router
from app.routers.reports import router as reports_router
from app.routers.simulations import router as simulations_router


@asynccontextmanager
async def lifespan(_: FastAPI):
    await init_db()
    yield


app = FastAPI(
    title="CityTwin API",
    description="Open-data 3D Urban Digital Twin & Simulation Platform",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(cities_router)
app.include_router(simulations_router)
app.include_router(assistant_router)
app.include_router(reports_router)


@app.get("/health")
async def health():
    return {"status": "ok", "service": "citytwin"}