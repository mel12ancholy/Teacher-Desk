from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class ProfileUpdate(BaseModel):
    """个人中心资料修改（仅本人）"""
    real_name: Optional[str] = None
    phone: Optional[str] = None
    old_password: Optional[str] = None  # 修改密码时必填
    new_password: Optional[str] = None


class LoginRequest(BaseModel):
    username: str
    password: str


class Token(BaseModel):
    access_token: str
    token_type: str


class TokenData(BaseModel):
    username: Optional[str] = None
