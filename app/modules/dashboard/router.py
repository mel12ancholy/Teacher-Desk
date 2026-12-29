from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import Optional
from app.core.database import get_db
from app.modules.users.models import User
from app.modules.students.models import Student
from app.modules.classes.models import Class
from app.modules.scores.models import Score
from app.modules.attendance.models import Attendance
from app.modules.subjects.models import Subject
from app.modules.dashboard.schemas import DashboardStats, ClassRanking, StudentRanking
from app.modules.scores.schemas import ScoreResponse
from app.core.security import get_current_active_user
from app.core.dependencies import get_accessible_class_ids
from app.modules.scores.service import resolve_full_score

router = APIRouter(prefix="/api/dashboard", tags=["仪表盘"])


def _norm_map(db: Session, scores):
    """逐条解析满分并折算为得分率（百分制），返回 {id(score): 折算分}。

    满分三层（场次 > 考试类型 > 科目默认）；同一科目不同场次满分可能不同，
    因此必须逐条解析，不能按科目取单一满分。
    """
    cache = {}
    full_by_score = {}
    result = {}
    for s in scores:
        if s.score is None:
            continue
        key = (s.class_id, s.subject_id, s.exam_type, str(s.exam_date))
        if key not in cache:
            cache[key] = resolve_full_score(
                db, s.subject_id, s.exam_type, s.exam_date, s.class_id) or 100
        full_by_score[id(s)] = cache[key]
        result[id(s)] = s.score / cache[key] * 100
    return result, full_by_score


def _avg(values):
    return round(sum(values) / len(values), 2) if values else 0


