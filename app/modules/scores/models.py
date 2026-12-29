from sqlalchemy import Column, Integer, String, Float, ForeignKey, Date, DateTime, Boolean, Enum as SQLEnum, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.core.database import Base
import enum


class ExamFullScore(Base):
    """某场考试某科目的实际满分（批量导入时按解析结果物化，事后可修改）

    一场考试 = 考试类型 + 日期（与成绩分析的考试聚合口径一致），按班级隔离。
    """
    __tablename__ = "exam_full_scores"

    id = Column(Integer, primary_key=True, index=True)
    class_id = Column(Integer, ForeignKey("classes.id"), nullable=False)
    subject_id = Column(Integer, ForeignKey("subjects.id"), nullable=False)
    exam_type = Column(String, nullable=False)
    exam_date = Column(Date, nullable=False)
    full_score = Column(Float, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    class_obj = relationship("Class", backref="exam_full_scores")
    subject = relationship("Subject", backref="exam_full_scores")

    __table_args__ = (
        UniqueConstraint('class_id', 'subject_id', 'exam_type', 'exam_date', name='uq_exam_full_score'),
    )


class GradeSubjectAverage(Base):
    """年级单科平均分（人工录入，供跨班/联考参照；本系统通常只有一个班的数据无法自动算出）

    一场考试 = 考试类型 + 日期；按 (学期, 考试类型, 日期, 科目) 唯一。
    展示处按唯一键联查带出，不回写成绩行。
    """
    __tablename__ = "grade_subject_averages"

    id = Column(Integer, primary_key=True, index=True)
    semester = Column(String, nullable=False)
    exam_type = Column(String, nullable=False)
    exam_date = Column(Date, nullable=False)
    subject_id = Column(Integer, ForeignKey("subjects.id"), nullable=False)
    avg_score = Column(Float, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    subject = relationship("Subject", backref="grade_averages")

    __table_args__ = (
        UniqueConstraint('semester', 'exam_type', 'exam_date', 'subject_id', name='uq_grade_avg'),
    )


class Score(Base):
    __tablename__ = "scores"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id"), nullable=False)
    subject_id = Column(Integer, ForeignKey("subjects.id"), nullable=False)
    class_id = Column(Integer, ForeignKey("classes.id"), nullable=False)
    score = Column(Float, nullable=False)
    exam_type = Column(String, default="midterm")
    exam_date = Column(Date, nullable=True)
    semester = Column(String, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    student = relationship("Student", back_populates="scores")
    subject = relationship("Subject", back_populates="scores")
    class_obj = relationship("Class", back_populates="scores")
