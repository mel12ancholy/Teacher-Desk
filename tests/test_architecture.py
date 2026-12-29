"""Task 3 架构与基线契约测试

锁定内容：
1. OpenAPI/应用路由 (METHOD, path) 集合与 /api/ 路径集合严格等于迁移前基线（139 对）；
2. ORM 注册表数量与表名集合严格等于基线（26 张表），并在全新子进程中复核；
3. 20 个领域模块目录、包结构、APIRouter 实例齐全，旧扁平模块与 app/routers 已移除；
4. AST 级导入边界：无 app.routers、无跨域 .router 导入（app/main.py 除外）、
   service.py 不导入本域或他域 router；tests/ 与根 *.py 无已删除模块残留导入；
5. app.models / app.schemas 聚合导出全部原始类且归属到指定领域模块；
6. core.dependencies、scores.service、logs.service、core.security 共享接口齐全。
"""

from __future__ import annotations

import ast
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import typing

import pytest
from fastapi import APIRouter

PROJECT_ROOT = Path(__file__).resolve().parent.parent
APP_DIR = PROJECT_ROOT / "app"
BASELINE_PATH = PROJECT_ROOT / "tests" / "fixtures" / "api_and_model_baseline.json"

DOMAINS = (
    "auth", "users", "classes", "students", "subjects", "teachers", "semesters",
    "scores", "analytics", "dashboard", "attendance", "seating", "conduct",
    "points", "homework", "notifications", "parent", "settings", "logs", "page_access",
)

OLD_FLAT_PY_FILES = (
    "auth.py", "database.py", "permissions.py", "ratelimit.py", "scoring.py",
    "services.py", "config.py",
)

DELETED_MODULE_NAMES = {
    "auth", "database", "permissions", "ratelimit", "scoring", "services", "config",
}

MODEL_OWNERSHIP = {
    "users": ["User", "UserRole"],
    "classes": ["Class"],
    "students": ["Student", "Gender"],
    "subjects": ["Subject", "ClassSubject", "ExamTypeFullScore"],
    "scores": ["Score", "ExamFullScore", "GradeSubjectAverage"],
    "attendance": ["Attendance", "AttendanceStatus"],
    "semesters": ["Semester"],
    "logs": ["OperationLog"],
    "points": ["PointRule", "StudentPoint", "PointRecord", "PointItem", "PointExchange"],
    "settings": ["SystemSetting"],
    "homework": ["Homework"],
    "notifications": ["Notification", "NotificationRead"],
    "seating": ["SeatingChart"],
    "conduct": ["SummaryConductScore", "DetailConductScore"],
    "teachers": ["Teacher"],
    "page_access": ["PageAccessConfig"],
}

