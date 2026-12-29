from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class ClassCreate(BaseModel):
    name: str
    grade: int


class ClassUpdate(BaseModel):
    name: Optional[str] = None
    grade: Optional[int] = None


class ClassResponse(BaseModel):
    id: int
    name: str
    grade: int
    created_at: datetime
    student_count: int = 0

    class Config:
        from_attributes = True
