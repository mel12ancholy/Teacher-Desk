from sqlalchemy import Column, Integer, String, Float, ForeignKey, Date, DateTime, Boolean, Enum as SQLEnum, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.core.database import Base
import enum


class Subject(Base):
    __tablename__ = "subjects"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False, unique=True)
    # 科目默认满分（公共配置；考试类型/场次可覆盖，见 ExamTypeFullScore / ExamFullScore）
    full_score = Column(Float, nullable=False, default=100)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    scores = relationship("Score", back_populates="subject")


class ExamTypeFullScore(Base):
    """按考试类型的科目默认满分（如 数学×模拟考试=150，平时数学=100）

    解析优先级：场次实例(ExamFullScore) > 本表 > Subject.full_score > 100
    """
    __tablename__ = "exam_type_full_scores"

    id = Column(Integer, primary_key=True, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id"), nullable=False)
    exam_type = Column(String, nullable=False)
    full_score = Column(Float, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    subject = relationship("Subject", backref="exam_type_full_scores")

    __table_args__ = (
        UniqueConstraint('subject_id', 'exam_type', name='uq_exam_type_full_score'),
    )


class ClassSubject(Base):
    """班级科目配置（班级 + 标准科目 唯一）"""
    __tablename__ = "class_subjects"

    id = Column(Integer, primary_key=True, index=True)
    class_id = Column(Integer, ForeignKey("classes.id"), nullable=False)
    subject_id = Column(Integer, ForeignKey("subjects.id"), nullable=False)
    teacher_id = Column(Integer, ForeignKey("teachers.id"), nullable=True)
    is_teaching = Column(Boolean, nullable=False, default=True)
    is_score_related = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    class_obj = relationship("Class", backref="class_subjects")
    subject = relationship("Subject", backref="class_subjects")
    teacher = relationship("Teacher", backref="class_subjects")

    __table_args__ = (
        UniqueConstraint('class_id', 'subject_id', name='uq_class_subject'),
    )
