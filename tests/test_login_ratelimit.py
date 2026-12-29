"""登录接口限流 + register 接口封堵（安全加固回归）"""

import uuid

from app.core.ratelimit import LOGIN_FAILURE_LIMIT


def _try_login(client, password="wrong-password"):
    return client.post("/api/auth/login", data={"username": "admin", "password": password})


def test_failed_logins_blocked_after_threshold(client):
    """连续登录失败达到阈值后返回 429（防密码暴力猜测）"""
    statuses = [_try_login(client).status_code for _ in range(LOGIN_FAILURE_LIMIT + 3)]
    # 前 LOGIN_FAILURE_LIMIT 次正常返回 401，之后开始 429
    assert all(s == 401 for s in statuses[:LOGIN_FAILURE_LIMIT])
    assert 429 in statuses[LOGIN_FAILURE_LIMIT:]


def test_blocked_login_has_retry_after(client):
    for _ in range(LOGIN_FAILURE_LIMIT + 1):
        r = _try_login(client)
    assert r.status_code == 429
    assert "Retry-After" in r.headers


def test_successful_login_clears_failures(client):
    """登录成功清空失败计数，合法用户不会被误封"""
    for _ in range(LOGIN_FAILURE_LIMIT - 1):
        _try_login(client)
    assert _try_login(client, password="admin123").status_code == 200
    # 失败计数已清零，错误密码仍返回 401 而不是 429
    assert _try_login(client).status_code == 401


def test_correct_password_within_limit_still_works(client, admin_headers):
    """限流不影响正常登录（远低于每分钟配额）"""
    r = client.post("/api/auth/login", data={"username": "admin", "password": "admin123"})
    assert r.status_code == 200
    assert r.json()["access_token"]


# ---------------- register 接口封堵 ----------------


def test_register_requires_authentication(client):
    """未登录不能再自助注册（历史版本可无认证创建任意角色用户）"""
    r = client.post("/api/auth/register", json={
        "username": f"ghost_{uuid.uuid4().hex[:8]}",
        "password": "password-123",
        "real_name": "匿名注册者",
        "role": "admin",
    })
    assert r.status_code == 401


def test_register_forbidden_for_non_admin(client, teacher_headers):
    r = client.post("/api/auth/register", headers=teacher_headers, json={
        "username": f"teacher_create_{uuid.uuid4().hex[:8]}",
        "password": "password-123",
        "real_name": "普通用户创建",
        "role": "teacher",
    })
    assert r.status_code == 403


def test_register_allows_admin(client, admin_headers):
    username = f"admin_create_{uuid.uuid4().hex[:8]}"
    r = client.post("/api/auth/register", headers=admin_headers, json={
        "username": username,
        "password": "password-123",
        "real_name": "管理员创建",
        "role": "teacher",
    })
    assert r.status_code == 200
    assert r.json()["username"] == username