SCHEMA_OWNERSHIP = {
    "auth": ["LoginRequest", "ProfileUpdate", "Token", "TokenData"],
    "users": ["UserBase", "UserCreate", "UserResponse", "UserRole", "UserUpdate"],
    "classes": ["ClassCreate", "ClassResponse", "ClassUpdate"],
    "students": [
        "Gender", "StudentBase", "StudentCreate", "StudentListResponse",
        "StudentResponse", "StudentUpdate",
    ],
    "subjects": [
        "ClassSubjectCreate", "ClassSubjectResponse", "ClassSubjectUpdate",
        "ExamTypeFullScoreCreate", "ExamTypeFullScoreResponse",
        "SubjectCreate", "SubjectResponse", "SubjectUpdate",
    ],
    "scores": [
        "ExamFullScoreUpsert", "ScoreBase", "ScoreCreate",
        "ScoreListResponse", "ScoreResponse", "ScoreUpdate",
    ],
    "attendance": [
        "AttendanceBase", "AttendanceCreate", "AttendanceListResponse",
        "AttendanceResponse", "AttendanceStatus", "AttendanceUpdate",
    ],
    "dashboard": ["ClassRanking", "DashboardStats", "StudentRanking"],
    "semesters": ["SemesterCreate", "SemesterResponse", "SemesterUpdate"],
    "logs": ["OperationLogListResponse", "OperationLogResponse"],
    "points": [
        "PointAddRequest", "PointExchangeListResponse", "PointExchangeRequest",
        "PointExchangeResponse", "PointItemBase", "PointItemCreate",
        "PointItemResponse", "PointItemUpdate", "PointRankingResponse",
        "PointRecordListResponse", "PointRecordResponse", "PointRuleBase",
        "PointRuleCreate", "PointRuleResponse", "PointRuleUpdate",
        "PointStatsResponse", "StudentPointResponse",
    ],
    "settings": ["SystemSettingResponse", "SystemSettingUpdate", "SystemSettingsResponse"],
    "seating": ["SeatingChartResponse", "SeatingSaveRequest", "SeatingStudent"],
    "conduct": [
        "ConductDetailCreate", "ConductDetailResponse",
        "ConductDetailUpdate", "ConductSummaryResponse",
    ],
    "teachers": ["TeacherCreate", "TeacherResponse", "TeacherUpdate"],
    "homework": [
        "HomeworkBase", "HomeworkCreate", "HomeworkListResponse",
        "HomeworkResponse", "HomeworkUpdate",
    ],
    "notifications": [
        "NotificationBase", "NotificationCreate", "NotificationListResponse",
        "NotificationResponse", "NotificationUpdate",
    ],
    "page_access": [
        "MyPageAccessResponse", "PageAccessBatchUpdate",
        "PageAccessItem", "PageAccessResponse",
    ],
}

# 从删除前原始 app/models.py 与 app/schemas.py AST 快照硬编码（共 29 与 90 个类）
ALL_ORIGINAL_MODEL_NAMES = [
    "Attendance", "AttendanceStatus", "Class", "ClassSubject", "DetailConductScore",
    "ExamFullScore", "ExamTypeFullScore", "Gender", "GradeSubjectAverage", "Homework",
    "Notification", "NotificationRead", "OperationLog", "PageAccessConfig",
    "PointExchange", "PointItem", "PointRecord", "PointRule", "Score", "SeatingChart",
    "Semester", "Student", "StudentPoint", "Subject", "SummaryConductScore",
    "SystemSetting", "Teacher", "User", "UserRole",
]

ALL_ORIGINAL_SCHEMA_NAMES = [
    "AttendanceBase", "AttendanceCreate", "AttendanceListResponse", "AttendanceResponse",
    "AttendanceStatus", "AttendanceUpdate", "ClassCreate", "ClassRanking",
    "ClassResponse", "ClassSubjectCreate", "ClassSubjectResponse",
    "ClassSubjectUpdate", "ClassUpdate", "ConductDetailCreate", "ConductDetailResponse",
    "ConductDetailUpdate", "ConductSummaryResponse", "DashboardStats",
    "ExamFullScoreUpsert", "ExamTypeFullScoreCreate", "ExamTypeFullScoreResponse",
    "Gender", "HomeworkBase", "HomeworkCreate", "HomeworkListResponse",
    "HomeworkResponse", "HomeworkUpdate", "LoginRequest", "MyPageAccessResponse",
    "NotificationBase", "NotificationCreate", "NotificationListResponse",
    "NotificationResponse", "NotificationUpdate", "OperationLogListResponse",
    "OperationLogResponse", "PageAccessBatchUpdate", "PageAccessItem",
    "PageAccessResponse", "PointAddRequest", "PointExchangeListResponse",
    "PointExchangeRequest", "PointExchangeResponse", "PointItemBase",
    "PointItemCreate", "PointItemResponse", "PointItemUpdate",
    "PointRankingResponse", "PointRecordListResponse", "PointRecordResponse",
    "PointRuleBase", "PointRuleCreate", "PointRuleResponse", "PointRuleUpdate",
    "PointStatsResponse", "ProfileUpdate", "ScoreBase", "ScoreCreate",
    "ScoreListResponse", "ScoreResponse", "ScoreUpdate", "SeatingChartResponse",
    "SeatingSaveRequest", "SeatingStudent", "SemesterCreate", "SemesterResponse",
    "SemesterUpdate", "StudentBase", "StudentCreate", "StudentListResponse",
    "StudentPointResponse", "StudentRanking", "StudentResponse", "StudentUpdate",
    "SubjectCreate", "SubjectResponse", "SubjectUpdate", "SystemSettingResponse",
    "SystemSettingUpdate", "SystemSettingsResponse", "TeacherCreate", "TeacherResponse",
    "TeacherUpdate", "Token", "TokenData", "UserBase", "UserCreate", "UserResponse",
    "UserRole", "UserUpdate",
]

