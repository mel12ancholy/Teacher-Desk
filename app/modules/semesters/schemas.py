from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class SemesterCreate(BaseModel):
    name: str
    year: int
    is_current: bool = False


class SemesterUpdate(BaseModel):
    name: Optional[str] = None
    year: Optional[int] = None
    is_current: Optional[bool] = None


class SemesterResponse(BaseModel):
    id: int
    name: str
    year: int
    is_active: bool
    created_at: datetime

    class Config:
        from_attributes = True
