"""考勤按日历日查重/upsert、批内去重与批量回滚真实性测试。"""

from __future__ import annotations

import uuid
from datetime import datetime

import pytest
from sqlalchemy.orm import Session

from app.models import Attendance, Class, Student


@pytest.fixture()
def att_env(db_session):
    suffix = uuid.uuid4().hex[:8]
    cls = Class(name=f"考勤日班{suffix}", grade=7)
    db_session.add(cls)
    db_session.flush()
    stu = Student(
        name="考勤日学生",
        student_no=f"AT{suffix}",
        class_id=cls.id,
        parent_code=f"AT{suffix}",
    )
    db_session.add(stu)
    db_session.commit()
    try:
        yield {
            "class_id": cls.id,
            "student_id": stu.id,
            "student_no": stu.student_no,
            "db": db_session,
        }
    finally:
        db_session.rollback()
        db_session.query(Attendance).filter(Attendance.class_id == cls.id).delete(synchronize_session=False)
        db_session.query(Student).filter(Student.id == stu.id).delete(synchronize_session=False)
        db_session.query(Class).filter(Class.id == cls.id).delete(synchronize_session=False)
        db_session.commit()


def _status_val(s):
    return getattr(s, "value", s)


def test_create_attendance_rejects_same_day_different_time(client, admin_headers, att_env):
    cid = att_env["class_id"]
    sid = att_env["student_id"]
    db = att_env["db"]
    db.add(Attendance(
        student_id=sid, class_id=cid, date=datetime(2098, 3, 10, 9, 30, 0),
        status="late", remark="09:30 已记录",
    ))
    db.commit()

    r1 = client.post("/api/attendance", headers=admin_headers, json={
        "student_id": sid, "class_id": cid, "date": "2098-03-10",
        "status": "present", "remark": "纯日期重复",
    })
    assert r1.status_code == 400, r1.text
    assert r1.json()["detail"] == "该日期已有考勤记录"

    r2 = client.post("/api/attendance", headers=admin_headers, json={
        "student_id": sid, "class_id": cid, "date": "2098-03-10T18:45:00",
        "status": "absent", "remark": "晚间重复",
    })
    assert r2.status_code == 400, r2.text
    assert r2.json()["detail"] == "该日期已有考勤记录"

    db.expire_all()
    rows = db.query(Attendance).filter(Attendance.student_id == sid).all()
    assert len(rows) == 1
    assert rows[0].date == datetime(2098, 3, 10, 9, 30, 0)


def test_create_attendance_iso_nonzero_time_ok_on_empty_day(client, admin_headers, att_env):
    cid = att_env["class_id"]
    sid = att_env["student_id"]
    r = client.post("/api/attendance", headers=admin_headers, json={
        "student_id": sid, "class_id": cid, "date": "2098-03-11T10:00:00",
        "status": "present", "remark": "带时间 ISO",
    })
    assert r.status_code == 200, r.text
    assert r.json()["date"].startswith("2098-03-11")

    db = att_env["db"]
    db.expire_all()
    row = db.query(Attendance).filter(Attendance.student_id == sid).one()
    assert row.date == datetime(2098, 3, 11, 10, 0, 0)


def test_batch_upserts_existing_0930_by_calendar_day_with_pure_date(client, admin_headers, att_env):
    cid = att_env["class_id"]
    sid = att_env["student_id"]
    sno = att_env["student_no"]
    db = att_env["db"]
    old = Attendance(
        student_id=sid, class_id=cid, date=datetime(2098, 3, 12, 9, 30, 0),
        status="late", remark="旧备注",
    )
    db.add(old)
    db.commit()
    old_id = old.id

    r = client.post("/api/attendance/batch", headers=admin_headers, json={
        "attendances": [{
            "class_id": cid, "student_no": sno, "date": "2098-03-12",
            "status": "present", "remark": "更新后",
        }]
    })
    assert r.status_code == 200, r.text
    assert r.json() == {"success": 1, "failed": 0, "errors": []}

    db.expire_all()
    rows = db.query(Attendance).filter(Attendance.student_id == sid).all()
    assert len(rows) == 1
    assert rows[0].id == old_id
    assert _status_val(rows[0].status) == "present"
    assert rows[0].remark == "更新后"
    assert rows[0].date == datetime(2098, 3, 12, 0, 0, 0)


