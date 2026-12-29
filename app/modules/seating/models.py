from sqlalchemy import Column, Integer, String, Float, ForeignKey, Date, DateTime, Boolean, Enum as SQLEnum, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.core.database import Base
import enum


class SeatingChart(Base):
    """座位表（换座位）

    每行表示某个学生在某一次座位安排中的位置。
    一次座位安排 = (class_id, created_date) 对应的行集合。
    student_id 为空表示该学生来自 Excel 导入（未写入学生主数据，仅保留姓名快照）。
    seat_row / seat_column 为空表示该学生在本次安排中未排座。
    """
    __tablename__ = "seating_chart"

    id = Column(Integer, primary_key=True, index=True)
    class_id = Column(Integer, ForeignKey("classes.id"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    student_id = Column(Integer, ForeignKey("students.id"), nullable=True)
    student_name = Column(String, nullable=False)
    row_count = Column(Integer, nullable=False)
    column_count = Column(Integer, nullable=False)
    seat_row = Column(Integer, nullable=True)
    seat_column = Column(Integer, nullable=True)
    created_date = Column(Date, nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    class_obj = relationship("Class", backref="seating_charts")
    creator = relationship("User", backref="seating_charts")

    __table_args__ = (
        UniqueConstraint('class_id', 'created_date', 'student_id', name='uq_seating_class_date_student'),
    )
