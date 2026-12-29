"""成绩 exam_date 入库类型、批量原子回滚与 update 满分返回回归测试。"""

from __future__ import annotations

import uuid
from datetime import date

import pytest
from sqlalchemy.orm import Session

from app.models import Class, ClassSubject, ExamFullScore, Score, Student, Subject


@pytest.fixture()
def score_env(db_session):
    suffix = uuid.uuid4().hex[:8]
    cls = Class(name=f"成绩日期班{suffix}", grade=7)
    db_session.add(cls)
    db_session.flush()
    stu = Student(
        name="成绩日期学生",
        student_no=f"SD{suffix}",
        class_id=cls.id,
        parent_code=f"SD{suffix}",
    )
    subj = Subject(name=f"成绩日期科{suffix}", full_score=100)
    db_session.add_all([stu, subj])
    db_session.flush()
    db_session.add(ClassSubject(
        class_id=cls.id, subject_id=subj.id, is_teaching=True, is_score_related=True
    ))
    db_session.commit()
    try:
        yield {
            "class_id": cls.id,
            "student_id": stu.id,
            "student_no": stu.student_no,
            "subject_id": subj.id,
            "db": db_session,
        }
    finally:
        db_session.rollback()
        db_session.query(ExamFullScore).filter(ExamFullScore.class_id == cls.id).delete(synchronize_session=False)
        db_session.query(Score).filter(Score.class_id == cls.id).delete(synchronize_session=False)
        db_session.query(ClassSubject).filter(ClassSubject.class_id == cls.id).delete(synchronize_session=False)
        db_session.query(Student).filter(Student.id == stu.id).delete(synchronize_session=False)
        db_session.query(Subject).filter(Subject.id == subj.id).delete(synchronize_session=False)
        db_session.query(Class).filter(Class.id == cls.id).delete(synchronize_session=False)
        db_session.commit()


def _post_no_raise(client, url, **kwargs):
    try:
        return client.post(url, **kwargs)
    except Exception as exc:  # RED 阶段将 500 异常转成可读断言失败
        pytest.fail(f"POST {url} 抛出未处理异常: {type(exc).__name__}: {exc}")


