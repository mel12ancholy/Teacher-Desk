from sqlalchemy import Column, Integer, String, Float, ForeignKey, Date, DateTime, Boolean, Enum as SQLEnum, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.core.database import Base
import enum


class SummaryConductScore(Base):
    """超行分汇总表（学生 + 学期 唯一）"""
    __tablename__ = "summary_conduct_scores"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id"), nullable=False)
    student_name = Column(String, nullable=False)
    term_id = Column(Integer, ForeignKey("semesters.id"), nullable=False)
    total_score = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    student = relationship("Student", backref="conduct_summaries")

    __table_args__ = (
        UniqueConstraint('student_id', 'term_id', name='uq_conduct_summary_student_term'),
    )


class DetailConductScore(Base):
    """超行分明细表（具体加减分记录）"""
    __tablename__ = "detail_conduct_scores"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id"), nullable=False)
    student_name = Column(String, nullable=False)
    term_id = Column(Integer, ForeignKey("semesters.id"), nullable=False)
    score = Column(Integer, nullable=False)
    remark = Column(String, nullable=True)
    record_time = Column(DateTime(timezone=True), nullable=False)
    operator_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    student = relationship("Student", backref="conduct_details")
    operator = relationship("User", backref="conduct_operations")
