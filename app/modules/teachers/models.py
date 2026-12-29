from sqlalchemy import Column, Integer, String, Float, ForeignKey, Date, DateTime, Boolean, Enum as SQLEnum, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.core.database import Base
import enum


class Teacher(Base):
    """任课教师"""
    __tablename__ = "teachers"

    id = Column(Integer, primary_key=True, index=True)
    teacher_name = Column(String, nullable=False)
    course = Column(String, nullable=True)
    phone = Column(String, nullable=True)
    employment_status = Column(String, nullable=False, default="在职")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
