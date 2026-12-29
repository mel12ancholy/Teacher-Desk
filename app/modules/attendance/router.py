from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import List, Optional
from datetime import date, datetime, time, timedelta
from app.core.database import get_db
from app.modules.users.models import User
from app.modules.attendance.models import Attendance
from app.modules.students.models import Student
from app.modules.classes.models import Class
from app.modules.attendance.schemas import AttendanceCreate, AttendanceUpdate, AttendanceResponse, AttendanceListResponse
from app.core.security import get_current_active_user
from app.core.dependencies import get_accessible_class_ids

router = APIRouter(prefix="/api/attendance", tags=["考勤管理"])


def _parse_naive_datetime(value: str, *, is_end_of_day: bool = False) -> datetime:
    """兼容 YYYY-MM-DD 纯日期（截止日取当天末尾）与 ISO 日期时间字符串，统一为无时区 datetime。"""
    s = (value or "").strip()
    try:
        if len(s) == 10:
            d = date.fromisoformat(s)
            return datetime.combine(d, time.max if is_end_of_day else time.min)
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return dt.replace(tzinfo=None)
    except (ValueError, TypeError):
        raise HTTPException(status_code=422, detail="日期格式错误，应为 YYYY-MM-DD 或 ISO 日期时间")


def _date_range_filters(start_date: Optional[str], end_date: Optional[str]):
    start_dt = _parse_naive_datetime(start_date) if start_date else None
    end_dt = _parse_naive_datetime(end_date, is_end_of_day=True) if end_date else None
    return start_dt, end_dt

