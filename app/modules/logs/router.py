from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import desc
from typing import List, Optional
from datetime import datetime
from app.core.database import get_db
from app.modules.logs.models import OperationLog
from app.modules.users.models import User
from app.modules.logs.schemas import OperationLogResponse, OperationLogListResponse
from app.core.security import get_current_active_user
from app.core.permissions import is_admin

router = APIRouter(prefix="/api/logs", tags=["操作日志"])


def require_admin(current_user: User = Depends(get_current_active_user)) -> User:
    """操作日志含 IP / UA 等敏感信息，仅管理员可读"""
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以查看操作日志")
    return current_user


def _parse_range(start_date: Optional[str], end_date: Optional[str]):
    """日期字符串 → (起, 止) datetime；格式错误按未传处理"""
    start_dt = end_dt = None
    if start_date:
        try:
            start_dt = datetime.strptime(start_date, "%Y-%m-%d")
        except ValueError:
            pass
    if end_date:
        try:
            end_dt = datetime.strptime(end_date, "%Y-%m-%d").replace(
                hour=23, minute=59, second=59)
        except ValueError:
            pass
    return start_dt, end_dt


def _apply_range(query, start_dt, end_dt):
    if start_dt is not None:
        query = query.filter(OperationLog.created_at >= start_dt)
    if end_dt is not None:
        query = query.filter(OperationLog.created_at <= end_dt)
    return query

@router.get("", response_model=OperationLogListResponse)
def get_logs(
    user_id: Optional[int] = Query(None, description="用户ID"),
    action: Optional[str] = Query(None, description="操作类型（登录、创建、修改、删除、导出）"),
    target_type: Optional[str] = Query(None, description="操作对象类型（学生、成绩、考勤、用户等）"),
    start_date: Optional[str] = Query(None, description="开始日期（YYYY-MM-DD）"),
    end_date: Optional[str] = Query(None, description="结束日期（YYYY-MM-DD）"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=100, description="每页数量"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin)
):
    query = db.query(OperationLog)

    if user_id:
        query = query.filter(OperationLog.user_id == user_id)

    if action:
        query = query.filter(OperationLog.action == action)

    if target_type:
        query = query.filter(OperationLog.target_type == target_type)

    start_dt, end_dt = _parse_range(start_date, end_date)
    query = _apply_range(query, start_dt, end_dt)

    total = query.count()
    logs = query.order_by(desc(OperationLog.created_at)).offset((page - 1) * page_size).limit(page_size).all()

    return OperationLogListResponse(total=total, data=logs)

@router.get("/{log_id}", response_model=OperationLogResponse)
def get_log(
    log_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin)
):
    log = db.query(OperationLog).filter(OperationLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="日志不存在")
    return log

@router.get("/stats/summary")
def get_log_stats(
    start_date: Optional[str] = Query(None, description="开始日期（YYYY-MM-DD）"),
    end_date: Optional[str] = Query(None, description="结束日期（YYYY-MM-DD）"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin)
):
    from sqlalchemy import func
    query = db.query(OperationLog)
    start_dt, end_dt = _parse_range(start_date, end_date)
    query = _apply_range(query, start_dt, end_dt)
    total_logs = query.count()

    # 分组统计与 total 同口径（同时受起止日期约束）
    action_stats = _apply_range(db.query(
        OperationLog.action,
        func.count(OperationLog.id)
    ), start_dt, end_dt).group_by(OperationLog.action).all()

    target_stats = _apply_range(db.query(
        OperationLog.target_type,
        func.count(OperationLog.id)
    ), start_dt, end_dt).group_by(OperationLog.target_type).all()

    return {
        "total": total_logs,
        "today": db.query(OperationLog).filter(
            OperationLog.created_at >= datetime.now().replace(hour=0, minute=0, second=0)
        ).count(),
        "action_stats": [{"action": a, "count": c} for a, c in action_stats],
        "target_stats": [{"type": t, "count": c} for t, c in target_stats]
    }
