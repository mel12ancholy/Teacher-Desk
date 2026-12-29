from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class HomeworkBase(BaseModel):
    title: str
    content: Optional[str] = None
    class_id: int
    subject_id: Optional[int] = None
    due_date: Optional[datetime] = None


class HomeworkCreate(HomeworkBase):
    pass


class HomeworkUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None
    subject_id: Optional[int] = None
    due_date: Optional[datetime] = None


class HomeworkResponse(HomeworkBase):
    id: int
    created_by: int
    created_at: datetime
    updated_at: datetime
    class_name: Optional[str] = None
    subject_name: Optional[str] = None
    creator_name: Optional[str] = None
    is_archived: bool = False
    # 截止状态：archived / overdue / due_soon / ongoing / no_due（后端按当前时间计算）
    due_status: Optional[str] = None

    class Config:
        from_attributes = True


class HomeworkListResponse(BaseModel):
    total: int
    data: List[HomeworkResponse]