@router.get("/stats", response_model=DashboardStats)
def get_dashboard_stats(
    semester: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    class_ids = get_accessible_class_ids(current_user, db)
    
    total_students = db.query(Student).filter(Student.class_id.in_(class_ids)).count()
    total_classes = len(class_ids)
    
    score_query = db.query(Score).filter(Score.class_id.in_(class_ids))
    if semester:
        score_query = score_query.filter(Score.semester == semester)
    
    total_scores = score_query.count()
    # 平均分统一为折算得分率（0-100），满分异构时仍可比
    all_scores = score_query.all()
    norm_map, _ = _norm_map(db, all_scores)
    avg_score = _avg(list(norm_map.values()))
    
    attendance_query = db.query(Attendance).filter(Attendance.class_id.in_(class_ids))
    total_attendance = attendance_query.count()
    present_attendance = attendance_query.filter(Attendance.status == "present").count()
    
    attendance_rate = 0
    if total_attendance > 0:
        attendance_rate = round(present_attendance / total_attendance * 100, 2)
    
    recent_scores = score_query.order_by(Score.created_at.desc()).limit(10).all()
    recent_norm, recent_full = _norm_map(db, recent_scores)
    recent_score_list = []
    for s in recent_scores:
        student = db.query(Student).filter(Student.id == s.student_id).first()
        subject = db.query(Subject).filter(Subject.id == s.subject_id).first()
        class_obj = db.query(Class).filter(Class.id == s.class_id).first() if s.class_id else None
        recent_score_list.append(ScoreResponse(
            id=s.id,
            student_id=s.student_id,
            subject_id=s.subject_id,
            class_id=s.class_id,
            score=s.score,
            exam_type=s.exam_type,
            semester=s.semester,
            exam_date=s.exam_date,
            created_at=s.created_at,
            student_name=student.name if student else None,
            subject_name=subject.name if subject else None,
            class_name=class_obj.name if class_obj else None,
            full_score=recent_full.get(id(s))
        ))
    
    return DashboardStats(
        total_students=total_students,
        total_classes=total_classes,
        total_scores=total_scores,
        avg_score=avg_score,
        attendance_rate=attendance_rate,
        recent_scores=recent_score_list,
        class_rankings=[]
    )

@router.get("/rankings/classes", response_model=list[ClassRanking])
def get_class_rankings(
    semester: Optional[str] = None,
    exam_type: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """班级排行（按折算得分率均值，满分异构时可比）"""
    class_ids = get_accessible_class_ids(current_user, db)

    query = db.query(Score).filter(Score.class_id.in_(class_ids))
    if semester:
        query = query.filter(Score.semester == semester)
    if exam_type:
        query = query.filter(Score.exam_type == exam_type)

    rows = query.all()
    norm_map, _ = _norm_map(db, rows)
    bucket = {}
    for s in rows:
        if id(s) in norm_map:
            bucket.setdefault(s.class_id, []).append(norm_map[id(s)])

    results = sorted(
        ((cid, _avg(values)) for cid, values in bucket.items()),
        key=lambda kv: kv[1], reverse=True
    )

    rankings = []
    for rank, (class_id, avg_score) in enumerate(results, 1):
        class_obj = db.query(Class).filter(Class.id == class_id).first()
        rankings.append(ClassRanking(
            class_id=class_id,
            class_name=class_obj.name if class_obj else "",
            avg_score=avg_score,
            rank=rank
        ))

    return rankings

@router.get("/rankings/students", response_model=list[StudentRanking])
def get_student_rankings(
    class_id: Optional[int] = None,
    semester: Optional[str] = None,
    exam_type: Optional[str] = None,
    limit: int = 50,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """学生排行（按折算得分率均值）"""
    class_ids = get_accessible_class_ids(current_user, db)

    query = db.query(Score).filter(Score.class_id.in_(class_ids))
    if class_id:
        if class_id not in class_ids:
            raise HTTPException(status_code=403, detail="无权访问该班级")
        query = query.filter(Score.class_id == class_id)

    if semester:
        query = query.filter(Score.semester == semester)
    if exam_type:
        query = query.filter(Score.exam_type == exam_type)

    rows = query.all()
    norm_map, _ = _norm_map(db, rows)
    bucket = {}
    for s in rows:
        if id(s) in norm_map:
            bucket.setdefault(s.student_id, []).append(norm_map[id(s)])

    results = sorted(
        ((sid, _avg(values)) for sid, values in bucket.items()),
        key=lambda kv: kv[1], reverse=True
    )[:limit]

    rankings = []
    for rank, (student_id, avg_score) in enumerate(results, 1):
        student = db.query(Student).filter(Student.id == student_id).first()
        class_obj = db.query(Class).filter(Class.id == student.class_id).first() if student else None
        rankings.append(StudentRanking(
            student_id=student_id,
            student_name=student.name if student else "",
            class_name=class_obj.name if class_obj else "",
            avg_score=avg_score,
            rank=rank
        ))

    return rankings

@router.get("/rankings/subjects/{subject_id}")
def get_subject_rankings(
    subject_id: int,
    class_id: Optional[int] = None,
    semester: Optional[str] = None,
    exam_type: Optional[str] = None,
    limit: int = 50,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    class_ids = get_accessible_class_ids(current_user, db)
    
    query = db.query(Score).filter(
        Score.subject_id == subject_id,
        Score.class_id.in_(class_ids)
    )
    
    if class_id:
        if class_id not in class_ids:
            raise HTTPException(status_code=403, detail="无权访问该班级")
        query = query.filter(Score.class_id == class_id)
    
    if semester:
        query = query.filter(Score.semester == semester)
    if exam_type:
        query = query.filter(Score.exam_type == exam_type)
    
    scores = [s for s in query.order_by(Score.score.desc()).limit(limit).all() if s.score is not None]
    _, full_map = _norm_map(db, scores)
    
    results = []
    for rank, s in enumerate(scores, 1):
        student = db.query(Student).filter(Student.id == s.student_id).first()
        subject = db.query(Subject).filter(Subject.id == s.subject_id).first()
        results.append({
            "rank": rank,
            "student_id": s.student_id,
            "student_name": student.name if student else "",
            "score": s.score,
            "full_score": full_map.get(id(s)),
            "subject_name": subject.name if subject else "",
            "exam_type": s.exam_type,
            "semester": s.semester
        })
    
    return results

@router.get("/analysis/trends")
def get_score_trends(
    semester: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    class_ids = get_accessible_class_ids(current_user, db)
    
    query = db.query(Score).filter(Score.class_id.in_(class_ids))
    if semester:
        query = query.filter(Score.semester == semester)
    
    scores = query.all()

    norm_map, _ = _norm_map(db, scores)
    exam_types = {}
    for s in scores:
        if id(s) not in norm_map:
            continue
        if s.exam_type not in exam_types:
            exam_types[s.exam_type] = []
        exam_types[s.exam_type].append((s.score, norm_map[id(s)]))

    trends = {}
    for exam_type, pairs in exam_types.items():
        score_list = [p[0] for p in pairs]
        norm_list = [p[1] for p in pairs]
        trends[exam_type] = {
            "avg": _avg(norm_list),
            "avg_raw": round(sum(score_list) / len(score_list), 2),
            "max": max(score_list),
            "min": min(score_list),
            "count": len(score_list)
        }

    return trends

@router.get("/analysis/subjects")
def get_subject_analysis(
    semester: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """科目分析（折算得分率口径）"""
    class_ids = get_accessible_class_ids(current_user, db)

    query = db.query(Score).filter(Score.class_id.in_(class_ids))
    if semester:
        query = query.filter(Score.semester == semester)

    rows = query.all()
    norm_map, full_map = _norm_map(db, rows)
    bucket = {}
    for s in rows:
        if id(s) in norm_map:
            bucket.setdefault(s.subject_id, []).append(s)

    analysis = []
    for subject_id, subject_rows in bucket.items():
        subject = db.query(Subject).filter(Subject.id == subject_id).first()
        raw = [s.score for s in subject_rows]
        norm = [norm_map[id(s)] for s in subject_rows]
        analysis.append({
            "subject_id": subject_id,
            "subject_name": subject.name if subject else "",
            "avg_score": _avg(norm),
            "avg_raw": round(sum(raw) / len(raw), 2),
            "max_score": max(raw),
            "min_score": min(raw),
            "full_score": full_map.get(id(subject_rows[-1])),
            "count": len(subject_rows)
        })

    return analysis