AUTH_FUNCTIONS = [
    "create_access_token", "get_current_active_user", "get_current_user",
    "get_password_hash", "verify_password",
]

SCORING_FUNCTIONS = [
    "_exam_date_key", "materialize_exam_full_scores", "normalize",
    "rate_band", "resolve_full_score",
]

SCORING_CONSTANTS = [
    "COMMON_EXAM_TYPES", "DEFAULT_FULL_SCORE", "EXCELLENT_RATE_LINE",
    "LOW_RATE_LINE", "PASS_RATE_LINE",
]

LOG_SERVICE_METHODS = [
    "log", "log_create", "log_delete", "log_export", "log_login", "log_update",
]


def _load_baseline() -> dict:
    assert BASELINE_PATH.is_file(), f"缺少基线 fixture: {BASELINE_PATH}"
    return json.loads(BASELINE_PATH.read_text(encoding="utf-8"))


def _extract_route_pairs(app) -> set[tuple[str, str]]:
    pairs: set[tuple[str, str]] = set()
    for route in app.routes:
        methods = getattr(route, "methods", None)
        if not methods:
            continue
        for method in methods:
            method_upper = method.upper()
            if method_upper in {"HEAD", "OPTIONS"}:
                continue
            pairs.add((method_upper, route.path))
    return pairs


def _module_package_and_name(file_path: Path) -> tuple[str, str]:
    rel = file_path.resolve().relative_to(PROJECT_ROOT.resolve())
    parts = list(rel.parts)
    parts[-1] = parts[-1][:-3]  # strip .py
    if parts[-1] == "__init__":
        parts = parts[:-1]
    package = ".".join(parts) if rel.name == "__init__.py" else ".".join(parts[:-1])
    return package, ".".join(parts)


def _resolve_import_from(file_path: Path, node: ast.ImportFrom) -> str:
    if not node.level:
        return node.module or ""
    package, _ = _module_package_and_name(file_path)
    pkg_parts = package.split(".") if package else []
    up = node.level - 1
    assert up <= len(pkg_parts), f"{file_path}: 相对导入超出顶层包: level={node.level}"
    base = pkg_parts[: len(pkg_parts) - up]
    mod_parts = node.module.split(".") if node.module else []
    return ".".join(base + mod_parts)


def _is_domain_router_target(module_name: str) -> bool:
    parts = module_name.split(".")
    return (
        len(parts) >= 4
        and parts[0] == "app"
        and parts[1] == "modules"
        and parts[3] == "router"
    )


def _is_stale_module_ref(module_name: str) -> bool:
    if module_name == "app.routers" or module_name.startswith("app.routers."):
        return True
    parts = module_name.split(".")
    return (
        len(parts) == 2
        and parts[0] == "app"
        and parts[1] in DELETED_MODULE_NAMES
    )


def test_openapi_routes_match_baseline():
    baseline = _load_baseline()
    assert len(baseline["routes"]) == 139
    assert len(baseline["tables"]) == 26

    from app.main import app

    actual_pairs = _extract_route_pairs(app)
    expected_pairs = {(m.upper(), p) for m, p in baseline["routes"]}
    assert len(actual_pairs) == 139
    assert actual_pairs == expected_pairs, (
        f"缺失路由: {sorted(expected_pairs - actual_pairs)}\n"
        f"多余路由: {sorted(actual_pairs - expected_pairs)}"
    )

    actual_api_paths = {p for _, p in actual_pairs if p.startswith("/api/")}
    expected_api_paths = {p for _, p in expected_pairs if p.startswith("/api/")}
    assert actual_api_paths == expected_api_paths


