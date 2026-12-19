# CityTwin — Digital Twin for Any City in 30 Seconds

A software-only, 100% open-data 3D Urban Digital Twin & simulation platform that generates an interactive 3D twin of **any city in the world** from just its name.

## Features
- **Auto 3D City Twin:** Geocoding (Nominatim), roads/bridges/buildings/hospitals/water (Overpass/OSM), terrain relief (AWS Terrarium + Copernicus DEM).
- **Flood Simulation:** DEM runoff & low-lying inundation depth grid, buildings/roads/facilities at risk, animated 3D flood overlay.
- **Traffic What-If:** Click any road/bridge on the 3D map to close it, adjust traffic volume, inspect BPR delay & bottleneck roads.
- **Emergency Routing:** Fastest ambulance/fire route to nearest hospital/fire station avoiding flooded & closed roads.
- **Multilingual AI Assistant:** Claude tool-calling agent (`English`, `Telugu`, `Hindi`) that executes simulations from natural language.
- **Environmental & Future Layers:** Live Air Quality (Open-Meteo), Urban Heat Island (NDVI + LST + Sentinel-2 STAC), 2030/2040 Population Projection, Scenario Compare, and PDF Report Export.

## Quick Run (Local)
```bash
# 1. Configure environment
cp .env.example .env  # Add ANTHROPIC_API_KEY (optional for deterministic fallback)

# 2. Backend
cd backend
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev