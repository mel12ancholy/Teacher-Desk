from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class PageAccessItem(BaseModel):
    role: str
    page_path: str
    is_visible: bool


class PageAccessBatchUpdate(BaseModel):
    configs: List[PageAccessItem]


class PageAccessResponse(BaseModel):
    id: int
    role: str
    page_path: str
    is_visible: bool
    updated_at: datetime

    class Config:
        from_attributes = True


class MyPageAccessResponse(BaseModel):
    role: str
    hidden_pages: List[str]