def test_all_26_tables_registered():
    import app.models  # noqa: F401  确保通过聚合包注册全部 ORM 模型
    from app.core.database import Base

    baseline = _load_baseline()
    assert sorted(Base.metadata.tables) == baseline["tables"]
    assert len(Base.metadata.tables) == 26

    # 在全新 Python 子进程中复核（避免当前进程 sys.modules 缓存掩盖注册问题），
    # 使用内存 SQLite 与测试密钥，绝不触碰真实 ddclass.db 或 .env 配置。
    expected_tables = baseline["tables"]
    expected_pairs = sorted((m.upper(), p) for m, p in baseline["routes"])
    code = (
        "import json\n"
        "from app.core.database import Base\n"
        "import app.models\n"
        "from app.main import app\n"
        "pairs = set()\n"
        "for r in app.routes:\n"
        "    ms = getattr(r, 'methods', None)\n"
        "    if ms:\n"
        "        for m in ms:\n"
        "            if m.upper() not in ('HEAD', 'OPTIONS'):\n"
        "                pairs.add((m.upper(), r.path))\n"
        "expected_tables = json.loads(" + repr(json.dumps(expected_tables)) + ")\n"
        "expected_pairs = [tuple(x) for x in json.loads(" + repr(json.dumps(expected_pairs)) + ")]\n"
        "assert sorted(Base.metadata.tables) == expected_tables, sorted(Base.metadata.tables)\n"
        "assert pairs == set(expected_pairs), (len(pairs), sorted(pairs - set(expected_pairs)))\n"
        "print('fresh subprocess OK:', len(pairs), 'routes,', len(Base.metadata.tables), 'tables')\n"
    )
    env = os.environ.copy()
    env["DATABASE_URL"] = "sqlite:///:memory:"
    env["SECRET_KEY"] = "test-secret-key-for-pytest-only-do-not-use-in-prod"
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=str(PROJECT_ROOT),
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=60,
    )
    assert result.returncode == 0, result.stderr
    assert "fresh subprocess OK: 139 routes, 26 tables" in result.stdout


def test_domain_directories_and_routers_exist():
    for domain in DOMAINS:
        pkg_dir = APP_DIR / "modules" / domain
        assert pkg_dir.is_dir(), f"缺少领域目录: {pkg_dir}"
        assert (pkg_dir / "__init__.py").is_file(), f"缺少 __init__.py: {pkg_dir}"
        assert (pkg_dir / "router.py").is_file(), f"缺少 router.py: {pkg_dir}"
        mod = importlib.import_module(f"app.modules.{domain}.router")
        assert hasattr(mod, "router"), f"app.modules.{domain}.router 未导出 router"
        assert isinstance(mod.router, APIRouter), f"{domain}.router 不是 APIRouter 实例"

    assert not (APP_DIR / "routers").exists(), "旧 app/routers 目录仍存在"

    for fname in OLD_FLAT_PY_FILES:
        assert not (APP_DIR / fname).exists(), f"旧扁平文件仍存在: app/{fname}"

    assert not (APP_DIR / "models.py").exists(), "旧 app/models.py 未删除"
    assert not (APP_DIR / "schemas.py").exists(), "旧 app/schemas.py 未删除"
    assert (APP_DIR / "models").is_dir() and (APP_DIR / "models" / "__init__.py").is_file()
    assert (APP_DIR / "schemas").is_dir() and (APP_DIR / "schemas" / "__init__.py").is_file()

    # 核心模块存在且可导入
    for mod_name in (
        "app.core", "app.core.config", "app.core.database", "app.core.security",
        "app.core.permissions", "app.core.ratelimit", "app.core.dependencies",
    ):
        assert importlib.import_module(mod_name) is not None


