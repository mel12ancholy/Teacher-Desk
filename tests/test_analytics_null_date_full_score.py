"""exam_date 为 NULL 的成绩按 created_at 日期匹配场次实例满分回归测试。"""

from __future__ import annotations

import uuid
from datetime import datetime

import pytest

from app.models import Class, ClassSubject, ExamFullScore, Score, Student, Subject


@pytest.fixture()
def analytics_env(db_session):
    suffix = uuid.uuid4().hex[:8]
    semester = f"SEM-ND-{suffix}"
    exam_type = "无日期场次测验"
    cls = Class(name=f"无日期满分班{suffix}", grade=8)
    db_session.add(cls)
    db_session.flush()
    s1 = Student(name="无日期甲", student_no=f"ND1{suffix}", class_id=cls.id, parent_code=f"ND1{suffix}")
    s2 = Student(name="无日期乙", student_no=f"ND2{suffix}", class_id=cls.id, parent_code=f"ND2{suffix}")
    subj = Subject(name=f"无日期满分科{suffix}", full_score=100)
    db_session.add_all([s1, s2, subj])
    db_session.flush()
    db_session.add(ClassSubject(
        class_id=cls.id, subject_id=subj.id, is_teaching=True, is_score_related=True
    ))
    # exam_date 为 NULL，分组日期来自 created_at（2026-11-05）
    db_session.add_all([
        Score(student_id=s1.id, subject_id=subj.id, class_id=cls.id, score=40,
              exam_type=exam_type, exam_date=None, semester=semester,
              created_at=datetime(2026, 11, 5, 8, 30, 0)),
        Score(student_id=s2.id, subject_id=subj.id, class_id=cls.id, score=80,
              exam_type=exam_type, exam_date=None, semester=semester,
              created_at=datetime(2026, 11, 5, 9, 15, 0)),
    ])
    db_session.commit()
    try:
        yield {
            "class_id": cls.id,
            "s1_id": s1.id,
            "s2_id": s2.id,
            "subject_id": subj.id,
            "semester": semester,
            "exam_type": exam_type,
            "exam_date": "2026-11-05",
            "db": db_session,
        }
    finally:
        db_session.rollback()
        db_session.query(ExamFullScore).filter(ExamFullScore.class_id == cls.id).delete(synchronize_session=False)
        db_session.query(Score).filter(Score.class_id == cls.id).delete(synchronize_session=False)
        db_session.query(ClassSubject).filter(ClassSubject.class_id == cls.id).delete(synchronize_session=False)
        db_session.query(Student).filter(Student.class_id == cls.id).delete(synchronize_session=False)
        db_session.query(Subject).filter(Subject.id == subj.id).delete(synchronize_session=False)
        db_session.query(Class).filter(Class.id == cls.id).delete(synchronize_session=False)
        db_session.commit()


def _find_exam_key(client, headers, env):
    r = client.get("/api/analytics/exams", headers=headers, params={
        "class_id": env["class_id"], "semester": env["semester"],
    })
    assert r.status_code == 200, r.text
    match = [e for e in r.json() if e["exam_type"] == env["exam_type"]]
    assert len(match) == 1
    assert match[0]["date"] == env["exam_date"]
    return match[0]["key"]


