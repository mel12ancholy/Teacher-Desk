from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List, Optional
import secrets
import string
from app.core.database import get_db
from app.modules.users.models import User
from app.modules.classes.models import Class
from app.modules.users.schemas import UserCreate, UserUpdate, UserResponse
from app.core.security import get_current_active_user, get_password_hash
from app.core.permissions import is_admin
from app.modules.logs.service import LogService

router = APIRouter(prefix="/api/users", tags=["用户管理"])

# 随机临时密码字符集：字母+数字，去掉易混淆的 0O1lI
_TEMP_PASSWORD_ALPHABET = "".join(
    c for c in string.ascii_letters + string.digits if c not in "0O1lI"
)


def _generate_temp_password(length: int = 10) -> str:
    return "".join(secrets.choice(_TEMP_PASSWORD_ALPHABET) for _ in range(length))

@router.get("", response_model=List[UserResponse])
def get_users(
    role: Optional[str] = None,
    class_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以查看用户列表")

    query = db.query(User)

    if role:
        query = query.filter(User.role == role)
    if class_id:
        query = query.filter(User.class_id == class_id)

    users = query.all()
    return users

@router.post("", response_model=UserResponse)
def create_user(
    user_data: UserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以创建用户")

    existing = db.query(User).filter(User.username == user_data.username).first()
    if existing:
        raise HTTPException(status_code=400, detail="用户名已存在")

    if user_data.class_id:
        class_obj = db.query(Class).filter(Class.id == user_data.class_id).first()
        if not class_obj:
            raise HTTPException(status_code=400, detail="班级不存在")

    hashed_password = get_password_hash(user_data.password)
    user = User(
        username=user_data.username,
        hashed_password=hashed_password,
        real_name=user_data.real_name,
        role=user_data.role,
        class_id=user_data.class_id
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    LogService.log_create(
        db=db,
        user_id=current_user.id,
        username=current_user.username,
        target_type="用户",
        target_id=user.id,
        target_name=f"{user.real_name}({user.username})"
    )

    return user

@router.get("/{user_id}", response_model=UserResponse)
def get_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_admin(current_user) and current_user.id != user_id:
        raise HTTPException(status_code=403, detail="无权查看该用户")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="用户不存在")

    return user

@router.put("/{user_id}", response_model=UserResponse)
def update_user(
    user_id: int,
    user_data: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_admin(current_user) and current_user.id != user_id:
        raise HTTPException(status_code=403, detail="无权修改该用户")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="用户不存在")

    if not is_admin(current_user):
        if user_data.role or user_data.class_id is not None:
            raise HTTPException(status_code=403, detail="无权修改权限或班级")
        if user_data.password is not None:
            # 非管理员修改密码必须走个人中心（需验证旧密码），防止绕过
            raise HTTPException(status_code=403, detail="修改密码请前往个人中心")

    changes = []
    if user_data.username is not None:
        existing = db.query(User).filter(
            User.username == user_data.username,
            User.id != user_id
        ).first()
        if existing:
            raise HTTPException(status_code=400, detail="用户名已存在")
        changes.append(f"用户名: {user.username} -> {user_data.username}")
        user.username = user_data.username

    if user_data.real_name is not None:
        changes.append(f"姓名: {user.real_name} -> {user_data.real_name}")
        user.real_name = user_data.real_name

    if user_data.password is not None and is_admin(current_user):
        if len(user_data.password) < 6:
            raise HTTPException(status_code=400, detail="密码长度不能少于 6 位")
        user.hashed_password = get_password_hash(user_data.password)
        changes.append("密码: 已修改")

    if user_data.role is not None and is_admin(current_user):
        changes.append(f"角色: {user.role} -> {user_data.role}")
        user.role = user_data.role

    if user_data.class_id is not None and is_admin(current_user):
        changes.append(f"班级ID: {user.class_id} -> {user_data.class_id}")
        user.class_id = user_data.class_id

    if user_data.is_active is not None and is_admin(current_user):
        changes.append(f"状态: {user.is_active} -> {user_data.is_active}")
        user.is_active = user_data.is_active

    db.commit()
    db.refresh(user)

    if changes:
        LogService.log_update(
            db=db,
            user_id=current_user.id,
            username=current_user.username,
            target_type="用户",
            target_id=user.id,
            target_name=f"{user.real_name}({user.username})",
            changes=", ".join(changes)
        )

    return user

@router.put("/{user_id}/reset-password")
def reset_password(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """管理员将用户密码重置为随机临时密码（仅本次响应返回，请转告用户后尽快修改）"""
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以重置密码")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="用户不存在")

    new_password = _generate_temp_password()
    user.hashed_password = get_password_hash(new_password)
    db.commit()

    LogService.log_update(
        db=db,
        user_id=current_user.id,
        username=current_user.username,
        target_type="用户",
        target_id=user.id,
        target_name=f"{user.real_name}({user.username})",
        changes="密码: 已重置为随机临时密码"
    )

    return {"message": "密码已重置", "new_password": new_password}

@router.delete("/{user_id}")
def delete_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="只有管理员可以删除用户")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="用户不存在")

    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="不能删除自己的账号")

    user_info = f"{user.real_name}({user.username})"
    try:
        # 用户被多处外键引用，直接 delete 会触发外键约束报 500：
        #   可空引用 → 置空保留业务数据；非空引用（创建人）→ 转移给执行删除的管理员
        from app.modules.students.models import Student
        from app.modules.logs.models import OperationLog
        from app.modules.points.models import PointRecord, PointExchange
        from app.modules.conduct.models import DetailConductScore
        from app.modules.notifications.models import NotificationRead, Notification
        from app.modules.homework.models import Homework
        from app.modules.seating.models import SeatingChart
        db.query(Student).filter(Student.teacher_id == user_id).update(
            {Student.teacher_id: None}, synchronize_session=False)
        db.query(OperationLog).filter(OperationLog.user_id == user_id).update(
            {OperationLog.user_id: None}, synchronize_session=False)
        db.query(PointRecord).filter(PointRecord.operator_id == user_id).update(
            {PointRecord.operator_id: None}, synchronize_session=False)
        db.query(PointExchange).filter(PointExchange.operator_id == user_id).update(
            {PointExchange.operator_id: None}, synchronize_session=False)
        db.query(DetailConductScore).filter(DetailConductScore.operator_id == user_id).update(
            {DetailConductScore.operator_id: None}, synchronize_session=False)
        db.query(Homework).filter(Homework.created_by == user_id).update(
            {Homework.created_by: current_user.id}, synchronize_session=False)
        db.query(Notification).filter(Notification.created_by == user_id).update(
            {Notification.created_by: current_user.id}, synchronize_session=False)
        db.query(SeatingChart).filter(SeatingChart.user_id == user_id).update(
            {SeatingChart.user_id: current_user.id}, synchronize_session=False)
        db.query(NotificationRead).filter(NotificationRead.user_id == user_id).delete(
            synchronize_session=False)
        db.delete(user)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"删除用户失败: {str(e)}")

    LogService.log_delete(
        db=db,
        user_id=current_user.id,
        username=current_user.username,
        target_type="用户",
        target_id=user_id,
        target_name=user_info
    )

    return {"message": "用户删除成功"}
