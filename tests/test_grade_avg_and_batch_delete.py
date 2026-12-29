"""年级单科平均分 + 批量删除 回归"""

import uuid
from datetime import date, datetime

from app.models import Score, Student, Class, Subject, ClassSubject, Semester, GradeSubjectAverage


def _setup_scores_fixture(db):
    """独立班级 + 学生 + 两科成绩若干，返回 (class_id, student_id, subject_ids)"""
    suffix = uuid.uuid4().hex[:6]
    cls = Class(name=f"均分测试班{suffix}", grade=8)
    db.add(cls)
    db.flush()
    stu = Student(name="均分学生", student_no=f"GA{suffix}", class_id=cls.id)
    db.add(stu)
    s1 = Subject(name=f"均分科一{suffix}", full_score=100)
    s2 = Subject(name=f"均分科二{suffix}", full_score=100)
    db.add_all([s1, s2])
    db.flush()
    db.add_all([
        ClassSubject(class_id=cls.id, subject_id=s1.id, is_teaching=True, is_score_related=True),
        ClassSubject(class_id=cls.id, subject_id=s2.id, is_teaching=True, is_score_related=True),
    ])
    exam_dt = datetime(2026, 10, 15)
    db.add_all([
        Score(student_id=stu.id, subject_id=s1.id, class_id=cls.id, score=80,
              exam_type="期中考试", exam_date=exam_dt, semester="2026-2"),
        Score(student_id=stu.id, subject_id=s2.id, class_id=cls.id, score=90,
              exam_type="期中考试", exam_date=exam_dt, semester="2026-2"),
        Score(student_id=stu.id, subject_id=s1.id, class_id=cls.id, score=70,
              exam_type="月考", exam_date=exam_dt, semester="2026-2"),
    ])
    db.commit()
    return cls.id, stu.id, [s1.id, s2.id]


def _cleanup(db, cls_id, stu_id, subject_ids):
    db.query(Score).filter(Score.class_id == cls_id).delete()
    db.query(ClassSubject).filter(ClassSubject.class_id == cls_id).delete()
    db.query(Student).filter(Student.id == stu_id).delete()
    # 必须先删年级均分行：SQLite rowid 主键会复用已删科目的 id，残留均分会串扰后续用例
    db.query(GradeSubjectAverage).filter(GradeSubjectAverage.subject_id.in_(subject_ids)).delete()
    db.query(Subject).filter(Subject.id.in_(subject_ids)).delete()
    db.query(Class).filter(Class.id == cls_id).delete()
    db.commit()


# ---------------- 年级均分 ----------------

def test_grade_average_upsert_and_query(client, admin_headers, db_session):
    db = db_session
    cls_id, stu_id, [s1, s2] = _setup_scores_fixture(db)
    try:
        # 批量录入两科
        r = client.post("/api/scores/grade-averages", headers=admin_headers, json={
            "semester": "2026-2", "exam_type": "期中考试", "exam_date": "2026-10-15",
            "items": [{"subject_id": s1, "avg_score": 75.5}, {"subject_id": s2, "avg_score": 82}]
        })
        assert r.status_code == 200 and r.json()["saved"] == 2

        # 查询
        rows = client.get("/api/scores/grade-averages", headers=admin_headers, params={
            "semester": "2026-2", "exam_type": "期中考试", "exam_date": "2026-10-15"}).json()
        by_subject = {x["subject_id"]: x["avg_score"] for x in rows}
        assert by_subject[s1] == 75.5 and by_subject[s2] == 82

        # 幂等覆盖
        r = client.post("/api/scores/grade-averages", headers=admin_headers, json={
            "semester": "2026-2", "exam_type": "期中考试", "exam_date": "2026-10-15",
            "items": [{"subject_id": s1, "avg_score": 78}]
        })
        assert r.status_code == 200
        rows = client.get("/api/scores/grade-averages", headers=admin_headers, params={
            "semester": "2026-2", "exam_type": "期中考试", "exam_date": "2026-10-15"}).json()
        by_subject = {x["subject_id"]: x["avg_score"] for x in rows}
        assert by_subject[s1] == 78 and by_subject[s2] == 82  # 未提交的科目保留

        # 删除单条
        entry_id = [x for x in rows if x["subject_id"] == s1][0]["id"]
        r = client.delete(f"/api/scores/grade-averages/{entry_id}", headers=admin_headers)
        assert r.status_code == 200
        rows = client.get("/api/scores/grade-averages", headers=admin_headers, params={
            "semester": "2026-2", "exam_type": "期中考试", "exam_date": "2026-10-15"}).json()
        assert all(x["subject_id"] != s1 for x in rows)
        # 剩余科目的均分行也清掉（防 id 复用串扰后续用例）
        from app.models import GradeSubjectAverage as _G
        db.query(_G).filter(_G.subject_id.in_([s1, s2])).delete(synchronize_session=False)
        db.commit()
    finally:
        _cleanup(db, cls_id, stu_id, [s1, s2])


