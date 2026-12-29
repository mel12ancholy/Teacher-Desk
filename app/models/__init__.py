"""ORM 模型聚合包：从各归属领域 models 模块重新导出全部原始类。"""

from app.modules.attendance.models import Attendance, AttendanceStatus
from app.modules.classes.models import Class
from app.modules.conduct.models import DetailConductScore, SummaryConductScore
from app.modules.homework.models import Homework
from app.modules.logs.models import OperationLog
from app.modules.notifications.models import Notification, NotificationRead
from app.modules.page_access.models import PageAccessConfig
from app.modules.points.models import PointExchange, PointItem, PointRecord, PointRule, StudentPoint
from app.modules.scores.models import ExamFullScore, GradeSubjectAverage, Score
from app.modules.seating.models import SeatingChart
from app.modules.semesters.models import Semester
from app.modules.settings.models import SystemSetting
from app.modules.students.models import Gender, Student
from app.modules.subjects.models import ClassSubject, ExamTypeFullScore, Subject
from app.modules.teachers.models import Teacher
from app.modules.users.models import User, UserRole

__all__ = [
    "Attendance",
    "AttendanceStatus",
    "Class",
    "ClassSubject",
    "DetailConductScore",
    "ExamFullScore",
    "ExamTypeFullScore",
    "Gender",
    "GradeSubjectAverage",
    "Homework",
    "Notification",
    "NotificationRead",
    "OperationLog",
    "PageAccessConfig",
    "PointExchange",
    "PointItem",
    "PointRecord",
    "PointRule",
    "Score",
    "SeatingChart",
    "Semester",
    "Student",
    "StudentPoint",
    "Subject",
    "SummaryConductScore",
    "SystemSetting",
    "Teacher",
    "User",
    "UserRole",
]
