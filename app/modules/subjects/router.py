from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.modules.users.models import User
from app.modules.subjects.models import Subject, ClassSubject, ExamTypeFullScore
from app.modules.teachers.models import Teacher
from app.modules.scores.models import Score
from app.modules.classes.models import Class
from app.modules.subjects.schemas import SubjectCreate, SubjectUpdate, SubjectResponse, ClassSubjectCreate, ClassSubjectUpdate, ClassSubjectResponse, ExamTypeFullScoreCreate, ExamTypeFullScoreResponse
from app.core.security import get_current_active_user
from app.core.permissions import is_admin
from app.core.dependencies import get_accessible_class_ids

router = APIRouter(prefix="/api/subjects", tags=["科目管理"])


def _to_class_subject_response(cs: ClassSubject, db: Session) -> ClassSubjectResponse:
    """组装班级科目配置响应（科目名、教师姓名、教师电话、教师在职状态）"""
    subject = db.query(Subject).filter(Subject.id == cs.subject_id).first()
    class_obj = db.query(Class).filter(Class.id == cs.class_id).first()
    teacher_name = teacher_phone = teacher_status = None
    if cs.teacher_id is not None:
        teacher = db.query(Teacher).filter(Teacher.id == cs.teacher_id).first()
        if teacher:
            teacher_name = teacher.teacher_name
            teacher_phone = teacher.phone
            teacher_status = teacher.employment_status
    return ClassSubjectResponse(
        id=cs.id,
        class_id=cs.class_id,
        class_name=class_obj.name if class_obj else None,
        subject_id=cs.subject_id,
        subject_name=subject.name if subject else None,
        teacher_id=cs.teacher_id,
        teacher_name=teacher_name,
        teacher_phone=teacher_phone,
        teacher_status=teacher_status,
        is_teaching=cs.is_teaching,
        is_score_related=cs.is_score_related,
        created_at=cs.created_at,
        updated_at=cs.updated_at
    )


def _validate_class_access(class_id: int, current_user: User, db: Session):
    """校验班级存在且当前用户有权限管理"""
    class_ids = get_accessible_class_ids(current_user, db)
    if class_id not in class_ids:
        raise HTTPException(status_code=403, detail="无权访问该班级")
    return class_ids


# ==================== 科目底表（标准科目字典） ====================

@router.get("", response_model=List[SubjectResponse])
def get_subjects(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """查询科目底表（全部登录用户可查，供成绩管理等模块使用）"""
    return db.query(Subject).order_by(Subject.id).all()


@router.post("", response_model=SubjectResponse)
def create_subject(
    subject_data: SubjectCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """新增标准科目（仅管理员）"""
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以创建科目")

    name = (subject_data.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="科目名称不能为空")

    existing = db.query(Subject).filter(Subject.name == name).first()
    if existing:
        raise HTTPException(status_code=400, detail="科目已存在")

    full_score = subject_data.full_score if subject_data.full_score else 100
    if full_score <= 0:
        raise HTTPException(status_code=400, detail="满分必须大于 0")

    subject = Subject(name=name, full_score=full_score)
    try:
        db.add(subject)
        db.commit()
        db.refresh(subject)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"创建科目失败: {str(e)}")
    return subject


@router.put("/{subject_id}", response_model=SubjectResponse)
def update_subject(
    subject_id: int,
    data: SubjectUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """修改标准科目名称/默认满分（仅管理员）；不能改成已存在的科目名。
    成绩表和班级科目配置均通过 subject_id 外键关联，改名后所有引用处自动显示新名称。"""
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以修改科目")

    subject = db.query(Subject).filter(Subject.id == subject_id).first()
    if not subject:
        raise HTTPException(status_code=404, detail="科目不存在")

    if data.full_score is not None:
        if data.full_score <= 0:
            raise HTTPException(status_code=400, detail="满分必须大于 0")
        subject.full_score = data.full_score

    name = (data.name or "").strip()
    if not name:
        try:
            db.commit()
            db.refresh(subject)
        except Exception as e:
            db.rollback()
            raise HTTPException(status_code=500, detail=f"修改科目失败: {str(e)}")
        return subject
    if name == subject.name:
        return subject

    existing = db.query(Subject).filter(Subject.name == name, Subject.id != subject_id).first()
    if existing:
        raise HTTPException(status_code=400, detail=f"科目「{name}」已存在，不能重命名为相同名称")

    subject.name = name
    try:
        db.commit()
        db.refresh(subject)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"修改科目失败: {str(e)}")
    return subject


@router.delete("/{subject_id}")
def delete_subject(
    subject_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """删除标准科目（仅管理员）；被成绩或班级科目配置引用时禁止删除"""
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以删除科目")

    subject = db.query(Subject).filter(Subject.id == subject_id).first()
    if not subject:
        raise HTTPException(status_code=404, detail="科目不存在")

    score_count = db.query(Score).filter(Score.subject_id == subject_id).count()
    if score_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"该科目已有 {score_count} 条成绩数据引用，禁止删除以保护历史数据"
        )

    cs_count = db.query(ClassSubject).filter(ClassSubject.subject_id == subject_id).count()
    if cs_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"该科目已被 {cs_count} 条班级科目配置引用，请先删除相关班级科目配置"
        )

    try:
        db.delete(subject)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"删除科目失败: {str(e)}")
    return {"message": "科目删除成功"}


