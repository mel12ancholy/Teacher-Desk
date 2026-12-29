import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from app import __version__
from app.core.config import settings as app_settings
from app.core.database import engine, Base, SessionLocal
from app.core.spa import SPAStaticFiles, SPAStaticMount, RESERVED_FIRST_SEGMENTS
from app.models import Subject
import app.models  # noqa: F401  聚合导入全部 ORM 模型后再 create_all
from app.core.ratelimit import LoginRateLimitMiddleware, ParentRateLimitMiddleware
from app.modules.auth.router import router as auth_router
from app.modules.classes.router import router as classes_router
from app.modules.students.router import router as students_router
from app.modules.scores.router import router as scores_router
from app.modules.attendance.router import router as attendance_router
from app.modules.dashboard.router import router as dashboard_router
from app.modules.subjects.router import router as subjects_router
from app.modules.users.router import router as users_router
from app.modules.semesters.router import router as semesters_router
from app.modules.logs.router import router as logs_router
from app.modules.points.router import router as points_router
from app.modules.settings.router import router as settings_router
from app.modules.settings.service import seed_default_settings
from app.modules.homework.router import router as homework_router
from app.modules.notifications.router import router as notifications_router
from app.modules.parent.router import router as parent_router
from app.modules.analytics.router import router as analytics_router
from app.modules.seating.router import router as seating_router
from app.modules.conduct.router import router as conduct_router
from app.modules.teachers.router import router as teachers_router
from app.modules.page_access.router import router as page_access_router


def seed_standard_subjects():
    """初始化标准科目底表：仅补充缺失的标准科目，不改动已有数据"""
    standard_subjects = ["语文", "数学", "英语", "生物", "地理", "道德与法治", "历史", "体", "音", "美", "信", "口", "书"]
    db = SessionLocal()
    try:
        existing = {s.name for s in db.query(Subject).all()}
        added = False
        for name in standard_subjects:
            if name not in existing:
                db.add(Subject(name=name))
                added = True
        if added:
            db.commit()
    except Exception as e:
        db.rollback()
        print(f"初始化标准科目失败: {e}")
    finally:
        db.close()


def seed_system_settings() -> None:
    """幂等补齐默认系统设置键，不覆盖用户已保存的值。"""
    db = SessionLocal()
    try:
        seed_default_settings(db)
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"初始化默认系统设置失败: {e}")
    finally:
        db.close()


def _build_cors_origins() -> list:
    """允许的跨域来源：SERVER_IP / localhost / 127.0.0.1 下两个前端端口 + .env 追加项。

    日常单端口部署时前端与 API 同源，CORS 不参与；此项仅覆盖开发期跨端口直连场景。
    """
    origins = set()
    for host in {app_settings.SERVER_IP, "localhost", "127.0.0.1"}:
        if host and host.strip():
            origins.add(f"http://{host.strip()}:{app_settings.FRONTEND_PORT}")
            origins.add(f"http://{host.strip()}:{app_settings.PARENT_PORT}")
    for extra in app_settings.CORS_ORIGINS.split(","):
        if extra.strip():
            origins.add(extra.strip())
    return sorted(origins)


def _resolve_static_dirs(static_dir: str | Path | None) -> tuple[Path, Path, Path, Path]:
    """返回 (web_dir, web_index, parent_dir, parent_index)。

    优先识别 <static_dir>/web/index.html（规范内嵌布局 static/web + static/parent）；
    若不存在则兼容扁平布局 <static_dir>/index.html（parent 仍取 <static_dir>/parent）。
    """
    if static_dir is not None and static_dir is not False:
        base = Path(static_dir)
    else:
        env_static = os.environ.get("TEACHER_DESK_STATIC_DIR")
        base = Path(env_static) if env_static else Path(__file__).resolve().parent / "static"

    nested_web = base / "web"
    if (nested_web / "index.html").is_file():
        web_dir = nested_web
    else:
        web_dir = base
    parent_dir = base / "parent"
    return web_dir, web_dir / "index.html", parent_dir, parent_dir / "index.html"


def create_app(static_dir: str | Path | None = None) -> FastAPI:
    """构建 FastAPI 应用：挂载全部领域 API，并在末尾按存在性挂载 SPA 静态目录。

    - static_dir 默认取 TEACHER_DESK_STATIC_DIR 或 Path(__file__).parent / 'static'；
    - 传 False 或设 TEACHER_DESK_NO_UI=1 时不挂载 SPA，GET / 返回原始 JSON；
    - 无内嵌 index.html 时同样回退原始 JSON，不注册额外 method/path 路由对。
    """
    Base.metadata.create_all(bind=engine)
    seed_standard_subjects()
    seed_system_settings()

    application = FastAPI(
        title="班级管理系统 API",
        description="轻量化班级管理系统后端API",
        version=__version__,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=_build_cors_origins(),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.add_middleware(ParentRateLimitMiddleware)
    application.add_middleware(LoginRateLimitMiddleware)

    application.include_router(auth_router)
    application.include_router(classes_router)
    application.include_router(students_router)
    application.include_router(scores_router)
    application.include_router(attendance_router)
    application.include_router(dashboard_router)
    application.include_router(subjects_router)
    application.include_router(users_router)
    application.include_router(semesters_router)
    application.include_router(logs_router)
    application.include_router(points_router)
    application.include_router(settings_router)
    application.include_router(homework_router)
    application.include_router(notifications_router)
    application.include_router(parent_router)
    application.include_router(analytics_router)
    application.include_router(seating_router)
    application.include_router(conduct_router)
    application.include_router(teachers_router)
    application.include_router(page_access_router)

    web_dir, web_index, parent_dir, parent_index = _resolve_static_dirs(static_dir)
    no_ui_env = os.environ.get("TEACHER_DESK_NO_UI", "").strip().lower() in {"1", "true", "yes", "on"}
    ui_enabled = (static_dir is not False) and not no_ui_env

    @application.get("/")
    def root():
        if ui_enabled and web_index.is_file():
            return FileResponse(str(web_index))
        return {"message": "班级管理系统 API", "status": "running"}

    @application.get("/health")
    def health_check():
        return {"status": "healthy"}

    @application.get("/api/bing-background")
    def get_bing_background():
        """获取Bing每日一图"""
        import httpx
        try:
            response = httpx.get(
                "https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=zh-CN",
                timeout=10.0
            )
            data = response.json()
            if data.get("images") and len(data["images"]) > 0:
                image_url = "https://www.bing.com" + data["images"][0]["url"]
                return {"url": image_url}
        except Exception as e:
            print(f"获取Bing背景失败: {e}")
        return {"url": ""}

    # SPA 静态挂载必须位于全部 API/文档/健康检查路由之后（使用 Mount 而非 Route，不增加 method/path 对）。
    if ui_enabled:
        if parent_index.is_file():
            application.router.routes.append(
                SPAStaticMount(
                    "/parent",
                    app=SPAStaticFiles(directory=str(parent_dir), html=True),
                    name="parent-spa",
                )
            )
        if web_index.is_file():
            web_reserved = RESERVED_FIRST_SEGMENTS | frozenset({"parent"})
            application.router.routes.append(
                SPAStaticMount(
                    "/",
                    app=SPAStaticFiles(
                        directory=str(web_dir), html=True, reserved_prefixes=web_reserved
                    ),
                    name="web-spa",
                )
            )

    return application


app = create_app()
