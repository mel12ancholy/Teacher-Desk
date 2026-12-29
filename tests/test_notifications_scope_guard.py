"""通知非 admin 范围权限守卫测试（只能发/改本班、只能改删自己创建的通知）。"""

from __future__ import annotations

import uuid

import pytest

from app.core.security import get_password_hash
from app.models import Class, Notification, NotificationRead, User


@pytest.fixture()
def notif_env(client, admin_headers, db_session):
    suffix = uuid.uuid4().hex[:8]
    prefix = f"NT{suffix}"
    pwd = "Pass123456"
    pwd_hash = get_password_hash(pwd)

    c1 = Class(name=f"通知本班{suffix}", grade=7)
    c2 = Class(name=f"通知他班{suffix}", grade=7)
    db_session.add_all([c1, c2])
    db_session.flush()

    u1 = User(username=f"nt1_{suffix}", hashed_password=pwd_hash, real_name="本班班主任",
              role="class_teacher", class_id=c1.id, is_active=True)
    u2 = User(username=f"nt2_{suffix}", hashed_password=pwd_hash, real_name="本班任课",
              role="teacher", class_id=c1.id, is_active=True)
    u3 = User(username=f"nt3_{suffix}", hashed_password=pwd_hash, real_name="无班教师",
              role="teacher", class_id=None, is_active=True)
    db_session.add_all([u1, u2, u3])
    db_session.commit()

    def login(username):
        r = client.post("/api/auth/login", data={"username": username, "password": pwd})
        assert r.status_code == 200, r.text
        return {"Authorization": f"Bearer {r.json()['access_token']}"}

    try:
        yield {
            "prefix": prefix,
            "c1": c1.id,
            "c2": c2.id,
            "u1_id": u1.id,
            "u2_id": u2.id,
            "u3_id": u3.id,
            "h1": login(u1.username),
            "h2": login(u2.username),
            "h3": login(u3.username),
            "admin": admin_headers,
            "client": client,
            "db": db_session,
        }
    finally:
        db_session.rollback()
        notes = db_session.query(Notification).filter(Notification.title.like(f"{prefix}%")).all()
        nids = [n.id for n in notes]
        if nids:
            db_session.query(NotificationRead).filter(NotificationRead.notification_id.in_(nids)).delete(synchronize_session=False)
            db_session.query(Notification).filter(Notification.id.in_(nids)).delete(synchronize_session=False)
        # 兜底按创建者清理
        uids = [u1.id, u2.id, u3.id]
        leftover = db_session.query(Notification).filter(Notification.created_by.in_(uids)).all()
        lids = [n.id for n in leftover]
        if lids:
            db_session.query(NotificationRead).filter(NotificationRead.notification_id.in_(lids)).delete(synchronize_session=False)
            db_session.query(Notification).filter(Notification.id.in_(lids)).delete(synchronize_session=False)
        db_session.query(User).filter(User.id.in_(uids)).delete(synchronize_session=False)
        db_session.query(Class).filter(Class.id.in_([c1.id, c2.id])).delete(synchronize_session=False)
        db_session.commit()


def test_admin_scope_behavior_unchanged(notif_env):
    client, admin, c1, prefix = notif_env["client"], notif_env["admin"], notif_env["c1"], notif_env["prefix"]

    r1 = client.post("/api/notifications", headers=admin, json={
        "title": f"{prefix}-admin-none", "content": "全校", "class_id": None,
    })
    assert r1.status_code == 200, r1.text
    assert r1.json()["class_id"] is None

    r0 = client.post("/api/notifications", headers=admin, json={
        "title": f"{prefix}-admin-zero", "content": "全校0", "class_id": 0,
    })
    assert r0.status_code == 200, r0.text
    assert r0.json()["class_id"] is None

    nid = r1.json()["id"]
    # admin 哨兵 0 -> 全校(None) 保持原行为
    u0 = client.put(f"/api/notifications/{nid}", headers=admin, json={"class_id": 0})
    assert u0.status_code == 200, u0.text
    assert u0.json()["class_id"] is None

    u1 = client.put(f"/api/notifications/{nid}", headers=admin, json={"class_id": c1})
    assert u1.status_code == 200, u1.text
    assert u1.json()["class_id"] == c1

    u2 = client.put(f"/api/notifications/{nid}", headers=admin, json={"class_id": None})
    assert u2.status_code == 200, u2.text


