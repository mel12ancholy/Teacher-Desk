"""系统设置持久化回归测试：batch-update upsert 与默认键幂等种子。"""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine, text

from app.models import SystemSetting

EXPECTED_DEFAULT_KEYS = {
    "system_name",
    "login_background",
    "system_logo",
    "system_intro",
    "copyright",
    "use_bing_background",
}


@pytest.fixture()
def clean_settings_table(db_session):
    snapshot = [
        (row.setting_key, row.setting_value, row.description)
        for row in db_session.query(SystemSetting).all()
    ]
    db_session.query(SystemSetting).delete()
    db_session.commit()
    try:
        yield db_session
    finally:
        db_session.rollback()
        db_session.query(SystemSetting).delete()
        for key, value, desc in snapshot:
            db_session.add(
                SystemSetting(setting_key=key, setting_value=value, description=desc)
            )
        db_session.commit()


def test_batch_update_upserts_missing_keys_and_persists(
    client, admin_headers, teacher_headers, clean_settings_table
):
    db = clean_settings_table
    assert db.query(SystemSetting).count() == 0

    payload = {
        "system_name": "新校务系统",
        "login_background": "data:image/png;base64,abc",
        "system_logo": "data:image/png;base64,logo",
        "system_intro": "简介",
        "copyright": "© 2026 School",
        "use_bing_background": False,
    }
    resp = client.post("/api/settings/batch-update", json=payload, headers=admin_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert set(body["updated"]) == set(payload)
    assert body["message"] == "成功更新 6 个设置项"

    db.expire_all()
    assert db.query(SystemSetting).count() == 6
    bing_row = (
        db.query(SystemSetting)
        .filter(SystemSetting.setting_key == "use_bing_background")
        .one()
    )
    assert bing_row.setting_value == "false"

    public = client.get("/api/settings/public")
    assert public.status_code == 200
    assert public.json()["system_name"] == "新校务系统"
    assert public.json()["use_bing_background"] is False

    second = client.post(
        "/api/settings/batch-update",
        json={"system_name": "再次改名", "extra_setting": "extra"},
        headers=admin_headers,
    )
    assert second.status_code == 200
    assert set(second.json()["updated"]) == {"system_name", "extra_setting"}
    db.expire_all()
    assert db.query(SystemSetting).count() == 7
    assert (
        db.query(SystemSetting)
        .filter(SystemSetting.setting_key == "system_name")
        .count()
        == 1
    )

    forbidden = client.post(
        "/api/settings/batch-update",
        json={"system_name": "非管理员"},
        headers=teacher_headers,
    )
    assert forbidden.status_code == 403


def test_seed_default_settings_is_idempotent_and_preserves_custom(clean_settings_table):
    from app.modules.settings.service import seed_default_settings

    db = clean_settings_table
    db.add(SystemSetting(setting_key="system_name", setting_value="自定义名称"))
    db.commit()

    seed_default_settings(db)
    seed_default_settings(db)
    db.commit()

    rows = {r.setting_key: r.setting_value for r in db.query(SystemSetting).all()}
    assert set(rows) == EXPECTED_DEFAULT_KEYS
    assert rows["system_name"] == "自定义名称"
    assert rows["use_bing_background"] == "true"


def test_init_database_seeds_settings_without_demo_defaults(tmp_path):
    from app.bootstrap import init_database

    data_dir = tmp_path / "fresh-data"
    init_database(data_dir=data_dir, seed_defaults=False, with_xlsx=False)
    engine = create_engine(f"sqlite:///{(data_dir / 'ddclass.db').as_posix()}")
    try:
        with engine.connect() as conn:
            rows = dict(
                conn.execute(
                    text("SELECT setting_key, setting_value FROM system_settings")
                ).all()
            )
    finally:
        engine.dispose()
    assert set(rows) == EXPECTED_DEFAULT_KEYS
    assert rows["system_name"] == "DD-CLASS 班级管理系统"