def test_exam_report_uses_entered_grade_avg(client, admin_headers, db_session):
    """考试报告：录入年级均分后 subjects 带 grade_avg_entered，雷达年级线优先用录入值"""
    db = db_session
    cls_id, stu_id, [s1, s2] = _setup_scores_fixture(db)
    try:
        client.post("/api/scores/grade-averages", headers=admin_headers, json={
            "semester": "2026-2", "exam_type": "期中考试", "exam_date": "2026-10-15",
            "items": [{"subject_id": s1, "avg_score": 60}]
        })
        rep = client.get("/api/analytics/exam-report", headers=admin_headers, params={
            "class_id": cls_id, "semester": "2026-2", "exam_key": "期中考试|2026-10-15"}).json()
        by_name = {s["subject_name"]: s for s in rep["subjects"]}
        assert by_name[[k for k in by_name if "科一" in k][0]]["grade_avg_entered"] == 60
        assert by_name[[k for k in by_name if "科二" in k][0]]["grade_avg_entered"] is None
        # 雷达年级线：科一 = 60/100*100 = 60（录入折算），科二 = 按库内计算
        idx1 = rep["balance"]["subjects"].index([k for k in rep["balance"]["subjects"] if "科一" in k][0])
        assert rep["balance"]["grade_avg"][idx1] == 60
    finally:
        _cleanup(db, cls_id, stu_id, [s1, s2])


# ---------------- 批量删除 ----------------

def test_batch_count_and_delete(client, admin_headers, db_session):
    db = db_session
    cls_id, stu_id, [s1, s2] = _setup_scores_fixture(db)
    try:
        # 全班 3 条
        r = client.get("/api/scores/batch-count", headers=admin_headers,
                       params={"class_id": cls_id}).json()
        assert r["count"] == 3

        # 期中考试 2 条
        r = client.get("/api/scores/batch-count", headers=admin_headers,
                       params={"class_id": cls_id, "exam_type": "期中考试"}).json()
        assert r["count"] == 2

        # 精确到科目+类型 1 条
        r = client.get("/api/scores/batch-count", headers=admin_headers,
                       params={"class_id": cls_id, "exam_type": "月考", "subject_id": s1}).json()
        assert r["count"] == 1

        # 执行删除（月考 科一）
        r = client.delete("/api/scores/batch-delete", headers=admin_headers,
                          params={"class_id": cls_id, "exam_type": "月考", "subject_id": s1})
        assert r.status_code == 200 and r.json()["deleted"] == 1
        left = db.query(Score).filter(Score.class_id == cls_id).count()
        assert left == 2

        # 班级必选防护（不传 class_id → 422）
        r = client.delete("/api/scores/batch-delete", headers=admin_headers)
        assert r.status_code == 422
    finally:
        _cleanup(db, cls_id, stu_id, [s1, s2])
