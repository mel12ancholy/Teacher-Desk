from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class AttendanceStatus(str, Enum):
    PRESENT = "present"
    ABSENT = "absent"
    LATE = "late"
    LEAVE = "leave"


class AttendanceBase(BaseModel):
    student_id: int
    class_id: int
    date: str
    status: AttendanceStatus
    remark: Optional[str] = None


class AttendanceCreate(AttendanceBase):
    pass


class AttendanceUpdate(BaseModel):
    status: Optional[AttendanceStatus] = None
    remark: Optional[str] = None


class AttendanceResponse(AttendanceBase):
    id: int
    student_name: Optional[str] = None
    class_name: Optional[str] = None
    date: Optional[datetime] = None

    class Config:
        from_attributes = True


class AttendanceListResponse(BaseModel):
    total: int
    data: List[AttendanceResponse]