def test_non_admin_create_scope_guard(notif_env):
    client, c1, c2, h1, h3, prefix, db = (
        notif_env["client"], notif_env["c1"], notif_env["c2"],
        notif_env["h1"], notif_env["h3"], notif_env["prefix"], notif_env["db"],
    )

    # 本班正常
    ok = client.post("/api/notifications", headers=h1, json={
        "title": f"{prefix}-own", "content": "本班", "class_id": c1,
    })
    assert ok.status_code == 200, ok.text
    assert ok.json()["class_id"] == c1

    forbidden_payloads = [
        {"title": f"{prefix}-null", "content": "全校", "class_id": None},
        {"title": f"{prefix}-omitted", "content": "省略class_id"},  # 未传 class_id
        {"title": f"{prefix}-zero", "content": "哨兵0绕过", "class_id": 0},
        {"title": f"{prefix}-other", "content": "其他班", "class_id": c2},
        {"title": f"{prefix}-nonexistent", "content": "不存在班级", "class_id": 99999999},
    ]
    for payload in forbidden_payloads:
        r = client.post("/api/notifications", headers=h1, json=payload)
        assert r.status_code == 403, f"{payload} -> {r.status_code} {r.text}"
        assert isinstance(r.json()["detail"], str) and r.json()["detail"]

    # 无绑定班级的非 admin 一律拒绝
    for payload in (
        {"title": f"{prefix}-u3-none", "content": "无班发全校", "class_id": None},
        {"title": f"{prefix}-u3-c1", "content": "无班发c1", "class_id": c1},
    ):
        r = client.post("/api/notifications", headers=h3, json=payload)
        assert r.status_code == 403, r.text
        assert isinstance(r.json()["detail"], str) and r.json()["detail"]

    db.expire_all()
    # 数据库中不应产生任何非本班的越权通知（本校通知 class_id 为 None 且非 admin 创建）
    created = db.query(Notification).filter(Notification.title.like(f"{prefix}%")).all()
    assert len(created) == 1
    assert created[0].class_id == c1


def test_non_admin_update_scope_guard(notif_env):
    client, c1, c2, h1, h3, u1_id, u3_id, prefix, db = (
        notif_env["client"], notif_env["c1"], notif_env["c2"],
        notif_env["h1"], notif_env["h3"], notif_env["u1_id"], notif_env["u3_id"],
        notif_env["prefix"], notif_env["db"],
    )
    n = Notification(title=f"{prefix}-own-edit", content="原内容", class_id=c1, created_by=u1_id)
    legacy = Notification(title=f"{prefix}-u3-own", content="历史通知", class_id=None, created_by=u3_id)
    db.add_all([n, legacy])
    db.commit()
    nid = n.id
    legacy_id = legacy.id

    # 不传 class_id 只改内容：允许
    r1 = client.put(f"/api/notifications/{nid}", headers=h1, json={"title": f"{prefix}-own-edit-2"})
    assert r1.status_code == 200, r1.text
    assert r1.json()["title"] == f"{prefix}-own-edit-2"
    assert r1.json()["class_id"] == c1

    # 传本班 class_id：允许
    r2 = client.put(f"/api/notifications/{nid}", headers=h1, json={"class_id": c1, "content": "新内容"})
    assert r2.status_code == 200, r2.text
    assert r2.json()["class_id"] == c1

    # 其他班、0 哨兵、显式 null、无班用户改范围：一律 403
    for payload in (
        {"class_id": c2},
        {"class_id": 0},
        {"class_id": None},
        {"class_id": 99999999},
    ):
        r = client.put(f"/api/notifications/{nid}", headers=h1, json=payload)
        assert r.status_code == 403, f"{payload} -> {r.status_code} {r.text}"
        assert isinstance(r.json()["detail"], str) and r.json()["detail"]

    # 无班用户自己创建的通知：省略 class_id 改标题允许，改范围拒绝
    ok_u3 = client.put(f"/api/notifications/{legacy_id}", headers=h3, json={"title": f"{prefix}-u3-renamed"})
    assert ok_u3.status_code == 200, ok_u3.text
    assert ok_u3.json()["title"] == f"{prefix}-u3-renamed"
    no_u3 = client.put(f"/api/notifications/{legacy_id}", headers=h3, json={"class_id": c1})
    assert no_u3.status_code == 403, no_u3.text

    db.expire_all()
    row = db.query(Notification).filter(Notification.id == nid).one()
    assert row.class_id == c1
    assert row.title == f"{prefix}-own-edit-2"
    assert row.content == "新内容"


def test_non_creator_update_delete_still_forbidden_and_admin_allowed(notif_env):
    client, admin, c1, c2, h2, u1_id, prefix, db = (
        notif_env["client"], notif_env["admin"], notif_env["c1"], notif_env["c2"],
        notif_env["h2"], notif_env["u1_id"], notif_env["prefix"], notif_env["db"],
    )
    n = Notification(title=f"{prefix}-by-u1", content="u1 创建", class_id=c1, created_by=u1_id)
    n2 = Notification(title=f"{prefix}-by-u1-del", content="待删", class_id=c1, created_by=u1_id)
    db.add_all([n, n2])
    db.commit()

    # 同班非创建者改删仍拒绝（且优先于范围守卫）
    for payload in ({"title": f"{prefix}-hack"}, {"class_id": c2}, {"class_id": None}):
        r = client.put(f"/api/notifications/{n.id}", headers=h2, json=payload)
        assert r.status_code == 403, r.text
        assert r.json()["detail"] == "只能修改自己的通知"
    d = client.delete(f"/api/notifications/{n.id}", headers=h2)
    assert d.status_code == 403, d.text
    assert d.json()["detail"] == "只能删除自己的通知"

    # admin 可改他人通知范围、可删除
    au = client.put(f"/api/notifications/{n.id}", headers=admin, json={"title": f"{prefix}-admin-ok", "class_id": c2})
    assert au.status_code == 200, au.text
    assert au.json()["class_id"] == c2
    ad = client.delete(f"/api/notifications/{n.id}", headers=admin)
    assert ad.status_code == 200, ad.text
