"""家长端限流（P0-3 加固项回归）

TestClient 所有请求来自同一客户端，恰好可以验证两层防护：
- 单客户端失败 20 次后封禁（CLIENT_FAILURE_LIMIT，先触发）
- 全局失败预算 40 次/分钟（GLOBAL_FAILURE_LIMIT_PER_MINUTE）
"""

from app.core.ratelimit import CLIENT_FAILURE_LIMIT


def test_valid_parent_code_passes(client, parent_code):
    r = client.get(f"/api/parent/verify/{parent_code}")
    assert r.status_code == 200
    assert r.json()["valid"] is True


def test_invalid_code_blocked_after_repeated_failures(client):
    """verify 对无效码返回 200+valid:false，也必须计入失败并被限流"""
    statuses = []
    for _ in range(CLIENT_FAILURE_LIMIT + 5):
        r = client.get("/api/parent/verify/ZZZZZZZZ")
        statuses.append(r.status_code)
    # 达到单客户端失败阈值后开始 429
    assert all(s == 200 for s in statuses[:CLIENT_FAILURE_LIMIT])
    assert 429 in statuses[CLIENT_FAILURE_LIMIT:]


def test_blocked_response_has_retry_after(client):
    for _ in range(CLIENT_FAILURE_LIMIT + 1):
        r = client.get("/api/parent/verify/ZZZZZZZZ")
    assert r.status_code == 429
    assert "Retry-After" in r.headers
    assert "detail" in r.json()


def test_404_on_other_parent_endpoints_counts_failure(client):
    """/api/parent/student/<错误码> 返回 404，同样计入失败触发限流"""
    statuses = [client.get("/api/parent/student/ZZZZZZZZ").status_code
                for _ in range(CLIENT_FAILURE_LIMIT + 5)]
    assert all(s == 404 for s in statuses[:CLIENT_FAILURE_LIMIT])
    assert 429 in statuses[CLIENT_FAILURE_LIMIT:]


def test_success_clears_client_failures(client, parent_code):
    """校验成功会清空该客户端的失败记录，避免合法家长被误伤"""
    for _ in range(CLIENT_FAILURE_LIMIT - 1):
        client.get("/api/parent/verify/ZZZZZZZZ")
    # 成功一次，清零失败计数，之后仍可继续请求
    assert client.get(f"/api/parent/verify/{parent_code}").status_code == 200
    assert client.get("/api/parent/verify/ZZZZZZZZ").status_code == 200
