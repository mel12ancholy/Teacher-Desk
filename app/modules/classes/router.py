from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List
from app.core.database import get_db
from app.modules.users.models import User
from app.modules.classes.models import Class
from app.modules.students.models import Student
from app.modules.classes.schemas import ClassCreate, ClassUpdate, ClassResponse
from app.core.security import get_current_active_user
from app.core.permissions import is_admin
from app.core.dependencies import get_accessible_class_ids

router = APIRouter(prefix="/api/classes", tags=["班级管理"])


@router.get("", response_model=List[ClassResponse])
def get_classes(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    class_ids = get_accessible_class_ids(current_user, db)
    classes = db.query(Class).filter(Class.id.in_(class_ids)).all()
    
    result = []
    for c in classes:
        student_count = db.query(Student).filter(Student.class_id == c.id).count()
        class_data = ClassResponse(
            id=c.id,
            name=c.name,
            grade=c.grade,
            created_at=c.created_at,
            student_count=student_count
        )
        result.append(class_data)
    return result

@router.post("", response_model=ClassResponse)
def create_class(
    class_data: ClassCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以创建班级")
    
    new_class = Class(name=class_data.name, grade=class_data.grade)
    db.add(new_class)
    db.commit()
    db.refresh(new_class)
    return ClassResponse(id=new_class.id, name=new_class.name, grade=new_class.grade, 
                         created_at=new_class.created_at, student_count=0)

@router.get("/{class_id}", response_model=ClassResponse)
def get_class(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    class_ids = get_accessible_class_ids(current_user, db)
    if class_id not in class_ids:
        raise HTTPException(status_code=403, detail="无权访问该班级")
    
    class_obj = db.query(Class).filter(Class.id == class_id).first()
    if not class_obj:
        raise HTTPException(status_code=404, detail="班级不存在")
    
    student_count = db.query(Student).filter(Student.class_id == class_id).count()
    return ClassResponse(id=class_obj.id, name=class_obj.name, grade=class_obj.grade,
                        created_at=class_obj.created_at, student_count=student_count)

@router.put("/{class_id}", response_model=ClassResponse)
def update_class(
    class_id: int,
    class_data: ClassUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以修改班级")
    
    class_obj = db.query(Class).filter(Class.id == class_id).first()
    if not class_obj:
        raise HTTPException(status_code=404, detail="班级不存在")
    
    if class_data.name is not None:
        class_obj.name = class_data.name
    if class_data.grade is not None:
        class_obj.grade = class_data.grade
    
    db.commit()
    db.refresh(class_obj)
    
    student_count = db.query(Student).filter(Student.class_id == class_id).count()
    return ClassResponse(id=class_obj.id, name=class_obj.name, grade=class_obj.grade,
                        created_at=class_obj.created_at, student_count=student_count)

@router.delete("/{class_id}")
def delete_class(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以删除班级")
    
    class_obj = db.query(Class).filter(Class.id == class_id).first()
    if not class_obj:
        raise HTTPException(status_code=404, detail="班级不存在")
    
    students = db.query(Student).filter(Student.class_id == class_id).count()
    if students > 0:
        raise HTTPException(status_code=400, detail="该班级下还有学生，无法删除")

    # 班级是聚合根：先清理仅依附于该班级的附属数据，避免外键报错导致删除 500
    from app.modules.subjects.models import ClassSubject
    from app.modules.scores.models import Score, ExamFullScore
    from app.modules.attendance.models import Attendance
    from app.modules.homework.models import Homework
    from app.modules.notifications.models import Notification
    from app.modules.seating.models import SeatingChart
    try:
        db.query(Score).filter(Score.class_id == class_id).delete(synchronize_session=False)
        db.query(Attendance).filter(Attendance.class_id == class_id).delete(synchronize_session=False)
        db.query(Homework).filter(Homework.class_id == class_id).delete(synchronize_session=False)
        db.query(SeatingChart).filter(SeatingChart.class_id == class_id).delete(synchronize_session=False)
        db.query(ExamFullScore).filter(ExamFullScore.class_id == class_id).delete(synchronize_session=False)
        db.query(ClassSubject).filter(ClassSubject.class_id == class_id).delete(synchronize_session=False)
        # 班级通知解除班级归属（保留通知内容，避免误删他人可见的全校/班级通知记录）
        db.query(Notification).filter(Notification.class_id == class_id).update(
            {Notification.class_id: None}, synchronize_session=False)
        # 教师账号与该班级解绑，避免外键残留
        db.query(User).filter(User.class_id == class_id).update(
            {User.class_id: None}, synchronize_session=False)
        db.delete(class_obj)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"删除班级失败：{e}")
    return {"message": "班级删除成功"}
