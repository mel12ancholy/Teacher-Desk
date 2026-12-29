from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class UserRole(str, Enum):
    ADMIN = "admin"
    CLASS_TEACHER = "class_teacher"
    TEACHER = "teacher"


class UserBase(BaseModel):
    username: str
    real_name: str
    role: str = "teacher"
    class_id: Optional[int] = None
    
    @field_validator('role', mode='before')
    @classmethod
    def convert_role(cls, v):
        if isinstance(v, UserRole):
            return v.value
        return v


class UserCreate(UserBase):
    password: str


class UserUpdate(BaseModel):
    username: Optional[str] = None
    real_name: Optional[str] = None
    password: Optional[str] = None  # 仅管理员可用（管理员修改任意用户密码）
    role: Optional[str] = None
    class_id: Optional[int] = None
    is_active: Optional[bool] = None


class UserResponse(UserBase):
    id: int
    is_active: bool
    created_at: datetime
    class_id: Optional[int] = None
    phone: Optional[str] = None

    class Config:
        from_attributes = True
