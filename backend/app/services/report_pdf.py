def _pdf_escape(text: str) -> str:
    safe = text.encode("latin-1", "replace").decode("latin-1")
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def generate_simulation_pdf(city: dict, sim: dict | None = None) -> bytes:
    lines: list[tuple[str, int, str]] = []
    lines.append(("B", 18, "CityTwin - Urban Digital Twin Simulation Report"))
    lines.append(("N", 10, "Open-Data Urban Resilience & Planning Analysis"))
    lines.append(("N", 10, "-" * 78))

    lines.append(("B", 13, f"City: {city.get('name', 'Unknown')} ({city.get('radius_km', 5)} km radius)"))
    lines.append(("N", 10, f"Location: {city.get('display_name', '')[:85]}"))
    lines.append(("N", 10, f"Center Coordinates: {city.get('lat', 0):.4f}, {city.get('lon', 0):.4f}"))
    lines.append(("N", 10, ""))

    stats = city.get("stats") or {}
    lines.append(("B", 12, "Extracted Urban Baseline (OpenStreetMap & Copernicus DEM)"))
    lines.append(("N", 10, f"  - 3D Buildings Mapped: {stats.get('buildings_count', 0)} (Avg height: {stats.get('avg_height_m', 0)} m)"))
    lines.append(("N", 10, f"  - Road Network Length: {stats.get('total_road_km', 0)} km ({stats.get('bridges_count', 0)} bridges)"))
    lines.append(("N", 10, f"  - Hospitals & Clinics: {stats.get('hospitals_count', 0)} | Schools: {stats.get('schools_count', 0)}"))
    lines.append(("N", 10, f"  - Fire & Police Stations: {(stats.get('fire_stations_count', 0) + stats.get('police_count', 0))} | Water Features: {stats.get('water_features_count', 0)}"))
    lines.append(("N", 10, ""))

    if sim:
        lines.append(("B", 12, f"Scenario Results: {sim.get('label', sim.get('sim_type', 'Simulation'))}"))
        lines.append(("N", 10, f"  - Simulation ID: {sim.get('sim_id', 'N/A')} | Type: {sim.get('sim_type', '').upper()}"))
        lines.append(("N", 10, f"  - Timestamp: {sim.get('created_at', 'Live')}"))
        lines.append(("N", 10, ""))
        lines.append(("B", 11, "Parameters:"))
        for k, v in (sim.get("params") or {}).items():
            lines.append(("N", 10, f"  * {k.replace('_', ' ').title()}: {v}"))
        lines.append(("N", 10, ""))
        lines.append(("B", 11, "Impact Metrics:"))
        for k, v in (sim.get("metrics") or {}).items():
            lines.append(("N", 10, f"  * {k.replace('_', ' ').title()}: {v}"))
    else:
        lines.append(("N", 10, "Baseline city twin overview report (no specific scenario attached)."))

    lines.append(("N", 10, ""))
    lines.append(("N", 9, "-" * 78))
    lines.append(("N", 8, "Data Attributions: (c) OpenStreetMap contributors, Nominatim, Copernicus DEM / Open-Meteo,"))
    lines.append(("N", 8, "Microsoft Planetary Computer (Sentinel-2), WorldPop/GHSL methodology."))

    cmd_parts = ["BT"]
    y = 750
    for font_key, size, txt in lines:
        if y < 50:
            break
        f_ref = "/F1" if font_key == "B" else "/F2"
        cmd_parts.append(f"{f_ref} {size} Tf 50 {y} Td ({_pdf_escape(txt)}) Tj -50 {-y} Td")
        y -= size + 6
    cmd_parts.append("ET")
    stream_bytes = "\n".join(cmd_parts).encode("latin-1")

    objs = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n",
        f"4 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("latin-1") + stream_bytes + b"\nendstream\nendobj\n",
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
        b"6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]

    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(pdf))
        pdf.extend(obj)

    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(objs) + 1}\n".encode("latin-1"))
    pdf.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        pdf.extend(f"{off:010d} 00000 n \n".encode("latin-1"))

    pdf.extend(
        f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF".encode("latin-1")
    )
    return bytes(pdf)