# ==================== 班级科目配置 ====================

@router.get("/class/{class_id}", response_model=List[ClassSubjectResponse])
def get_class_subjects(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """查询指定班级的科目配置（班级权限校验）"""
    _validate_class_access(class_id, current_user, db)
    rows = db.query(ClassSubject).filter(ClassSubject.class_id == class_id).order_by(ClassSubject.id).all()
    return [_to_class_subject_response(cs, db) for cs in rows]


@router.post("/class", response_model=ClassSubjectResponse)
def create_class_subject(
    data: ClassSubjectCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """为班级新增科目配置（class_id + subject_id 唯一，防重复）"""
    _validate_class_access(data.class_id, current_user, db)

    subject = db.query(Subject).filter(Subject.id == data.subject_id).first()
    if not subject:
        raise HTTPException(status_code=404, detail="标准科目不存在")

    if data.teacher_id is not None:
        teacher = db.query(Teacher).filter(Teacher.id == data.teacher_id).first()
        if not teacher:
            raise HTTPException(status_code=400, detail="任课教师不存在")
        if teacher.employment_status != "在职":
            raise HTTPException(status_code=400, detail="只能选择在职教师")

    if not data.is_teaching and data.teacher_id is not None:
        raise HTTPException(status_code=400, detail="不授课时不能选择任课教师")

    existing = db.query(ClassSubject).filter(
        ClassSubject.class_id == data.class_id,
        ClassSubject.subject_id == data.subject_id
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail="该班级已配置此科目，不能重复配置")

    cs = ClassSubject(
        class_id=data.class_id,
        subject_id=data.subject_id,
        teacher_id=data.teacher_id if data.is_teaching else None,
        is_teaching=data.is_teaching,
        is_score_related=data.is_score_related
    )
    try:
        db.add(cs)
        db.commit()
        db.refresh(cs)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"新增班级科目配置失败: {str(e)}")
    return _to_class_subject_response(cs, db)


@router.put("/class/{cs_id}", response_model=ClassSubjectResponse)
def update_class_subject(
    cs_id: int,
    data: ClassSubjectUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """编辑班级科目配置（任课教师 / 是否授课 / 是否成绩相关）"""
    cs = db.query(ClassSubject).filter(ClassSubject.id == cs_id).first()
    if not cs:
        raise HTTPException(status_code=404, detail="班级科目配置不存在")
    _validate_class_access(cs.class_id, current_user, db)

    is_teaching = data.is_teaching if data.is_teaching is not None else cs.is_teaching
    teacher_id = data.teacher_id if data.teacher_id is not None else cs.teacher_id

    if data.teacher_id is not None:
        teacher = db.query(Teacher).filter(Teacher.id == data.teacher_id).first()
        if not teacher:
            raise HTTPException(status_code=400, detail="任课教师不存在")
        if teacher.employment_status != "在职":
            raise HTTPException(status_code=400, detail="只能选择在职教师")

    # 是否授课 = 否 时强制清空任课教师
    if not is_teaching:
        teacher_id = None

    cs.teacher_id = teacher_id
    cs.is_teaching = is_teaching
    if data.is_score_related is not None:
        cs.is_score_related = data.is_score_related

    try:
        db.commit()
        db.refresh(cs)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"修改班级科目配置失败: {str(e)}")
    return _to_class_subject_response(cs, db)


@router.delete("/class/{cs_id}")
def delete_class_subject(
    cs_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """删除班级科目配置；已有成绩数据引用时禁止删除，建议改为「不授课/不成绩相关」"""
    cs = db.query(ClassSubject).filter(ClassSubject.id == cs_id).first()
    if not cs:
        raise HTTPException(status_code=404, detail="班级科目配置不存在")
    _validate_class_access(cs.class_id, current_user, db)

    score_count = db.query(Score).filter(
        Score.class_id == cs.class_id,
        Score.subject_id == cs.subject_id
    ).count()
    if score_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"该班级该科目已有 {score_count} 条成绩数据，禁止删除；可将「是否授课/是否成绩相关」改为否"
        )

    try:
        db.delete(cs)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"删除班级科目配置失败: {str(e)}")
    return {"message": "班级科目配置删除成功"}