def test_import_boundaries_ast_scan():
    assert APP_DIR.is_dir()
    violations: list[str] = []
    main_router_imports: set[str] = set()
    main_path = APP_DIR / "main.py"

    for py_file in sorted(APP_DIR.rglob("*.py")):
        rel_str = py_file.relative_to(PROJECT_ROOT).as_posix()
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))

        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom):
                target = _resolve_import_from(py_file, node)
                if _is_stale_module_ref(target):
                    violations.append(f"{rel_str}:{node.lineno} 残留旧模块导入: {target}")
                # from app.modules.<d> import router
                router_target = None
                if _is_domain_router_target(target):
                    router_target = target
                else:
                    parts = target.split(".")
                    if len(parts) == 3 and parts[:2] == ["app", "modules"]:
                        for alias in node.names:
                            if alias.name == "router":
                                router_target = f"{target}.router"
                if router_target is not None:
                    is_main_allowed = (py_file == main_path and node.level == 0)
                    if not is_main_allowed:
                        violations.append(
                            f"{rel_str}:{node.lineno} 非 main.py 导入 router 模块: "
                            f"{router_target} (level={node.level}, module={node.module})"
                        )
                    elif py_file == main_path:
                        main_router_imports.add(router_target)
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    name = alias.name
                    if _is_stale_module_ref(name):
                        violations.append(f"{rel_str}:{node.lineno} 残留旧模块导入: {name}")
                    if _is_domain_router_target(name) and py_file != main_path:
                        violations.append(f"{rel_str}:{node.lineno} 非 main.py 导入 router: {name}")

    expected_main_imports = {f"app.modules.{d}.router" for d in DOMAINS}
    assert expected_main_imports.issubset(main_router_imports), (
        f"app/main.py 缺少领域 router 显式导入: {sorted(expected_main_imports - main_router_imports)}"
    )
    assert not violations, "架构导入边界违规:\n" + "\n".join(violations)


def test_no_stale_imports_in_tests_and_root_scripts():
    stale_text_re = re.compile(
        r"(?:from\s+app\.(?:routers\b|auth\b|database\b|permissions\b|ratelimit\b|config\b|scoring\b|services\b)"
        r"|import\s+app\.(?:routers\b|auth\b|database\b|permissions\b|ratelimit\b|config\b|scoring\b|services\b)"
        r"|from\s+app\s+import\s+(?:routers|auth|database|permissions|ratelimit|config|scoring|services)\b)"
    )
    # 匹配子进程 -c 字符串中残留的旧式模块导入语句
    stale_cmd_re = re.compile(
        r"import\s+app\.(?:routers\b|auth\b|database\b|permissions\b|ratelimit\b|config\b|scoring\b|services\b)"
    )

    files = list((PROJECT_ROOT / "tests").rglob("*.py")) + list(PROJECT_ROOT.glob("*.py"))
    files += list((APP_DIR / "alembic").rglob("*.py"))
    problems: list[str] = []

    for f in sorted(set(files)):
        if "__pycache__" in f.parts:
            continue
        text = f.read_text(encoding="utf-8")
        rel = f.relative_to(PROJECT_ROOT).as_posix()
        if stale_text_re.search(text):
            problems.append(f"{rel}: 文本匹配到旧模块导入: {stale_text_re.search(text).group(0)!r}")
        tree = ast.parse(text, filename=str(f))
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom):
                target = _resolve_import_from(f, node)
                if _is_stale_module_ref(target):
                    problems.append(f"{rel}:{node.lineno} 导入旧模块 {target}")
                if node.module == "app" and node.level in (0, 1):
                    for alias in node.names:
                        if alias.name in DELETED_MODULE_NAMES or alias.name == "routers":
                            problems.append(f"{rel}:{node.lineno} from app import {alias.name}")
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    if _is_stale_module_ref(alias.name):
                        problems.append(f"{rel}:{node.lineno} import {alias.name}")
            elif isinstance(node, ast.Constant) and isinstance(node.value, str):
                if stale_cmd_re.search(node.value):
                    problems.append(
                        f"{rel}:{node.lineno} 字符串命令中引用旧模块: {node.value!r}"
                    )

    assert not problems, "发现已删除旧模块的残留引用:\n" + "\n".join(problems)


