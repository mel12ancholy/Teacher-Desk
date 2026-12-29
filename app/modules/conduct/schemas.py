from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class ConductSummaryResponse(BaseModel):
    student_id: int
    student_name: str
    term_id: int
    total_score: int

    class Config:
        from_attributes = True


class ConductDetailCreate(BaseModel):
    student_id: int
    term_id: int
    score: int
    remark: Optional[str] = None
    record_time: Optional[datetime] = None


class ConductDetailUpdate(BaseModel):
    score: Optional[int] = None
    remark: Optional[str] = None
    record_time: Optional[datetime] = None


class ConductDetailResponse(BaseModel):
    id: int
    student_id: int
    student_name: str
    term_id: int
    score: int
    remark: Optional[str] = None
    record_time: datetime
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True