# ==================== 考试类型满分配置 ====================

def _admin_only(current_user: User):
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以管理满分配置")


@router.get("/exam-type-full-scores", response_model=List[ExamTypeFullScoreResponse])
def list_exam_type_full_scores(
    subject_id: Optional[int] = Query(None, description="按科目筛选"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """查询按考试类型配置的科目默认满分"""
    query = db.query(ExamTypeFullScore)
    if subject_id:
        query = query.filter(ExamTypeFullScore.subject_id == subject_id)
    rows = query.order_by(ExamTypeFullScore.subject_id, ExamTypeFullScore.exam_type).all()
    result = []
    for r in rows:
        subject = db.query(Subject).filter(Subject.id == r.subject_id).first()
        result.append(ExamTypeFullScoreResponse(
            id=r.id, subject_id=r.subject_id,
            subject_name=subject.name if subject else None,
            exam_type=r.exam_type, full_score=r.full_score
        ))
    return result


@router.post("/exam-type-full-scores", response_model=ExamTypeFullScoreResponse)
def upsert_exam_type_full_score(
    data: ExamTypeFullScoreCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """设置「科目 × 考试类型」的默认满分（幂等覆盖），如：数学×模拟考试=150"""
    _admin_only(current_user)

    subject = db.query(Subject).filter(Subject.id == data.subject_id).first()
    if not subject:
        raise HTTPException(status_code=404, detail="科目不存在")
    exam_type = (data.exam_type or "").strip()
    if not exam_type:
        raise HTTPException(status_code=400, detail="考试类型不能为空")
    if data.full_score <= 0:
        raise HTTPException(status_code=400, detail="满分必须大于 0")

    row = db.query(ExamTypeFullScore).filter(
        ExamTypeFullScore.subject_id == data.subject_id,
        ExamTypeFullScore.exam_type == exam_type
    ).first()
    if row:
        row.full_score = data.full_score
    else:
        row = ExamTypeFullScore(
            subject_id=data.subject_id, exam_type=exam_type, full_score=data.full_score
        )
        db.add(row)
    try:
        db.commit()
        db.refresh(row)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"保存满分配置失败: {str(e)}")
    return ExamTypeFullScoreResponse(
        id=row.id, subject_id=row.subject_id, subject_name=subject.name,
        exam_type=row.exam_type, full_score=row.full_score
    )


@router.delete("/exam-type-full-scores/{config_id}")
def delete_exam_type_full_score(
    config_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """删除考试类型满分配置（该科该类型回落到科目默认满分）"""
    _admin_only(current_user)
    row = db.query(ExamTypeFullScore).filter(ExamTypeFullScore.id == config_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="配置不存在")
    db.delete(row)
    db.commit()
    return {"message": "已删除，该科该考试类型回落到科目默认满分"}
