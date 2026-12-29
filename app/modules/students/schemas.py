from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class Gender(str, Enum):
    MALE = "male"
    FEMALE = "female"


class StudentBase(BaseModel):
    name: str
    student_no: str
    gender: Gender
    phone: Optional[str] = None
    parent_phone: Optional[str] = None
    address: Optional[str] = None
    class_id: int


class StudentCreate(StudentBase):
    pass


class StudentUpdate(BaseModel):
    name: Optional[str] = None
    student_no: Optional[str] = None
    gender: Optional[Gender] = None
    phone: Optional[str] = None
    parent_phone: Optional[str] = None
    address: Optional[str] = None
    class_id: Optional[int] = None


class StudentResponse(StudentBase):
    id: int
    teacher_id: Optional[int] = None
    created_at: datetime
    class_name: Optional[str] = None
    parent_code: Optional[str] = None

    class Config:
        from_attributes = True


class StudentListResponse(BaseModel):
    total: int
    data: List[StudentResponse]
