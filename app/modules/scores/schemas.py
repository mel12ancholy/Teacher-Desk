from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class ExamFullScoreUpsert(BaseModel):
    """设置某场考试某科目的实际满分（场次实例级，优先级最高）"""
    class_id: int
    subject_id: int
    exam_type: str
    exam_date: str
    full_score: float


class ScoreBase(BaseModel):
    student_id: int
    subject_id: int
    class_id: int
    semester: str
    exam_type: str
    score: float
    exam_date: Optional[str] = None


class ScoreCreate(ScoreBase):
    pass


class ScoreUpdate(BaseModel):
    score: Optional[float] = None
    exam_type: Optional[str] = None
    exam_date: Optional[str] = None
    semester: Optional[str] = None
    subject_id: Optional[int] = None


class ScoreResponse(ScoreBase):
    id: int
    student_name: Optional[str] = None
    subject_name: Optional[str] = None
    class_name: Optional[str] = None
    exam_date: Optional[date] = None
    created_at: Optional[datetime] = None
    # 该条成绩的生效满分（三层模型解析：场次>考试类型>科目默认>100），供前端按得分率分档
    full_score: Optional[float] = None

    class Config:
        from_attributes = True


class ScoreListResponse(BaseModel):
    total: int
    data: List[ScoreResponse]
