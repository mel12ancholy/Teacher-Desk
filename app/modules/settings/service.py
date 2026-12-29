"""系统设置默认值种子与批量 upsert 服务（供 router、bootstrap 与启动流程复用）。"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.modules.settings.models import SystemSetting

DEFAULT_SYSTEM_SETTINGS: dict[str, str] = {
    "system_name": "DD-CLASS 班级管理系统",
    "login_background": "",
    "system_logo": "",
    "system_intro": "一个现代化的班级管理系统",
    "copyright": "© 2024 DD-CLASS",
    "use_bing_background": "true",
}


def serialize_setting_value(value: Any) -> Any:
    """布尔值统一落为 'true'/'false'，避免 String 列存成 '1'/'0' 导致开关误判。"""
    if isinstance(value, bool):
        return "true" if value else "false"
    return value


def seed_default_settings(db: Session) -> None:
    """幂等补齐缺失的默认系统设置键；已存在的键（含用户自定义值）绝不覆盖。"""
    existing = {row.setting_key for row in db.query(SystemSetting).all()}
    for key, default_value in DEFAULT_SYSTEM_SETTINGS.items():
        if key not in existing:
            db.add(SystemSetting(setting_key=key, setting_value=default_value))
    db.flush()


def upsert_system_settings(db: Session, settings: dict) -> list[str]:
    """批量写入设置：存在则更新、不存在则创建；返回成功写入的 key 列表（不 commit）。"""
    keys = list(settings.keys())
    if not keys:
        return []
    existing = {
        row.setting_key: row
        for row in db.query(SystemSetting)
        .filter(SystemSetting.setting_key.in_(keys))
        .all()
    }
    updated: list[str] = []
    for key in keys:
        value = serialize_setting_value(settings[key])
        row = existing.get(key)
        if row is None:
            row = SystemSetting(setting_key=key, setting_value=value)
            db.add(row)
        else:
            row.setting_value = value
        updated.append(key)
    db.flush()
    return updated
