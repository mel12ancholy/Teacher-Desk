from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import desc
from typing import List, Optional
from datetime import datetime, timezone
from app.core.database import get_db
from app.modules.notifications.models import Notification, NotificationRead
from app.modules.users.models import User
from app.modules.classes.models import Class
from app.modules.notifications.schemas import NotificationCreate, NotificationUpdate, NotificationResponse, NotificationListResponse
from app.core.security import get_current_active_user
from app.core.permissions import is_admin, is_staff

router = APIRouter(prefix="/api/notifications", tags=["通知管理"])


def _visible_query(db: Session, user: User):
    """当前用户可见的通知范围：管理员全部；其余为「全校通知 + 本班通知」"""
    query = db.query(Notification)
    if is_admin(user):
        return query
    if user.class_id:
        return query.filter(
            (Notification.class_id == None) |  # noqa: E711
            (Notification.class_id == user.class_id)
        )
    return query.filter(Notification.class_id == None)  # noqa: E711


def _require_visible(db: Session, user: User, notification: Notification) -> None:
    """单条通知可见性校验（越权 403），与列表口径保持一致"""
    if is_admin(user):
        return
    if notification.class_id and notification.class_id != user.class_id:
        raise HTTPException(status_code=403, detail="无权访问该通知")


def _read_ids(db: Session, user: User) -> set:
    """当前用户已读的通知 ID 集合"""
    rows = db.query(NotificationRead.notification_id).filter(
        NotificationRead.user_id == user.id,
        NotificationRead.is_read == True  # noqa: E712
    ).all()
    return {r[0] for r in rows}