def test_exam_report_null_exam_date_instance_full_score_lifecycle(client, admin_headers, analytics_env):
    env = analytics_env
    cid = env["class_id"]
    sid = env["subject_id"]
    exam_key = _find_exam_key(client, admin_headers, env)
    assert exam_key.endswith(f"|{env['exam_date']}")

    # 初始按科目默认满分 100：得分率 (40 + 80)/2 = 60.0
    r0 = client.get("/api/analytics/exam-report", headers=admin_headers, params={
        "class_id": cid, "semester": env["semester"], "exam_key": exam_key,
    })
    assert r0.status_code == 200, r0.text
    sub0 = next(s for s in r0.json()["subjects"] if s["subject_id"] == sid)
    assert sub0["full_score"] == 100
    assert sub0["score_rate"] == 60.0

    # 按报告日期设置实例满分 50
    put = client.put("/api/analytics/exam-full-score", headers=admin_headers, params={
        "class_id": cid, "subject_id": sid, "exam_type": env["exam_type"],
        "exam_date": env["exam_date"], "full_score": 50,
    })
    assert put.status_code == 200, put.text

    r1 = client.get("/api/analytics/exam-report", headers=admin_headers, params={
        "class_id": cid, "semester": env["semester"], "exam_key": exam_key,
    })
    assert r1.status_code == 200, r1.text
    rep = r1.json()
    sub1 = next(s for s in rep["subjects"] if s["subject_id"] == sid)
    assert sub1["full_score"] == 50
    assert sub1["score_rate"] == 120.0  # (40/50 + 80/50)/2 * 100 = 120
    assert rep["summary"]["avg"] == 120.0  # 学生折算均分 80 与 160 的平均

    # _norm_of 驱动的学生分析同样按 50 满分折算
    st = client.get(f"/api/analytics/student/{env['s1_id']}", headers=admin_headers, params={
        "semester": env["semester"],
    })
    assert st.status_code == 200, st.text
    assert st.json()["summary"]["average_score"] == 80.0  # 40/50*100

    # DELETE 后回落默认满分 100
    dele = client.delete("/api/analytics/exam-full-score", headers=admin_headers, params={
        "class_id": cid, "subject_id": sid, "exam_type": env["exam_type"],
        "exam_date": env["exam_date"],
    })
    assert dele.status_code == 200, dele.text
    assert dele.json()["full_score"] == 100

    r2 = client.get("/api/analytics/exam-report", headers=admin_headers, params={
        "class_id": cid, "semester": env["semester"], "exam_key": exam_key,
    })
    assert r2.status_code == 200
    sub2 = next(s for s in r2.json()["subjects"] if s["subject_id"] == sid)
    assert sub2["full_score"] == 100
    assert sub2["score_rate"] == 60.0

    st2 = client.get(f"/api/analytics/student/{env['s1_id']}", headers=admin_headers, params={
        "semester": env["semester"],
    })
    assert st2.json()["summary"]["average_score"] == 40.0


def test_norm_of_cache_key_distinguishes_null_exam_date_days(client, admin_headers, analytics_env):
    """同为 exam_date=NULL 但 created_at 落在不同日的两场考试，_norm_of 缓存不得串用满分。"""
    env = analytics_env
    cid = env["class_id"]
    sid = env["subject_id"]
    db = env["db"]
    # 清空本班其他成绩，只留 s1 在两天各一条 exam_date=None 的同类型成绩（原始分均为 40）
    db.query(Score).filter(Score.class_id == cid).delete(synchronize_session=False)
    db.add_all([
        Score(student_id=env["s1_id"], subject_id=sid, class_id=cid, score=40,
              exam_type=env["exam_type"], exam_date=None, semester=env["semester"],
              created_at=datetime(2026, 11, 5, 8, 0, 0)),
        Score(student_id=env["s1_id"], subject_id=sid, class_id=cid, score=40,
              exam_type=env["exam_type"], exam_date=None, semester=env["semester"],
              created_at=datetime(2026, 11, 6, 8, 0, 0)),
    ])
    db.commit()

    for day, full in (("2026-11-05", 50), ("2026-11-06", 80)):
        r = client.put("/api/analytics/exam-full-score", headers=admin_headers, params={
            "class_id": cid, "subject_id": sid, "exam_type": env["exam_type"],
            "exam_date": day, "full_score": full,
        })
        assert r.status_code == 200, r.text

    st = client.get(f"/api/analytics/student/{env['s1_id']}", headers=admin_headers, params={
        "semester": env["semester"],
    })
    assert st.status_code == 200, st.text
    # 40/50*100 = 80 与 40/80*100 = 50，平均 65.0（若缓存键把两天都当 None 会串成 80.0）
    assert st.json()["summary"]["average_score"] == 65.0
