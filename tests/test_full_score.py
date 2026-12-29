"""满分三层体系回归（科目默认 → 考试类型默认 → 场次实例）"""

import uuid
from datetime import date, datetime

from app.models import Subject, ExamTypeFullScore, ExamFullScore, Score, Student, Class


def _setup_full_score_fixture(db):
    """造一个独立班级 + 学生 + 满分 120 的科目（名称随机防串扰），返回 (class_id, student_id, subject_id)"""
    suffix = uuid.uuid4().hex[:6]
    cls = Class(name=f"满分测试班{suffix}", grade=8)
    db.add(cls)
    db.flush()
    stu = Student(name="满分学生", student_no=f"FS{suffix}", class_id=cls.id)
    db.add(stu)
    subject = Subject(name=f"满分科目X{suffix}", full_score=120)
    db.add(subject)
    db.flush()
    db.commit()  # API 请求走独立 session，必须提交后才可见
    return cls.id, stu.id, subject.id


def test_resolve_priority_instance_over_type_over_subject(db_session):
    """解析优先级：场次实例 > 考试类型默认 > 科目默认"""
    from app.modules.scores.service import resolve_full_score
    db = db_session
    cid, sid_, subject_id = _setup_full_score_fixture(db)

    # 1. 科目默认
    assert resolve_full_score(db, subject_id, "期中考试", "2026-10-01", cid) == 120

    # 2. 考试类型默认覆盖（仅该类型）
    db.add(ExamTypeFullScore(subject_id=subject_id, exam_type="模拟考试", full_score=150))
    db.commit()
    assert resolve_full_score(db, subject_id, "模拟考试", "2026-10-01", cid) == 150
    assert resolve_full_score(db, subject_id, "期中考试", "2026-10-01", cid) == 120

    # 3. 场次实例覆盖（仅该场）
    db.add(ExamFullScore(class_id=cid, subject_id=subject_id, exam_type="模拟考试",
                         exam_date=date(2026, 10, 1), full_score=160))
    db.commit()
    assert resolve_full_score(db, subject_id, "模拟考试", "2026-10-01", cid) == 160
    assert resolve_full_score(db, subject_id, "模拟考试", "2026-11-01", cid) == 150

    # 清理
    db.query(ExamFullScore).filter(ExamFullScore.subject_id == subject_id).delete()
    db.query(ExamTypeFullScore).filter(ExamTypeFullScore.subject_id == subject_id).delete()
    db.query(Student).filter(Student.id == sid_).delete()
    db.query(Subject).filter(Subject.id == subject_id).delete()
    db.query(Class).filter(Class.id == cid).delete()
    db.commit()


def test_score_create_validated_by_full_score(client, admin_headers, db_session):
    """成绩录入按解析满分校验：120 满分时 130 拒绝、115 通过"""
    db = db_session
    cid, stu_id, subject_id = _setup_full_score_fixture(db)
    # 班级需配置科目（成绩联动要求）
    from app.models import ClassSubject
    db.add(ClassSubject(class_id=cid, subject_id=subject_id, is_teaching=True, is_score_related=True))
    db.commit()

    r = client.post("/api/scores", headers=admin_headers, json={
        "student_id": stu_id, "subject_id": subject_id, "class_id": cid,
        "score": 130, "exam_type": "期中考试", "semester": "2026-2"})
    assert r.status_code == 400
    assert "120" in r.json()["detail"]

    r = client.post("/api/scores", headers=admin_headers, json={
        "student_id": stu_id, "subject_id": subject_id, "class_id": cid,
        "score": 115, "exam_type": "期中考试", "semester": "2026-2"})
    assert r.status_code == 200
    assert r.json()["full_score"] == 120

    # 清理
    db.query(Score).filter(Score.student_id == stu_id).delete()
    db.query(ClassSubject).filter(ClassSubject.class_id == cid).delete()
    db.query(Student).filter(Student.id == stu_id).delete()
    db.query(ExamTypeFullScore).filter(ExamTypeFullScore.subject_id == subject_id).delete()
    db.query(ExamFullScore).filter(ExamFullScore.subject_id == subject_id).delete()
    db.query(Subject).filter(Subject.id == subject_id).delete()
    db.query(Class).filter(Class.id == cid).delete()
    db.commit()