@router.get("", response_model=NotificationListResponse)
def get_notifications(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    query = _visible_query(db, current_user)

    query = query.order_by(
        desc(Notification.is_pinned),
        desc(Notification.created_at)
    )

    total = query.count()

    notifications = query.offset((page-1)*page_size).limit(page_size).all()

    # 未读数 = 可见通知 - 已读记录（已读记录只在阅读时写入，不能反查 is_read==False）
    visible_ids = {
        row[0] for row in _visible_query(db, current_user).with_entities(Notification.id).all()
    }
    read_ids = _read_ids(db, current_user)
    unread_count = len(visible_ids - read_ids)

    result = []
    for n in notifications:
        creator = db.query(User).filter(User.id == n.created_by).first()
        class_obj = db.query(Class).filter(Class.id == n.class_id).first() if n.class_id else None

        result.append(NotificationResponse(
            id=n.id,
            title=n.title,
            content=n.content,
            priority=n.priority,
            is_pinned=n.is_pinned,
            class_id=n.class_id,
            created_by=n.created_by,
            created_at=n.created_at,
            updated_at=n.updated_at,
            creator_name=creator.real_name if creator else None,
            class_name=class_obj.name if class_obj else None,
            is_read=n.id in read_ids
        ))

    return NotificationListResponse(total=total, unread_count=unread_count, data=result)


@router.get("/{notification_id}", response_model=NotificationResponse)
def get_notification(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    n = db.query(Notification).filter(Notification.id == notification_id).first()
    if not n:
        raise HTTPException(status_code=404, detail="通知不存在")

    _require_visible(db, current_user, n)

    creator = db.query(User).filter(User.id == n.created_by).first()
    class_obj = db.query(Class).filter(Class.id == n.class_id).first() if n.class_id else None

    read_record = db.query(NotificationRead).filter(
        NotificationRead.notification_id == notification_id,
        NotificationRead.user_id == current_user.id
    ).first()

    is_read = read_record.is_read if read_record else False

    return NotificationResponse(
        id=n.id,
        title=n.title,
        content=n.content,
        priority=n.priority,
        is_pinned=n.is_pinned,
        class_id=n.class_id,
        created_by=n.created_by,
        created_at=n.created_at,
        updated_at=n.updated_at,
        creator_name=creator.real_name if creator else None,
        class_name=class_obj.name if class_obj else None,
        is_read=is_read
    )


@router.post("", response_model=NotificationResponse)
def create_notification(
    data: NotificationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_staff(current_user):
        raise HTTPException(status_code=403, detail="只有教师或管理员可以发布通知")

    if not is_admin(current_user):
        if not current_user.class_id or data.class_id != current_user.class_id:
            raise HTTPException(status_code=403, detail="只能发布本班级的通知")

    if data.class_id:
        class_obj = db.query(Class).filter(Class.id == data.class_id).first()
        if not class_obj:
            raise HTTPException(status_code=404, detail="班级不存在")

        if not is_admin(current_user) and current_user.class_id != data.class_id:
            raise HTTPException(status_code=403, detail="只能发布本班级的通知")

    notification = Notification(
        title=data.title,
        content=data.content,
        priority=data.priority,
        is_pinned=data.is_pinned,
        class_id=data.class_id if data.class_id else None,
        created_by=current_user.id
    )
    db.add(notification)
    db.commit()
    db.refresh(notification)

    class_obj = db.query(Class).filter(Class.id == notification.class_id).first() if notification.class_id else None

    return NotificationResponse(
        id=notification.id,
        title=notification.title,
        content=notification.content,
        priority=notification.priority,
        is_pinned=notification.is_pinned,
        class_id=notification.class_id,
        created_by=notification.created_by,
        created_at=notification.created_at,
        updated_at=notification.updated_at,
        creator_name=current_user.real_name,
        class_name=class_obj.name if class_obj else None,
        is_read=False
    )


@router.put("/{notification_id}", response_model=NotificationResponse)
def update_notification(
    notification_id: int,
    data: NotificationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_staff(current_user):
        raise HTTPException(status_code=403, detail="只有教师或管理员可以修改通知")

    notification = db.query(Notification).filter(Notification.id == notification_id).first()
    if not notification:
        raise HTTPException(status_code=404, detail="通知不存在")

    if not is_admin(current_user) and notification.created_by != current_user.id:
        raise HTTPException(status_code=403, detail="只能修改自己的通知")

    if not is_admin(current_user) and "class_id" in data.model_fields_set:
        if (
            data.class_id is None
            or data.class_id == 0
            or not current_user.class_id
            or data.class_id != current_user.class_id
        ):
            raise HTTPException(status_code=403, detail="只能发布本班级的通知")

    if data.title is not None:
        notification.title = data.title
    if data.content is not None:
        notification.content = data.content
    if data.priority is not None:
        notification.priority = data.priority
    if data.is_pinned is not None:
        notification.is_pinned = data.is_pinned
    if data.class_id is not None:
        if data.class_id == 0:
            notification.class_id = None
        else:
            notification.class_id = data.class_id

    db.commit()
    db.refresh(notification)

    creator = db.query(User).filter(User.id == notification.created_by).first()
    class_obj = db.query(Class).filter(Class.id == notification.class_id).first() if notification.class_id else None

    return NotificationResponse(
        id=notification.id,
        title=notification.title,
        content=notification.content,
        priority=notification.priority,
        is_pinned=notification.is_pinned,
        class_id=notification.class_id,
        created_by=notification.created_by,
        created_at=notification.created_at,
        updated_at=notification.updated_at,
        creator_name=creator.real_name if creator else None,
        class_name=class_obj.name if class_obj else None,
        is_read=False
    )


@router.delete("/{notification_id}")
def delete_notification(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if not is_staff(current_user):
        raise HTTPException(status_code=403, detail="只有教师或管理员可以删除通知")

    notification = db.query(Notification).filter(Notification.id == notification_id).first()
    if not notification:
        raise HTTPException(status_code=404, detail="通知不存在")

    if not is_admin(current_user) and notification.created_by != current_user.id:
        raise HTTPException(status_code=403, detail="只能删除自己的通知")

    db.query(NotificationRead).filter(NotificationRead.notification_id == notification_id).delete()

    db.delete(notification)
    db.commit()

    return {"message": "通知已删除"}


@router.post("/{notification_id}/read")
def mark_as_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    notification = db.query(Notification).filter(Notification.id == notification_id).first()
    if not notification:
        raise HTTPException(status_code=404, detail="通知不存在")

    _require_visible(db, current_user, notification)

    read_record = db.query(NotificationRead).filter(
        NotificationRead.notification_id == notification_id,
        NotificationRead.user_id == current_user.id
    ).first()

    if not read_record:
        read_record = NotificationRead(
            notification_id=notification_id,
            user_id=current_user.id,
            is_read=True,
            read_at=datetime.now(timezone.utc)
        )
        db.add(read_record)
    else:
        read_record.is_read = True
        read_record.read_at = datetime.now(timezone.utc)

    db.commit()

    return {"message": "已标记为已读"}


@router.post("/mark-all-read")
def mark_all_as_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """把当前用户可见的全部通知标记为已读（无已读记录的补建记录）"""
    visible = _visible_query(db, current_user).all()
    existing = {
        r.notification_id: r for r in db.query(NotificationRead).filter(
            NotificationRead.user_id == current_user.id
        ).all()
    }
    now = datetime.now(timezone.utc)
    marked = 0
    for n in visible:
        record = existing.get(n.id)
        if record is None:
            db.add(NotificationRead(
                notification_id=n.id,
                user_id=current_user.id,
                is_read=True,
                read_at=now
            ))
            marked += 1
        elif not record.is_read:
            record.is_read = True
            record.read_at = now
            marked += 1

    db.commit()

    return {"message": f"已标记 {marked} 条通知为已读", "marked_count": marked}