def test_batch_dedupes_same_student_same_day_in_request(client, admin_headers, att_env):
    cid = att_env["class_id"]
    sid = att_env["student_id"]
    sno = att_env["student_no"]
    r = client.post("/api/attendance/batch", headers=admin_headers, json={
        "attendances": [
            {"class_id": cid, "student_no": sno, "date": "2098-03-13T08:00:00",
             "status": "absent", "remark": "第一条"},
            {"class_id": cid, "student_no": sno, "date": "2098-03-13",
             "status": "leave", "remark": "第二条"},
        ]
    })
    assert r.status_code == 200, r.text
    assert r.json()["success"] == 1
    assert r.json()["failed"] == 0

    db = att_env["db"]
    db.expire_all()
    rows = db.query(Attendance).filter(Attendance.student_id == sid).all()
    assert len(rows) == 1
    assert _status_val(rows[0].status) == "leave"
    assert rows[0].remark == "第二条"
    assert rows[0].date.date().isoformat() == "2098-03-13"


def test_batch_commit_failure_rolls_back_and_hides_sql(client, admin_headers, att_env, monkeypatch):
    cid = att_env["class_id"]
    sid = att_env["student_id"]
    sno = att_env["student_no"]
    db = att_env["db"]
    db.add(Attendance(
        student_id=sid, class_id=cid, date=datetime(2098, 3, 14, 9, 0, 0),
        status="present", remark="原有",
    ))
    db.commit()

    real_commit = Session.commit
    state = {"calls": 0}

    def failing_commit(session):
        state["calls"] += 1
        if state["calls"] == 1:
            session.flush()
            raise RuntimeError(
                "UPDATE attendances SET status='absent' WHERE id=1; INSERT INTO attendances simulated"
            )
        return real_commit(session)

    monkeypatch.setattr(Session, "commit", failing_commit)

    r = client.post("/api/attendance/batch", headers=admin_headers, json={
        "attendances": [
            {"class_id": cid, "student_no": sno, "date": "2098-03-14",
             "status": "absent", "remark": "改原有"},
            {"class_id": cid, "student_no": sno, "date": "2098-03-15",
             "status": "late", "remark": "新增行"},
        ]
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["success"] == 0
    assert body["failed"] == 2
    assert "数据库错误，本次批量设置已回滚，未写入任何记录" in body["errors"]
    joined = " ".join(body["errors"])
    for leaked in ("INSERT INTO", "UPDATE ", "SELECT ", "attendances", "simulated"):
        assert leaked not in joined

    db.expire_all()
    rows = db.query(Attendance).filter(Attendance.student_id == sid).all()
    assert len(rows) == 1
    assert _status_val(rows[0].status) == "present"
    assert rows[0].remark == "原有"
    assert rows[0].date == datetime(2098, 3, 14, 9, 0, 0)


def test_batch_invalid_rows_keep_specific_errors(client, admin_headers, att_env):
    cid = att_env["class_id"]
    sno = att_env["student_no"]

    # 全部行级校验失败：HTTP 200 且保留每行具体原因
    r = client.post("/api/attendance/batch", headers=admin_headers, json={
        "attendances": [
            {"class_id": cid, "student_no": sno, "date": "not-a-date", "status": "present"},
            {"class_id": cid, "student_no": "NO_SUCH_NO", "date": "2098-03-16", "status": "present"},
            {"class_id": cid, "student_no": sno, "date": "2098-03-16", "status": "invalid_status"},
        ]
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["success"] == 0
    assert body["failed"] == len(body["errors"])
    assert any("日期格式错误" in e for e in body["errors"])
    assert any("不存在" in e for e in body["errors"])
    assert any("无效的考勤状态" in e for e in body["errors"])

    # JSON 解析失败导致无有效数据：不覆盖 JSON 解析错误原因
    bad_json = client.post(
        "/api/attendance/batch",
        content=b"{broken json",
        headers={**admin_headers, "Content-Type": "application/json"},
    )
    assert bad_json.status_code == 200, bad_json.text
    bj = bad_json.json()
    assert bj["success"] == 0
    assert any("JSON解析错误" in e for e in bj["errors"])
    assert bj["errors"][-1] == "没有有效的考勤数据"

    # 完全空列表保持原有结构
    empty = client.post("/api/attendance/batch", headers=admin_headers, json={"attendances": []})
    assert empty.status_code == 200
    assert empty.json() == {"success": 0, "failed": 0, "errors": ["没有有效的考勤数据"]}

    db = att_env["db"]
    db.expire_all()
    assert db.query(Attendance).filter(Attendance.class_id == cid).count() == 0
