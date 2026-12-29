from pydantic import BaseModel, field_validator
from typing import Optional, List
from datetime import date, datetime
from enum import Enum

class SeatingStudent(BaseModel):
    student_id: Optional[int] = None
    student_name: str
    seat_row: Optional[int] = None
    seat_column: Optional[int] = None


class SeatingSaveRequest(BaseModel):
    class_id: int
    row_count: int
    column_count: int
    students: List[SeatingStudent]


class SeatingChartResponse(BaseModel):
    class_id: int
    date: str
    row_count: int
    column_count: int
    students: List[SeatingStudent]
