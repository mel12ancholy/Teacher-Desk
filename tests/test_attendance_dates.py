"""考勤日期输入兼容回归测试：YYYY-MM-DD 与 ISO datetime 查询、单条 POST 日期入库。"""

from __future__ import annotations

import pytest
from datetime import datetime

from app.models import Attendance, Class, Student

RANGE_START = "2099-05-01"
RANGE_END = "2099-05-31"
RECORD_DAY = "2099-05-31"


@pytest.fixture()
def attendance_probe(db_session):
    cls = db_session.query(Class).order_by(Class.id).first()
    assert cls is not None
    student = (
        db_session.query(Student).filter(Student.class_id == cls.id).order_by(Student.id).first()
    )
    if student is None:
        student = Student(
            name="考勤日期探针学生",
            student_no="ATT-DATE-PROBE",
            class_id=cls.id,
            parent_code="ATTPROBE",
        )
        db_session.add(student)
        db_session.commit()
        db_session.refresh(student)

    def cleanup_rows():
        db_session.query(Attendance).filter(
            Attendance.student_id == student.id,
            Attendance.date >= datetime(2099, 5, 1),
            Attendance.date < datetime(2099, 6, 1),
        ).delete(synchronize_session=False)
        db_session.commit()

    cleanup_rows()
    try:
        yield student, cls.id, db_session
    finally:
        cleanup_rows()


def test_create_attendance_with_pure_date_and_duplicate_guard(
    client, admin_headers, attendance_probe
):
    student, class_id, _ = attendance_probe
    payload = {
        "student_id": student.id,
        "class_id": class_id,
        "date": RECORD_DAY,
        "status": "present",
        "remark": "纯日期创建",
    }
    resp = client.post("/api/attendance", json=payload, headers=admin_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["date"].startswith(RECORD_DAY)
    assert body["status"] == "present"

    dup = client.post("/api/attendance", json=payload, headers=admin_headers)
    assert dup.status_code == 400
    assert dup.json()["detail"] == "该日期已有考勤记录"


def test_create_and_query_pure_date_and_iso_ranges(
    client, admin_headers, attendance_probe, db_session
):
    student, class_id, _ = attendance_probe
    # 直接写入一条带非零时间的记录，模拟 09:30 的考勤
    row = Attendance(
        student_id=student.id,
        class_id=class_id,
        date=datetime(2099, 5, 31, 9, 30, 0),
        status="late",
        remark="时间边界探针",
    )
    db_session.add(row)
    db_session.commit()

    # 1) 纯 YYYY-MM-DD 区间查询应包含截止日 09:30 记录
    r = client.get(
        "/api/attendance",
        params={"start_date": RANGE_START, "end_date": RANGE_END, "student_id": student.id},
        headers=admin_headers,
    )
    assert r.status_code == 200, r.text
    dates = [item["date"] for item in r.json()["data"]]
    assert any(d.startswith(RECORD_DAY) for d in dates), dates

    # 2) 班级与学生统计支持纯日期区间
    cs = client.get(
        f"/api/attendance/statistics/class/{class_id}",
        params={"start_date": RANGE_START, "end_date": RANGE_END},
        headers=admin_headers,
    )
    assert cs.status_code == 200, cs.text
    assert cs.json()["late"] >= 1

    ss = client.get(
        f"/api/attendance/statistics/student/{student.id}",
        params={"start_date": RANGE_START, "end_date": RANGE_END},
        headers=admin_headers,
    )
    assert ss.status_code == 200, ss.text
    assert ss.json()["late"] >= 1

    # 3) 旧版完整 ISO 日期时间串依然可用
    legacy = client.get(
        "/api/attendance",
        params={
            "start_date": "2099-05-01T00:00:00.000Z",
            "end_date": "2099-05-31T23:59:59.999Z",
            "student_id": student.id,
        },
        headers=admin_headers,
    )
    assert legacy.status_code == 200, legacy.text
    assert any(d.startswith(RECORD_DAY) for d in [x["date"] for x in legacy.json()["data"]])

    # 4) 非法日期字符串返回 422 而非 500
    bad = client.get(
        "/api/attendance",
        params={"start_date": "not-a-date"},
        headers=admin_headers,
    )
    assert bad.status_code == 422

    # 5) 单条 POST 用完整 ISO 字符串同样成功
    created = client.post(
        "/api/attendance",
        json={
            "student_id": student.id,
            "class_id": class_id,
            "date": "2099-05-15T10:00:00",
            "status": "present",
        },
        headers=admin_headers,
    )
    assert created.status_code == 200, created.text
    assert created.json()["date"].startswith("2099-05-15")