def test_exam_type_full_score_crud(client, admin_headers, db_session):
    """考试类型满分配置接口：新增(覆盖) → 列表 → 删除回落"""
    db = db_session
    cid, stu_id, subject_id = _setup_full_score_fixture(db)

    r = client.post("/api/subjects/exam-type-full-scores", headers=admin_headers, json={
        "subject_id": subject_id, "exam_type": "月考", "full_score": 135})
    assert r.status_code == 200
    config_id = r.json()["id"]

    # 幂等覆盖
    r = client.post("/api/subjects/exam-type-full-scores", headers=admin_headers, json={
        "subject_id": subject_id, "exam_type": "月考", "full_score": 140})
    assert r.status_code == 200

    rows = client.get("/api/subjects/exam-type-full-scores",
                      headers=admin_headers, params={"subject_id": subject_id}).json()
    assert len(rows) == 1 and rows[0]["full_score"] == 140

    r = client.delete(f"/api/subjects/exam-type-full-scores/{config_id}", headers=admin_headers)
    assert r.status_code == 200

    # 清理
    db.query(ExamTypeFullScore).filter(ExamTypeFullScore.subject_id == subject_id).delete()
    db.query(Student).filter(Student.id == stu_id).delete()
    db.query(Subject).filter(Subject.id == subject_id).delete()
    db.query(Class).filter(Class.id == cid).delete()
    db.commit()


def test_exam_report_normalizes_by_full_score(client, admin_headers, db_session):
    """考试报告折算口径：两科满分 100/50，得分率与名次按折算总分"""
    db = db_session
    from app.models import ClassSubject
    cls = Class(name="折算测试班", grade=8)
    db.add(cls)
    db.flush()
    s1 = Student(name="折算甲", student_no="NORM01", class_id=cls.id)
    s2 = Student(name="折算乙", student_no="NORM02", class_id=cls.id)
    db.add_all([s1, s2])
    subj100 = Subject(name="折算科百", full_score=100)
    subj50 = Subject(name="折算科五十", full_score=50)
    db.add_all([subj100, subj50])
    db.flush()
    db.add_all([
        ClassSubject(class_id=cls.id, subject_id=subj100.id, is_teaching=True, is_score_related=True),
        ClassSubject(class_id=cls.id, subject_id=subj50.id, is_teaching=True, is_score_related=True),
    ])
    sem_name = "2026-2"  # 报告按学期字符串过滤，无需学期实体
    # 甲：100科 90 + 50科 25 → 折算总分 90+50=140
    # 乙：100科 70 + 50科 45 → 折算总分 70+90=160 → 乙应排第 1（原始总分两人同为 115）
    exam_dt = datetime(2026, 10, 10)
    db.add_all([
        Score(student_id=s1.id, subject_id=subj100.id, class_id=cls.id, score=90,
              exam_type="折算考试", exam_date=exam_dt, semester=sem_name),
        Score(student_id=s1.id, subject_id=subj50.id, class_id=cls.id, score=25,
              exam_type="折算考试", exam_date=exam_dt, semester=sem_name),
        Score(student_id=s2.id, subject_id=subj100.id, class_id=cls.id, score=70,
              exam_type="折算考试", exam_date=exam_dt, semester=sem_name),
        Score(student_id=s2.id, subject_id=subj50.id, class_id=cls.id, score=45,
              exam_type="折算考试", exam_date=exam_dt, semester=sem_name),
    ])
    db.commit()  # 提交后 API 才能查到成绩

    r = client.get("/api/analytics/exam-report", headers=admin_headers, params={
        "class_id": cls.id, "semester": sem_name, "exam_key": "折算考试|2026-10-10"})
    assert r.status_code == 200
    rep = r.json()
    # 名次：乙(160) 第1、甲(140) 第2
    top = rep["rankings"][0]
    assert top["student_name"] == "折算乙"
    assert top["norm_total"] == 160
    assert top["rank"] == 1
    assert rep["rankings"][1]["student_name"] == "折算甲"

    # 各科满分与得分率
    by_name = {s["subject_name"]: s for s in rep["subjects"]}
    assert by_name["折算科百"]["full_score"] == 100
    assert by_name["折算科五十"]["full_score"] == 50
    assert by_name["折算科百"]["score_rate"] == 80  # (90+70)/2

    # 单科明细（供单科名次弹窗）
    assert rep["rankings"][0]["subject_scores"]["折算科五十"] == 45

    # 清理
    db.query(Score).filter(Score.class_id == cls.id).delete()
    db.query(ClassSubject).filter(ClassSubject.class_id == cls.id).delete()
    db.query(Student).filter(Student.class_id == cls.id).delete()
    db.query(Subject).filter(Subject.id.in_([subj100.id, subj50.id])).delete()
    db.query(Class).filter(Class.id == cls.id).delete()
    db.commit()