@router.get("", response_model=AttendanceListResponse)
def get_attendances(
    class_id: Optional[int] = None,
    student_id: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    status: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(1000, ge=1, le=10000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    class_ids = get_accessible_class_ids(current_user, db)
    
    query = db.query(Attendance).filter(Attendance.class_id.in_(class_ids))
    
    if class_id:
        if class_id not in class_ids:
            raise HTTPException(status_code=403, detail="无权访问该班级")
        query = query.filter(Attendance.class_id == class_id)
    if student_id:
        query = query.filter(Attendance.student_id == student_id)
    start_dt, end_dt = _date_range_filters(start_date, end_date)
    if start_dt is not None:
        query = query.filter(Attendance.date >= start_dt)
    if end_dt is not None:
        query = query.filter(Attendance.date <= end_dt)
    if status:
        query = query.filter(Attendance.status == status)
    
    total = query.count()
    
    attendances = query.order_by(Attendance.date.desc()).offset((page - 1) * page_size).limit(page_size).all()
    
    result = []
    for a in attendances:
        student = db.query(Student).filter(Student.id == a.student_id).first()
        result.append(AttendanceResponse(
            id=a.id,
            student_id=a.student_id,
            class_id=a.class_id,
            date=a.date,
            status=a.status,
            remark=a.remark,
            created_at=a.created_at,
            student_name=student.name if student else None
        ))
    
    return AttendanceListResponse(total=total, data=result)

@router.post("", response_model=AttendanceResponse)
def create_attendance(
    attendance_data: AttendanceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    class_ids = get_accessible_class_ids(current_user, db)
    if attendance_data.class_id not in class_ids:
        raise HTTPException(status_code=403, detail="无权在该班级添加考勤")
    
    student = db.query(Student).filter(Student.id == attendance_data.student_id).first()
    if not student or student.class_id != attendance_data.class_id:
        raise HTTPException(status_code=400, detail="学生不存在或不在该班级")
    
    attendance_dt = _parse_naive_datetime(attendance_data.date)
    status_value = attendance_data.status.value if hasattr(attendance_data.status, "value") else attendance_data.status
    day_start = attendance_dt.replace(hour=0, minute=0, second=0, microsecond=0)
    next_day = day_start + timedelta(days=1)
    existing = db.query(Attendance).filter(
        Attendance.student_id == attendance_data.student_id,
        Attendance.date >= day_start,
        Attendance.date < next_day
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail="该日期已有考勤记录")

    attendance = Attendance(
        student_id=attendance_data.student_id,
        class_id=attendance_data.class_id,
        date=attendance_dt,
        status=status_value,
        remark=attendance_data.remark
    )
    db.add(attendance)
    db.commit()
    db.refresh(attendance)
    
    return AttendanceResponse(
        id=attendance.id,
        student_id=attendance.student_id,
        class_id=attendance.class_id,
        date=attendance.date,
        status=attendance.status,
        remark=attendance.remark,
        created_at=attendance.created_at,
        student_name=student.name
    )

@router.put("/{attendance_id}", response_model=AttendanceResponse)
def update_attendance(
    attendance_id: int,
    attendance_data: AttendanceUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    attendance = db.query(Attendance).filter(Attendance.id == attendance_id).first()
    if not attendance:
        raise HTTPException(status_code=404, detail="考勤记录不存在")
    
    class_ids = get_accessible_class_ids(current_user, db)
    if attendance.class_id not in class_ids:
        raise HTTPException(status_code=403, detail="无权修改该考勤记录")
    
    if attendance_data.status is not None:
        attendance.status = attendance_data.status
    if attendance_data.remark is not None:
        attendance.remark = attendance_data.remark
    
    db.commit()
    db.refresh(attendance)
    
    student = db.query(Student).filter(Student.id == attendance.student_id).first()
    
    return AttendanceResponse(
        id=attendance.id,
        student_id=attendance.student_id,
        class_id=attendance.class_id,
        date=attendance.date,
        status=attendance.status,
        remark=attendance.remark,
        created_at=attendance.created_at,
        student_name=student.name if student else None
    )

@router.delete("/{attendance_id}")
def delete_attendance(
    attendance_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    attendance = db.query(Attendance).filter(Attendance.id == attendance_id).first()
    if not attendance:
        raise HTTPException(status_code=404, detail="考勤记录不存在")
    
    class_ids = get_accessible_class_ids(current_user, db)
    if attendance.class_id not in class_ids:
        raise HTTPException(status_code=403, detail="无权删除该考勤记录")
    
    db.delete(attendance)
    db.commit()
    return {"message": "考勤记录删除成功"}

@router.get("/statistics/class/{class_id}")
def get_class_attendance_stats(
    class_id: int,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    class_ids = get_accessible_class_ids(current_user, db)
    if class_id not in class_ids:
        raise HTTPException(status_code=403, detail="无权访问该班级")
    
    query = db.query(Attendance).filter(Attendance.class_id == class_id)
    
    start_dt, end_dt = _date_range_filters(start_date, end_date)
    if start_dt is not None:
        query = query.filter(Attendance.date >= start_dt)
    if end_dt is not None:
        query = query.filter(Attendance.date <= end_dt)
    
    attendances = query.all()
    
    stats = {
        "total": len(attendances),
        "present": 0,
        "absent": 0,
        "late": 0,
        "leave": 0
    }
    
    for a in attendances:
        if a.status == "present":
            stats["present"] += 1
        elif a.status == "absent":
            stats["absent"] += 1
        elif a.status == "late":
            stats["late"] += 1
        elif a.status == "leave":
            stats["leave"] += 1
    
    if stats["total"] > 0:
        stats["attendance_rate"] = round(stats["present"] / stats["total"] * 100, 2)
    else:
        stats["attendance_rate"] = 0

    return stats

from fastapi import Request

@router.post("/batch")
async def create_attendances_batch(
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    import json
    import sys

    body = await request.body()
    body_str = body.decode('utf-8')

    attendances_list = []
    errors_list = []

    try:
        body_str = body_str.replace('\x00', '').replace('\ufeff', '')
        data = json.loads(body_str)
        if isinstance(data, dict) and "attendances" in data:
            attendances_list = data.get("attendances", [])
        elif isinstance(data, list):
            attendances_list = data
        print(f"[DEBUG] 解析到考勤数据数量: {len(attendances_list)}", file=sys.stderr)
    except Exception as e:
        errors_list.append(f"JSON解析错误: {str(e)}")
        print(f"[DEBUG] JSON解析错误: {str(e)}", file=sys.stderr)

    if not attendances_list:
        return {
            "success": 0,
            "failed": len(errors_list),
            "errors": [*errors_list, "没有有效的考勤数据"]
        }

    class_ids = get_accessible_class_ids(current_user, db)

    results = []
    errors = []
    processed: dict[tuple[int, str], Attendance] = {}

    for i, attendance_data in enumerate(attendances_list):
        if not isinstance(attendance_data, dict):
            errors.append(f"第{i+1}行: 数据格式错误")
            continue

        class_id = attendance_data.get("class_id")
        if class_id not in class_ids:
            errors.append(f"第{i+1}行: 无权在该班级添加考勤")
            continue

        student_no = attendance_data.get("student_no")
        if not student_no:
            errors.append(f"第{i+1}行: 缺少学号")
            continue

        student = db.query(Student).filter(
            Student.student_no == student_no,
            Student.class_id == class_id
        ).first()
        if not student:
            errors.append(f"第{i+1}行: 学号 {student_no} 在该班级不存在")
            continue

        status = attendance_data.get("status", "present")
        if status not in ["present", "absent", "late", "leave"]:
            errors.append(f"第{i+1}行: 无效的考勤状态")
            continue

        attendance_date = attendance_data.get("date")
        if not attendance_date:
            errors.append(f"第{i+1}行: 缺少日期")
            continue

        try:
            attendance_dt = _parse_naive_datetime(str(attendance_date))
        except HTTPException:
            errors.append(f"第{i+1}行: 日期格式错误")
            continue

        day_start = attendance_dt.replace(hour=0, minute=0, second=0, microsecond=0)
        next_day = day_start + timedelta(days=1)
        remark_value = attendance_data.get("remark", "")
        day_key = (student.id, day_start.isoformat())

        if day_key in processed:
            target = processed[day_key]
            target.status = status
            target.remark = remark_value
            target.date = attendance_dt
            continue

        existing = db.query(Attendance).filter(
            Attendance.student_id == student.id,
            Attendance.date >= day_start,
            Attendance.date < next_day
        ).order_by(Attendance.id.asc()).first()
        if existing:
            existing.status = status
            existing.remark = remark_value
            existing.date = attendance_dt
            processed[day_key] = existing
            results.append(f"{student.name} {attendance_dt.strftime('%Y-%m-%d')}")
            continue

        attendance = Attendance(
            student_id=student.id,
            class_id=class_id,
            date=attendance_dt,
            status=status,
            remark=remark_value
        )
        db.add(attendance)
        processed[day_key] = attendance
        results.append(f"{student.name} {attendance_dt.strftime('%Y-%m-%d')}")

    try:
        db.commit()
        print(f"[DEBUG] 批量导入考勤完成 - 成功: {len(results)}, 失败: {len(errors)}", file=sys.stderr)
    except Exception as e:
        db.rollback()
        print(f"[DEBUG] 数据库提交失败: {e!r}", file=sys.stderr)
        return {
            "success": 0,
            "failed": len(attendances_list),
            "errors": [*errors, "数据库错误，本次批量设置已回滚，未写入任何记录"]
        }

    return {
        "success": len(results),
        "failed": len(errors),
        "errors": errors
    }

@router.post("/class-batch")
async def create_class_attendance_batch(
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    import json
    import sys
    from datetime import datetime

    body = await request.body()
    body_str = body.decode('utf-8')

    try:
        data = json.loads(body_str)
    except Exception as e:
        return {"success": 0, "failed": 0, "errors": [f"JSON解析错误: {str(e)}"]}

    class_id = data.get("class_id")
    attendance_date = data.get("date")
    status = data.get("status", "present")
    remark = data.get("remark", "")

    if not class_id or not attendance_date:
        return {"success": 0, "failed": 0, "errors": ["缺少班级ID或日期"]}

    class_ids = get_accessible_class_ids(current_user, db)
    if class_id not in class_ids:
        return {"success": 0, "failed": 0, "errors": ["无权在该班级添加考勤"]}

    try:
        if isinstance(attendance_date, str):
            attendance_date = datetime.fromisoformat(attendance_date.replace('Z', '+00:00'))
    except Exception:
        return {"success": 0, "failed": 0, "errors": ["日期格式错误"]}

    students = db.query(Student).filter(Student.class_id == class_id).all()

    if not students:
        return {"success": 0, "failed": 0, "errors": ["该班级没有学生"]}

    results = []
    errors = []

    for student in students:
        existing = db.query(Attendance).filter(
            Attendance.student_id == student.id,
            Attendance.date == attendance_date
        ).first()

        if existing:
            existing.status = status
            existing.remark = remark
            results.append(student.name)
        else:
            attendance = Attendance(
                student_id=student.id,
                class_id=class_id,
                date=attendance_date,
                status=status,
                remark=remark
            )
            db.add(attendance)
            results.append(student.name)

    try:
        db.commit()
        print(f"[DEBUG] 班级批量考勤完成 - 成功: {len(results)}", file=sys.stderr)
    except Exception as e:
        db.rollback()
        return {"success": 0, "failed": 0, "errors": [str(e)]}

    return {
        "success": len(results),
        "failed": 0,
        "errors": [],
        "message": f"成功为{len(results)}名学生设置考勤"
    }

@router.get("/statistics/student/{student_id}")
def get_student_attendance_stats(
    student_id: int,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    student = db.query(Student).filter(Student.id == student_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="学生不存在")
    
    class_ids = get_accessible_class_ids(current_user, db)
    if student.class_id not in class_ids:
        raise HTTPException(status_code=403, detail="无权访问该学生")
    
    query = db.query(Attendance).filter(Attendance.student_id == student_id)
    
    start_dt, end_dt = _date_range_filters(start_date, end_date)
    if start_dt is not None:
        query = query.filter(Attendance.date >= start_dt)
    if end_dt is not None:
        query = query.filter(Attendance.date <= end_dt)
    
    attendances = query.all()
    
    stats = {
        "total": len(attendances),
        "present": 0,
        "absent": 0,
        "late": 0,
        "leave": 0
    }
    
    for a in attendances:
        if a.status == "present":
            stats["present"] += 1
        elif a.status == "absent":
            stats["absent"] += 1
        elif a.status == "late":
            stats["late"] += 1
        elif a.status == "leave":
            stats["leave"] += 1
    
    if stats["total"] > 0:
        stats["attendance_rate"] = round(stats["present"] / stats["total"] * 100, 2)
    else:
        stats["attendance_rate"] = 0
    
    return stats
