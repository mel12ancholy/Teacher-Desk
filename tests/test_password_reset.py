"""管理员重置密码：随机临时密码（P0-4 加固项回归）"""

import uuid


def _create_user(client, admin_headers):
    username = f"reset_{uuid.uuid4().hex[:8]}"
    r = client.post("/api/users", headers=admin_headers, json={
        "username": username,
        "password": "old-password-123",
        "real_name": "重置测试用户",
        "role": "teacher",
    })
    assert r.status_code == 200, r.text
    return username, r.json()["id"]


def test_reset_returns_random_password_and_it_works(client, admin_headers):
    username, user_id = _create_user(client, admin_headers)

    r = client.put(f"/api/users/{user_id}/reset-password", headers=admin_headers)
    assert r.status_code == 200, r.text
    body = r.json()
    new_password = body["new_password"]

    # 随机密码形态：10 位、无易混淆字符、不等于历史固定值
    assert len(new_password) == 10
    assert new_password != "123456789"
    assert not (set(new_password) & set("0O1lI"))

    # 旧密码失效，新密码可登录
    assert client.post("/api/auth/login",
                       data={"username": username, "password": "old-password-123"}).status_code == 401
    assert client.post("/api/auth/login",
                       data={"username": username, "password": new_password}).status_code == 200


def test_two_resets_produce_different_passwords(client, admin_headers):
    _, user_id = _create_user(client, admin_headers)
    p1 = client.put(f"/api/users/{user_id}/reset-password", headers=admin_headers).json()["new_password"]
    p2 = client.put(f"/api/users/{user_id}/reset-password", headers=admin_headers).json()["new_password"]
    assert p1 != p2


def test_reset_forbidden_for_non_admin(client, teacher_headers):
    r = client.put("/api/users/1/reset-password", headers=teacher_headers)
    assert r.status_code == 403
