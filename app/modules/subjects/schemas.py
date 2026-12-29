from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class SubjectCreate(BaseModel):
    name: str
    teacher_id: Optional[int] = None
    full_score: Optional[float] = None


class SubjectUpdate(BaseModel):
    name: Optional[str] = None
    teacher_id: Optional[int] = None
    full_score: Optional[float] = None


class SubjectResponse(BaseModel):
    id: int
    name: str
    teacher_id: Optional[int] = None
    full_score: float = 100

    class Config:
        from_attributes = True


class ExamTypeFullScoreCreate(BaseModel):
    """按考试类型设置科目默认满分（subject_id + exam_type 唯一，重复提交覆盖）"""
    subject_id: int
    exam_type: str
    full_score: float


class ExamTypeFullScoreResponse(BaseModel):
    id: int
    subject_id: int
    subject_name: Optional[str] = None
    exam_type: str
    full_score: float

    class Config:
        from_attributes = True


class ClassSubjectCreate(BaseModel):
    class_id: int
    subject_id: int
    teacher_id: Optional[int] = None
    is_teaching: bool = True
    is_score_related: bool = True


class ClassSubjectUpdate(BaseModel):
    teacher_id: Optional[int] = None
    is_teaching: Optional[bool] = None
    is_score_related: Optional[bool] = None


class ClassSubjectResponse(BaseModel):
    id: int
    class_id: int
    class_name: Optional[str] = None
    subject_id: int
    subject_name: Optional[str] = None
    teacher_id: Optional[int] = None
    teacher_name: Optional[str] = None
    teacher_phone: Optional[str] = None
    teacher_status: Optional[str] = None
    is_teaching: bool
    is_score_related: bool
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True
