from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.db import get_city
from app.services.ai_assistant import ask_city_assistant

router = APIRouter(prefix="/api", tags=["assistant"])


class AssistantRequest(BaseModel):
    city_id: str
    message: str = Field(..., min_length=2)
    language: str = Field(default="en", pattern="^(en|te|hi)$")


@router.post("/assistant")
async def chat_with_assistant(payload: AssistantRequest):
    city = await get_city(payload.city_id)
    if not city or city["status"] != "ready":
        raise HTTPException(status_code=404, detail="City twin not ready")
    try:
        return await ask_city_assistant(city, payload.message, payload.language)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Assistant error: {exc}")