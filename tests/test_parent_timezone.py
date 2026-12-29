"""家长端时区比较与除零健壮性（问题 1 / 问题 2 修复回归）

背景：parent_code_expires 在 PostgreSQL(timestamptz) 下取回带时区的 datetime，
与 naive 的 datetime.now() 比较曾导致家长端全接口 500；SQLite 下取回 naive 值。
"""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace


# ---------------- _code_expired 单元测试（覆盖两种方言取回值） ----------------

def _student_with(expires):
    return SimpleNamespace(parent_code_expires=expires)


def test_expired_helper_none_or_missing():
    from app.modules.parent.router import _code_expired
    assert _code_expired(_student_with(None)) is False


def test_expired_helper_aware_datetime():
    """模拟 PostgreSQL timestamptz：带时区的过期 / 未过期时间"""
    from app.modules.parent.router import _code_expired
    aware_expired = datetime.now(timezone.utc) - timedelta(days=1)
    aware_valid = datetime.now(timezone.utc) + timedelta(days=100)
    assert _code_expired(_student_with(aware_expired)) is True
    assert _code_expired(_student_with(aware_valid)) is False


def test_expired_helper_naive_datetime():
    """模拟 SQLite：不带时区的过期 / 未过期时间"""
    from app.modules.parent.router import _code_expired
    assert _code_expired(_student_with(datetime.now() - timedelta(days=1))) is True
    assert _code_expired(_student_with(datetime.now() + timedelta(days=100))) is False


# ---------------- API 路径回归 ----------------

def test_parent_endpoints_all_200_with_valid_code(client, parent_code):
    """有效家长码（naive 未过期有效期，SQLite 方言路径）打满 6 个查询接口"""
    paths = [
        f"/api/parent/verify/{parent_code}",
        f"/api/parent/student/{parent_code}",
        f"/api/parent/scores/{parent_code}",
        f"/api/parent/notifications/{parent_code}",
        f"/api/parent/homework/{parent_code}",
        f"/api/parent/stats/{parent_code}",
    ]
    for p in paths:
        r = client.get(p)
        assert r.status_code == 200, f"{p} -> {r.status_code} {r.text[:80]}"
    verify = client.get(f"/api/parent/verify/{parent_code}")
    assert verify.json()["valid"] is True


def test_parent_stats_zero_scores_no_crash(client, db_session):
    """所有成绩为 0 时 stats 不除零崩溃（问题 2）"""
    from app.models import Score, Subject, Student, Class

    db = db_session
    cls = Class(name="零分班", grade=7)
    db.add(cls)
    db.flush()
    stu = Student(name="零分学生", student_no="ZERO1", class_id=cls.id, parent_code="ZERO0001")
    db.add(stu)
    db.flush()
    subject = db.query(Subject).first()
    db.add(Score(student_id=stu.id, subject_id=subject.id, class_id=cls.id,
                 score=0, exam_type="零分测试", semester="2026-2"))
    db.commit()

    r = client.get("/api/parent/stats/ZERO0001")
    assert r.status_code == 200
    body = r.json()
    assert body["average_score"] == 0

    # 清理
    db.query(Score).filter(Score.student_id == stu.id).delete()
    db.query(Student).filter(Student.id == stu.id).delete()
    db.query(Class).filter(Class.id == cls.id).delete()
    db.commit()
