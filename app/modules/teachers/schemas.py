from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class TeacherCreate(BaseModel):
    teacher_name: str
    course: Optional[str] = None
    phone: Optional[str] = None
    employment_status: str = "在职"


class TeacherUpdate(BaseModel):
    teacher_name: Optional[str] = None
    course: Optional[str] = None
    phone: Optional[str] = None
    employment_status: Optional[str] = None


class TeacherResponse(BaseModel):
    id: int
    teacher_name: str
    course: Optional[str] = None
    phone: Optional[str] = None
    employment_status: str
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True