def test_model_and_schema_aggregators_and_ownership():
    import app.models as models_agg
    import app.schemas as schemas_agg

    expected_model_flat = sorted(n for names in MODEL_OWNERSHIP.values() for n in names)
    expected_schema_flat = sorted(n for names in SCHEMA_OWNERSHIP.values() for n in names)
    assert sorted(ALL_ORIGINAL_MODEL_NAMES) == expected_model_flat
    assert sorted(ALL_ORIGINAL_SCHEMA_NAMES) == expected_schema_flat

    for name in ALL_ORIGINAL_MODEL_NAMES:
        assert hasattr(models_agg, name), f"app.models 缺少 {name}"
        assert isinstance(getattr(models_agg, name), type), f"app.models.{name} 不是类"

    for name in ALL_ORIGINAL_SCHEMA_NAMES:
        assert hasattr(schemas_agg, name), f"app.schemas 缺少 {name}"
        assert isinstance(getattr(schemas_agg, name), type), f"app.schemas.{name} 不是类"

    for domain, names in MODEL_OWNERSHIP.items():
        mod = importlib.import_module(f"app.modules.{domain}.models")
        for name in names:
            cls = getattr(mod, name)
            assert getattr(models_agg, name) is cls, f"{name} 聚合导出与领域模块不一致"
            assert cls.__module__ == f"app.modules.{domain}.models", (
                f"{name}.__module__ == {cls.__module__}，预期 app.modules.{domain}.models"
            )

    for domain, names in SCHEMA_OWNERSHIP.items():
        mod = importlib.import_module(f"app.modules.{domain}.schemas")
        for name in names:
            cls = getattr(mod, name)
            assert getattr(schemas_agg, name) is cls, f"{name} 聚合导出与领域模块不一致"
            assert cls.__module__ == f"app.modules.{domain}.schemas", (
                f"{name}.__module__ == {cls.__module__}，预期 app.modules.{domain}.schemas"
            )

    from app.modules.scores.schemas import ScoreResponse
    from app.modules.dashboard.schemas import DashboardStats
    recent_args = typing.get_args(DashboardStats.model_fields["recent_scores"].annotation)
    assert recent_args == (ScoreResponse,)


def test_shared_dependencies_scoring_logs_and_security_exports():
    from datetime import date, datetime

    import app.core.dependencies as deps
    from app.modules.classes import router as classes_router_mod

    assert callable(deps.get_accessible_class_ids)
    assert classes_router_mod.get_accessible_class_ids is deps.get_accessible_class_ids, (
        "classes/router.py 未复用 app.core.dependencies.get_accessible_class_ids"
    )

    scoring = importlib.import_module("app.modules.scores.service")
    for fname in SCORING_FUNCTIONS:
        assert callable(getattr(scoring, fname, None)), f"scores.service 缺少函数 {fname}"
    for cname in SCORING_CONSTANTS:
        assert hasattr(scoring, cname), f"scores.service 缺少常量 {cname}"

    assert scoring._exam_date_key(datetime(2026, 10, 1, 12, 30)) == date(2026, 10, 1)
    assert scoring._exam_date_key("2026-10-01") == date(2026, 10, 1)
    assert scoring._exam_date_key(None) is None
    assert scoring._exam_date_key("not-a-date") is None
    assert scoring.rate_band(90, 100) == "excellent"
    assert scoring.rate_band(60, 100) == "pass"
    assert scoring.rate_band(30, 100) == "low"
    assert scoring.normalize(50, 100) == 50.0

    logs_service = importlib.import_module("app.modules.logs.service")
    assert hasattr(logs_service, "LogService")
    for mname in LOG_SERVICE_METHODS:
        assert callable(getattr(logs_service.LogService, mname, None)), f"LogService 缺少 {mname}"

    import app.core.security as security
    for fname in AUTH_FUNCTIONS:
        assert callable(getattr(security, fname, None)), f"core.security 缺少函数 {fname}"
    assert hasattr(security, "pwd_context") and hasattr(security, "oauth2_scheme")