def test_create_score_with_date_string_persists_date(client, admin_headers, score_env):
    cid = score_env["class_id"]
    r = _post_no_raise(client, "/api/scores", headers=admin_headers, json={
        "student_id": score_env["student_id"],
        "subject_id": score_env["subject_id"],
        "class_id": cid,
        "score": 88,
        "exam_type": "期中考试",
        "semester": "2026-2",
        "exam_date": "2026-10-02",
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["exam_date"] == "2026-10-02"
    assert body["full_score"] == 100

    db = score_env["db"]
    db.expire_all()
    row = db.query(Score).filter(Score.id == body["id"]).first()
    assert row is not None
    assert type(row.exam_date) is date
    assert row.exam_date == date(2026, 10, 2)


def test_create_score_invalid_date_400_and_blank_iso_handling(client, admin_headers, score_env):
    base = {
        "student_id": score_env["student_id"],
        "subject_id": score_env["subject_id"],
        "class_id": score_env["class_id"],
        "score": 80,
        "exam_type": "月考",
        "semester": "2026-2",
    }
    for bad in ("not-a-date", "2026-13-45", "20261002"):
        r = _post_no_raise(client, "/api/scores", headers=admin_headers, json={**base, "exam_date": bad})
        assert r.status_code == 400, f"{bad} -> {r.status_code} {r.text}"
        detail = r.json()["detail"]
        assert isinstance(detail, str)
        assert detail == "考试日期格式错误，应为 YYYY-MM-DD"

    # None 与空白字符串均落为 NULL，不抛错
    for empty_val in (None, "   "):
        r = _post_no_raise(client, "/api/scores", headers=admin_headers, json={**base, "exam_date": empty_val})
        assert r.status_code == 200, r.text
        assert r.json()["exam_date"] is None

    # 兼容 ISO 日期时间前缀
    r = _post_no_raise(client, "/api/scores", headers=admin_headers, json={**base, "exam_date": "2026-10-03T08:30:00"})
    assert r.status_code == 200, r.text
    assert r.json()["exam_date"] == "2026-10-03"

    db = score_env["db"]
    db.expire_all()
    rows = db.query(Score).filter(Score.class_id == score_env["class_id"]).all()
    assert len(rows) == 3
    assert sum(1 for x in rows if x.exam_date is None) == 2
    assert sum(1 for x in rows if x.exam_date == date(2026, 10, 3)) == 1


def test_batch_create_scores_with_date_strings_persist(client, admin_headers, score_env):
    cid = score_env["class_id"]
    sno = score_env["student_no"]
    sid = score_env["subject_id"]
    payload = {"scores": [
        {"class_id": cid, "student_no": sno, "subject_id": sid, "score": 90,
         "exam_type": "月考", "semester": "2026-2", "exam_date": "2026-10-02"},
        {"class_id": cid, "student_no": sno, "subject_id": sid, "score": 85,
         "exam_type": "月考", "semester": "2026-2", "exam_date": "2026-11-15"},
    ]}
    r = _post_no_raise(client, "/api/scores/batch", headers=admin_headers, json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body == {"success": 2, "failed": 0, "errors": []}

    db = score_env["db"]
    db.expire_all()
    rows = db.query(Score).filter(Score.class_id == cid).order_by(Score.exam_date.asc()).all()
    assert len(rows) == 2
    assert [x.exam_date for x in rows] == [date(2026, 10, 2), date(2026, 11, 15)]
    assert all(type(x.exam_date) is date for x in rows)


def test_batch_create_scores_partial_invalid_date_does_not_poison_batch(client, admin_headers, score_env):
    cid = score_env["class_id"]
    sno = score_env["student_no"]
    sid = score_env["subject_id"]
    payload = {"scores": [
        {"class_id": cid, "student_no": sno, "subject_id": sid, "score": 90,
         "exam_type": "月考", "semester": "2026-2", "exam_date": "bad-date"},
        {"class_id": cid, "student_no": sno, "subject_id": sid, "score": 91,
         "exam_type": "月考", "semester": "2026-2", "exam_date": "2026-12-01"},
    ]}
    r = _post_no_raise(client, "/api/scores/batch", headers=admin_headers, json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["success"] == 1
    assert body["failed"] == 1
    assert body["errors"] == ["第1行: 考试日期格式错误，应为 YYYY-MM-DD"]

    db = score_env["db"]
    db.expire_all()
    rows = db.query(Score).filter(Score.class_id == cid).all()
    assert len(rows) == 1
    assert rows[0].exam_date == date(2026, 12, 1)
    # 非法日期不应物化场次满分
    assert db.query(ExamFullScore).filter(ExamFullScore.class_id == cid).count() == 1


def test_batch_create_scores_commit_failure_rolls_back_without_sql_leak(
    client, admin_headers, score_env, monkeypatch
):
    cid = score_env["class_id"]
    sid = score_env["subject_id"]
    db = score_env["db"]
    db.add(Score(
        student_id=score_env["student_id"], subject_id=sid, class_id=cid,
        score=70, exam_type="期末考试", exam_date=date(2026, 9, 1), semester="2026-2",
    ))
    db.commit()
    assert db.query(Score).filter(Score.class_id == cid).count() == 1

    real_commit = Session.commit
    state = {"calls": 0}

    def failing_commit(session):
        state["calls"] += 1
        if state["calls"] == 1:
            # 先把本批 Score/ExamFullScore 刷入事务，再模拟提交阶段失败，检验 rollback 真实性
            session.flush()
            raise RuntimeError(
                "INSERT INTO scores (student_id, subject_id, class_id) VALUES (1, 2, 3) simulated failure"
            )
        return real_commit(session)

    monkeypatch.setattr(Session, "commit", failing_commit)

    payload = {"scores": [
        {"class_id": cid, "student_no": score_env["student_no"], "subject_id": sid, "score": 92,
         "exam_type": "期中考试", "semester": "2026-2", "exam_date": "2026-10-02"},
        {"class_id": cid, "student_no": score_env["student_no"], "subject_id": sid, "score": 93,
         "exam_type": "期中考试", "semester": "2026-2", "exam_date": "2026-10-03"},
    ]}
    r = client.post("/api/scores/batch", headers=admin_headers, json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["success"] == 0
    assert body["failed"] == 2
    assert "数据库错误，本次导入已回滚，未写入任何记录" in body["errors"]
    joined = " ".join(body["errors"])
    for leaked in ("INSERT INTO", "SELECT ", "UPDATE ", "simulated failure", "Traceback"):
        assert leaked not in joined

    # 回滚后无任何部分落库（含物化的 ExamFullScore），既有行不受影响
    db.expire_all()
    rows = db.query(Score).filter(Score.class_id == cid).all()
    assert len(rows) == 1
    assert rows[0].exam_date == date(2026, 9, 1)
    assert db.query(ExamFullScore).filter(ExamFullScore.class_id == cid).count() == 0

    # 后续请求使用的会话仍可正常读写
    g = client.get("/api/scores", headers=admin_headers, params={"class_id": cid})
    assert g.status_code == 200
    assert g.json()["total"] == 1


def test_update_score_returns_resolved_full_score(client, admin_headers, score_env):
    cid = score_env["class_id"]
    sid = score_env["subject_id"]
    db = score_env["db"]
    row = Score(
        student_id=score_env["student_id"], subject_id=sid, class_id=cid,
        score=60, exam_type="期中考试", exam_date=date(2026, 10, 2), semester="2026-2",
    )
    db.add(row)
    db.add(ExamFullScore(
        class_id=cid, subject_id=sid, exam_type="期中考试",
        exam_date=date(2026, 10, 2), full_score=150,
    ))
    db.commit()
    score_id = row.id

    r = client.put(f"/api/scores/{score_id}", headers=admin_headers, json={"score": 80})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["score"] == 80
    assert body["full_score"] == 150

    # 改考试日期后按新日期解析满分（新日期无实例，回落科目默认 100）
    r2 = client.put(f"/api/scores/{score_id}", headers=admin_headers, json={"exam_date": "2026-10-04"})
    assert r2.status_code == 200, r2.text
    assert r2.json()["exam_date"] == "2026-10-04"
    assert r2.json()["full_score"] == 100
