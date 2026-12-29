"""跨领域共享的 FastAPI 依赖与班级可访问范围判断。"""
from typing import List

from sqlalchemy.orm import Session

from app.core.permissions import is_admin
from app.modules.classes.models import Class
from app.modules.users.models import User


def get_accessible_class_ids(user: User, db: Session) -> List[int]:
    """获取用户可访问的班级ID列表（角色判断统一走 app.permissions，大小写容错）"""
    if is_admin(user):
        classes = db.query(Class).all()
        return [c.id for c in classes]
    elif user.class_id:
        return [user.class_id]
    return []
