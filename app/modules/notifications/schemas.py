from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class NotificationBase(BaseModel):
    title: str
    content: Optional[str] = None
    priority: str = "normal"
    is_pinned: bool = False
    class_id: Optional[int] = None


class NotificationCreate(NotificationBase):
    pass


class NotificationUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None
    priority: Optional[str] = None
    is_pinned: Optional[bool] = None
    class_id: Optional[int] = None


class NotificationResponse(NotificationBase):
    id: int
    created_by: int
    created_at: datetime
    updated_at: datetime
    creator_name: Optional[str] = None
    class_name: Optional[str] = None
    is_read: Optional[bool] = False

    class Config:
        from_attributes = True


class NotificationListResponse(BaseModel):
    total: int
    unread_count: int
    data: List[NotificationResponse]
