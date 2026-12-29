from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import List
from app.core.database import get_db
from app.modules.users.models import User
from app.modules.semesters.models import Semester
from app.modules.semesters.schemas import SemesterCreate, SemesterResponse
from app.core.security import get_current_active_user
from app.core.permissions import is_admin

router = APIRouter(prefix="/api/semesters", tags=["学期管理"])


def require_admin(current_user: User = Depends(get_current_active_user)) -> User:
    """学期是全校级字典数据，增删改与初始化仅管理员可操作"""
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以管理学期")
    return current_user

def init_default_semesters(db: Session):
    default_semesters = [
        {"name": "2024-1", "year": 2024},
        {"name": "2024-2", "year": 2024},
        {"name": "2025-1", "year": 2025},
        {"name": "2025-2", "year": 2025},
    ]
    
    for sem_data in default_semesters:
        existing = db.query(Semester).filter(Semester.name == sem_data["name"]).first()
        if not existing:
            semester = Semester(
                name=sem_data["name"],
                year=sem_data["year"],
                is_active=True
            )
            db.add(semester)
    
    db.commit()

@router.get("", response_model=List[SemesterResponse])
def get_semesters(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    semesters = db.query(Semester).order_by(Semester.year.desc(), Semester.name.desc()).all()
    # 列表接口只读：仅管理员在空库时顺带初始化默认学期（避免普通角色通过读接口写库）
    if not semesters and is_admin(current_user):
        init_default_semesters(db)
        semesters = db.query(Semester).order_by(Semester.year.desc(), Semester.name.desc()).all()
    return semesters

@router.post("", response_model=SemesterResponse)
def create_semester(
    semester_data: SemesterCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin)
):
    existing = db.query(Semester).filter(Semester.name == semester_data.name).first()
    if existing:
        raise HTTPException(status_code=400, detail="学期名称已存在")
    
    semester = Semester(
        name=semester_data.name,
        year=semester_data.year,
        is_active=True
    )
    db.add(semester)
    db.commit()
    db.refresh(semester)
    return semester

@router.put("/{semester_id}", response_model=SemesterResponse)
def update_semester(
    semester_id: int,
    semester_data: SemesterCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin)
):
    semester = db.query(Semester).filter(Semester.id == semester_id).first()
    if not semester:
        raise HTTPException(status_code=404, detail="学期不存在")
    
    existing = db.query(Semester).filter(
        Semester.name == semester_data.name,
        Semester.id != semester_id
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail="学期名称已存在")
    
    semester.name = semester_data.name
    semester.year = semester_data.year
    db.commit()
    db.refresh(semester)
    return semester

@router.delete("/{semester_id}")
def delete_semester(
    semester_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin)
):
    semester = db.query(Semester).filter(Semester.id == semester_id).first()
    if not semester:
        raise HTTPException(status_code=404, detail="学期不存在")

    # 学期被超行分汇总/明细引用时直接删除会触发外键约束报 500，改为提前拦截并给出可执行提示
    from app.modules.conduct.models import SummaryConductScore, DetailConductScore
    detail_count = db.query(DetailConductScore).filter(
        DetailConductScore.term_id == semester_id).count()
    if detail_count:
        raise HTTPException(
            status_code=400,
            detail=(
                f"该学期已有 {detail_count} 条超行分明细记录，"
                "请先在「超行分管理」中删除该学期的记录后再删除学期"
            ),
        )

    try:
        # 汇总表 term_id 为非空外键：仅剩无明细支撑的孤儿汇总行时一并清理，避免外键 500
        db.query(SummaryConductScore).filter(
            SummaryConductScore.term_id == semester_id).delete(synchronize_session=False)
        db.delete(semester)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"删除学期失败: {str(e)}")
    return {"message": "学期删除成功"}

@router.post("/init")
def initialize_semesters(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin)
):
    init_default_semesters(db)
    semesters = db.query(Semester).order_by(Semester.year.desc(), Semester.name.desc()).all()
    return {
        "message": "初始化成功",
        "count": len(semesters),
        "semesters": semesters
    }
