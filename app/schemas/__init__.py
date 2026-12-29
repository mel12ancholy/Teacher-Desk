"""Schema 聚合包：从各归属领域 schemas 模块重新导出全部原始类。"""

from app.modules.attendance.schemas import AttendanceBase, AttendanceCreate, AttendanceListResponse, AttendanceResponse, AttendanceStatus, AttendanceUpdate
from app.modules.auth.schemas import LoginRequest, ProfileUpdate, Token, TokenData
from app.modules.classes.schemas import ClassCreate, ClassResponse, ClassUpdate
from app.modules.conduct.schemas import ConductDetailCreate, ConductDetailResponse, ConductDetailUpdate, ConductSummaryResponse
from app.modules.dashboard.schemas import ClassRanking, DashboardStats, StudentRanking
from app.modules.homework.schemas import HomeworkBase, HomeworkCreate, HomeworkListResponse, HomeworkResponse, HomeworkUpdate
from app.modules.logs.schemas import OperationLogListResponse, OperationLogResponse
from app.modules.notifications.schemas import NotificationBase, NotificationCreate, NotificationListResponse, NotificationResponse, NotificationUpdate
from app.modules.page_access.schemas import MyPageAccessResponse, PageAccessBatchUpdate, PageAccessItem, PageAccessResponse
from app.modules.points.schemas import PointAddRequest, PointExchangeListResponse, PointExchangeRequest, PointExchangeResponse, PointItemBase, PointItemCreate, PointItemResponse, PointItemUpdate, PointRankingResponse, PointRecordListResponse, PointRecordResponse, PointRuleBase, PointRuleCreate, PointRuleResponse, PointRuleUpdate, PointStatsResponse, StudentPointResponse
from app.modules.scores.schemas import ExamFullScoreUpsert, ScoreBase, ScoreCreate, ScoreListResponse, ScoreResponse, ScoreUpdate
from app.modules.seating.schemas import SeatingChartResponse, SeatingSaveRequest, SeatingStudent
from app.modules.semesters.schemas import SemesterCreate, SemesterResponse, SemesterUpdate
from app.modules.settings.schemas import SystemSettingResponse, SystemSettingUpdate, SystemSettingsResponse
from app.modules.students.schemas import Gender, StudentBase, StudentCreate, StudentListResponse, StudentResponse, StudentUpdate
from app.modules.subjects.schemas import ClassSubjectCreate, ClassSubjectResponse, ClassSubjectUpdate, ExamTypeFullScoreCreate, ExamTypeFullScoreResponse, SubjectCreate, SubjectResponse, SubjectUpdate
from app.modules.teachers.schemas import TeacherCreate, TeacherResponse, TeacherUpdate
from app.modules.users.schemas import UserBase, UserCreate, UserResponse, UserRole, UserUpdate

__all__ = [
    "AttendanceBase",
    "AttendanceCreate",
    "AttendanceListResponse",
    "AttendanceResponse",
    "AttendanceStatus",
    "AttendanceUpdate",
    "ClassCreate",
    "ClassRanking",
    "ClassResponse",
    "ClassSubjectCreate",
    "ClassSubjectResponse",
    "ClassSubjectUpdate",
    "ClassUpdate",
    "ConductDetailCreate",
    "ConductDetailResponse",
    "ConductDetailUpdate",
    "ConductSummaryResponse",
    "DashboardStats",
    "ExamFullScoreUpsert",
    "ExamTypeFullScoreCreate",
    "ExamTypeFullScoreResponse",
    "Gender",
    "HomeworkBase",
    "HomeworkCreate",
    "HomeworkListResponse",
    "HomeworkResponse",
    "HomeworkUpdate",
    "LoginRequest",
    "MyPageAccessResponse",
    "NotificationBase",
    "NotificationCreate",
    "NotificationListResponse",
    "NotificationResponse",
    "NotificationUpdate",
    "OperationLogListResponse",
    "OperationLogResponse",
    "PageAccessBatchUpdate",
    "PageAccessItem",
    "PageAccessResponse",
    "PointAddRequest",
    "PointExchangeListResponse",
    "PointExchangeRequest",
    "PointExchangeResponse",
    "PointItemBase",
    "PointItemCreate",
    "PointItemResponse",
    "PointItemUpdate",
    "PointRankingResponse",
    "PointRecordListResponse",
    "PointRecordResponse",
    "PointRuleBase",
    "PointRuleCreate",
    "PointRuleResponse",
    "PointRuleUpdate",
    "PointStatsResponse",
    "ProfileUpdate",
    "ScoreBase",
    "ScoreCreate",
    "ScoreListResponse",
    "ScoreResponse",
    "ScoreUpdate",
    "SeatingChartResponse",
    "SeatingSaveRequest",
    "SeatingStudent",
    "SemesterCreate",
    "SemesterResponse",
    "SemesterUpdate",
    "StudentBase",
    "StudentCreate",
    "StudentListResponse",
    "StudentPointResponse",
    "StudentRanking",
    "StudentResponse",
    "StudentUpdate",
    "SubjectCreate",
    "SubjectResponse",
    "SubjectUpdate",
    "SystemSettingResponse",
    "SystemSettingUpdate",
    "SystemSettingsResponse",
    "TeacherCreate",
    "TeacherResponse",
    "TeacherUpdate",
    "Token",
    "TokenData",
    "UserBase",
    "UserCreate",
    "UserResponse",
    "UserRole",
    "UserUpdate",
]
