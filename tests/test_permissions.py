"""权限判断统一模块（P1-2 重构项回归）"""

from types import SimpleNamespace

from app.core.permissions import is_admin, is_class_teacher, is_staff, is_teacher


def _user(role):
    return SimpleNamespace(role=role)


def test_is_admin_matches_exact_and_case_insensitive():
    assert is_admin(_user("admin")) is True
    assert is_admin(_user("Admin")) is True
    assert is_admin(_user("ADMIN")) is True
    assert is_admin(_user("class_teacher")) is False
    assert is_admin(_user("teacher")) is False


def test_is_teacher_is_strict_not_staff():
    """is_teacher 只匹配任课教师，不含管理员/班主任（历史上的歧义语义已拆分）"""
    assert is_teacher(_user("teacher")) is True
    assert is_teacher(_user("admin")) is False
    assert is_teacher(_user("class_teacher")) is False


def test_is_staff_covers_all_three_roles():
    for role in ("admin", "class_teacher", "teacher"):
        assert is_staff(_user(role)) is True, role
    assert is_staff(_user("student")) is False
    assert is_staff(_user("other")) is False


def test_none_or_whitespace_role_is_safe():
    assert is_admin(_user(None)) is False
    assert is_staff(_user(None)) is False
    assert is_admin(_user("  ")) is False
    assert is_staff(_user("  ")) is False
    assert is_class_teacher(_user(" class_teacher ")) is True
