"""删除路径健壮性回归（外键残留不得报 500）

背景：删除用户 / 学期时若相关业务数据仍引用该行，数据库外键约束会让请求 500。
修复策略：用户 → 可空引用置空、非空「创建人」引用转移给执行删除的管理员；
学期 → 仍有超行分数据时返回 400 并提示先清理。
"""

import uuid
from datetime import datetime

from app.models import (
    Class, DetailConductScore, Notification, OperationLog, Semester, Student,
    SummaryConductScore, User,
)
from app.core.security import get_password_hash


def _suffix() -> str:
    return uuid.uuid4().hex[:6]


def test_delete_user_with_references_succeeds(client, admin_headers, db_session):
    """有操作日志、通知、学生的账号删除应成功，且历史业务数据保留"""
    db = db_session
    suffix = _suffix()
    cls = Class(name=f"删除测试班{suffix}", grade=8)
    db.add(cls)
    db.flush()
    user = User(username=f"del_{suffix}", hashed_password=get_password_hash("x123456"),
                real_name="待删教师", role="class_teacher", class_id=cls.id)
    db.add(user)
    db.flush()
    stu = Student(name="删除测试学生", student_no=f"D{suffix}", class_id=cls.id,
                  teacher_id=user.id)
    db.add(stu)
    note = Notification(title="待删教师发布的通知", content="x", priority="normal",
                        class_id=cls.id, created_by=user.id)
    db.add(note)
    db.add(OperationLog(user_id=user.id, username=user.username, action="create",
                        target_type="测试", target_name="删除回归"))
    db.commit()
    uid, uname, note_id, stu_id, cid = user.id, user.username, note.id, stu.id, cls.id

    r = client.delete(f"/api/users/{uid}", headers=admin_headers)
    assert r.status_code == 200, r.text

    db.expire_all()
    assert db.query(User).filter(User.id == uid).first() is None
    # 日志保留、仅解除用户绑定
    assert db.query(OperationLog).filter(OperationLog.username == uname).count() >= 1
    assert db.query(OperationLog).filter(OperationLog.user_id == uid).count() == 0
    # 通知保留，创建人转移给执行删除的管理员
    kept = db.query(Notification).filter(Notification.id == note_id).first()
    assert kept is not None and kept.created_by != uid
    # 学生保留，班主任字段置空
    kept_stu = db.query(Student).filter(Student.id == stu_id).first()
    assert kept_stu is not None and kept_stu.teacher_id is None

    # 清理
    db.query(Notification).filter(Notification.id == note_id).delete()
    db.query(OperationLog).filter(OperationLog.username == uname).delete()
    db.query(Student).filter(Student.id == stu_id).delete()
    db.query(Class).filter(Class.id == cid).delete()
    db.commit()


def test_delete_semester_blocked_when_referenced(client, admin_headers, db_session):
    """学期仍有超行分数据时删除应返回 400（而非外键 500），清理后可删除"""
    db = db_session
    suffix = _suffix()
    cls = Class(name=f"学期测试班{suffix}", grade=8)
    sem = Semester(name=f"删除学期{suffix}", year=2099, is_active=True)
    db.add_all([cls, sem])
    db.flush()
    stu = Student(name="学期测试学生", student_no=f"S{suffix}", class_id=cls.id)
    db.add(stu)
    db.flush()
    db.add(DetailConductScore(student_id=stu.id, student_name=stu.name, term_id=sem.id,
                              score=2, remark="删除回归", record_time=datetime(2026, 10, 20, 12, 0)))
    db.commit()
    sid, stu_id, cid = sem.id, stu.id, cls.id

    r = client.delete(f"/api/semesters/{sid}", headers=admin_headers)
    assert r.status_code == 400, r.text
    assert "超行分" in r.json()["detail"]

    db.query(DetailConductScore).filter(DetailConductScore.term_id == sid).delete()
    db.query(SummaryConductScore).filter(SummaryConductScore.term_id == sid).delete()
    db.commit()

    r = client.delete(f"/api/semesters/{sid}", headers=admin_headers)
    assert r.status_code == 200, r.text

    db.expire_all()
    assert db.query(Semester).filter(Semester.id == sid).first() is None

    # 清理
    db.query(Student).filter(Student.id == stu_id).delete()
    db.query(Class).filter(Class.id == cid).delete()
    db.commit()
