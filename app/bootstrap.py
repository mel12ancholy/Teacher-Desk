"""运行时 .env 生成与数据库初始化/种子逻辑。

注意：本模块顶层只允许 stdlib 与 pathlib/secrets 等基础模块，绝不顶层 import
`app.core.config`、`app.core.database` 或 ORM 模型 —— CLI 必须先完成 ensure_runtime_env
与环境变量绑定，再导入配置与数据库组件。
"""

from __future__ import annotations

from datetime import date
import os
from pathlib import Path
import secrets
from typing import Any

# ==================== 种子配置（保持原 run.py 值） ====================
CLASS_NAME = "管理班级"        # 种子班级名称（对应 七下期末.xlsx 中 班级=9 的学生）
CLASS_GRADE = 7                # 七年级
SEMESTER_NAME = "2026-2"       # 成绩所属学期
SEMESTER_YEAR = 2026
EXAM_TYPE = "期末考试"
EXAM_DATE = date(2026, 6, 30)

# 计分科目（xlsx 中有数值成绩的列）与展示科目（仅等级，不计分）
SCORE_SUBJECTS = ["语文", "数学", "英语", "生物", "地理", "道德与法治", "历史", "体"]
GRADE_ONLY_SUBJECTS = ["音", "美", "信", "口", "书"]
STANDARD_SUBJECTS = SCORE_SUBJECTS + GRADE_ONLY_SUBJECTS


def ensure_runtime_env(
    data_dir: Path,
    env_file: Path | None = None,
    backend_port: int = 8001,
    frontend_port: int = 3000,
    parent_port: int = 5174,
) -> Path:
    """确保目标 dotenv 存在；不存在或为空时原子生成强 SECRET_KEY 与默认 SQLite 配置。

    已存在且非空的文件绝不覆盖（幂等，不轮换密钥、不覆盖用户自定义项）。
    返回实际 dotenv 路径（Path）。
    """
    data_path = Path(data_dir).expanduser().resolve()
    data_path.mkdir(parents=True, exist_ok=True)

    target = Path(env_file).expanduser().resolve() if env_file is not None else data_path / ".env"
    target.parent.mkdir(parents=True, exist_ok=True)

    if target.exists() and target.stat().st_size > 0:
        return target

    db_posix = (data_path / "ddclass.db").as_posix()
    content = f"""# Teacher Desk runtime configuration (auto-generated)
# Default uses zero-dependency SQLite; switch DATABASE_URL to PostgreSQL for production if needed.
SERVER_IP=127.0.0.1

BACKEND_HOST=0.0.0.0
BACKEND_PORT={int(backend_port)}
FRONTEND_HOST=0.0.0.0
FRONTEND_PORT={int(frontend_port)}
PARENT_HOST=0.0.0.0
PARENT_PORT={int(parent_port)}

DATABASE_URL=sqlite:///{db_posix}

SECRET_KEY={secrets.token_hex(32)}
ACCESS_TOKEN_EXPIRE_MINUTES=1440

CORS_ORIGINS=

PUBLIC_ACCESS=false
CPOLAR_AUTHTOKEN=
"""
    tmp_path = target.with_name(f".{target.name}.{os.getpid()}.{secrets.token_hex(6)}.tmp")
    try:
        with open(tmp_path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(content)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, target)
    finally:
        try:
            if tmp_path.exists():
                tmp_path.unlink()
        except OSError:
            pass

    try:
        os.chmod(target, 0o600)
    except OSError:
        pass
    return target


def _script_location() -> str:
    return str(Path(__file__).resolve().parent / "alembic")


def _alembic_config(database_url: str | None = None):
    from alembic.config import Config as AlembicConfig

    cfg = AlembicConfig()  # 不依赖外部 alembic.ini（config_file_name 为 None）
    cfg.set_main_option("script_location", _script_location())
    if database_url:
        cfg.set_main_option("sqlalchemy.url", database_url)
    return cfg


def _run_alembic(action: str, cfg=None, database_url: str | None = None) -> None:
    """程序化执行 alembic upgrade / stamp 到指定数据库 URL。"""
    try:
        from alembic import command as alembic_command
    except ImportError as exc:
        raise RuntimeError("缺少 alembic 依赖（数据库迁移），请执行: pip install -r requirements.txt") from exc

    if cfg is None:
        cfg = _alembic_config(database_url)

    prev = os.environ.get("ALEMBIC_DATABASE_URL")
    if database_url:
        os.environ["ALEMBIC_DATABASE_URL"] = database_url
    try:
        if action == "upgrade":
            alembic_command.upgrade(cfg, "head")
        else:
            alembic_command.stamp(cfg, "head")
    finally:
        if prev is None:
            os.environ.pop("ALEMBIC_DATABASE_URL", None)
        else:
            os.environ["ALEMBIC_DATABASE_URL"] = prev


def _alembic_state(engine: Any) -> str:
    """判断数据库与 alembic 的关系："managed"（已登记且版本可识别）或 "legacy"。"""
    from alembic.script import ScriptDirectory
    from sqlalchemy import inspect, text

    cfg = _alembic_config()
    known = {rev.revision for rev in ScriptDirectory.from_config(cfg).walk_revisions()}

    if "alembic_version" not in inspect(engine).get_table_names():
        return "legacy"
    with engine.connect() as conn:
        stored = [row[0] for row in conn.execute(text("SELECT version_num FROM alembic_version"))]
    if stored and stored[0] in known:
        return "managed"
    return "legacy"


def _resolve_database_url(
    data_dir: Path | None,
    *,
    database_url: str | None = None,
    env_file: str | Path | None = None,
) -> str:
    """解析本次 init_database 的目标数据库 URL（绝不误用进程残留 DATABASE_URL 作为显式 data_dir 目标）。

    优先级：
    1. 显式传入的 database_url 参数（CLI 传入其新鲜 Settings() 解析出的目标 URL）；
    2. data_dir 显式给出时：目标 dotenv（env_file 或 `<data_dir>/.env`）经 python-dotenv `dotenv_values`
       读取 DATABASE_URL，缺省回退 `sqlite:///<data_dir.resolve()>/ddclass.db`；从不读取 os.environ['DATABASE_URL']；
    3. data_dir 为 None：用新实例化的 Settings()（原生 env > dotenv > 默认优先级）解析。
    """
    if database_url and str(database_url).strip():
        return str(database_url).strip()

    if data_dir is not None:
        from dotenv import dotenv_values

        dd = Path(data_dir).expanduser().resolve()
        target_env = Path(env_file).expanduser().resolve() if env_file is not None else dd / ".env"
        dotenv_db = dotenv_values(str(target_env), encoding="utf-8").get("DATABASE_URL")
        if dotenv_db and str(dotenv_db).strip():
            return str(dotenv_db).strip()
        return f"sqlite:///{(dd / 'ddclass.db').as_posix()}"

    from app.core.config import Settings

    return Settings().DATABASE_URL


def init_database(
    reset: bool = False,
    with_xlsx: bool = True,
    xlsx_path: str | Path | None = None,
    seed_defaults: bool = True,
    data_dir: str | Path | None = None,
    *,
    database_url: str | None = None,
    env_file: str | Path | None = None,
) -> None:
    """初始化/迁移数据库并按需写入幂等种子数据。

    - 目标 URL 由 database_url / env_file / data_dir 按 _resolve_database_url 规则确定：
      显式 data_dir 时只读目标 dotenv 或 `<data_dir>/ddclass.db`，绝不采用进程残留的
      os.environ['DATABASE_URL']；data_dir=None 时用新 Settings() 原生优先级解析；
    - 在函数内部创建绑定目标 URL 的独立 engine 与 Session，并在结束时 dispose，不依赖全局 engine；
    - seed_defaults=True（默认）写入 admin/teacher1、管理班级、学期与班级科目（及可选 xlsx）；
      标准 13 科目底表与 6 项默认系统设置无论 seed_defaults 与否都会补齐（不覆盖已有值）；
      seed_defaults=False 跳过用户/学期/班级/班级科目及 xlsx 演示种子，仅保证表结构与 alembic head 就绪。
    - xlsx_path 显式指定时只读该路径；否则查 `<data_dir or cwd>/七下期末.xlsx` 并回退源码仓库根目录；
      文件缺失时打印提示并跳过，绝不抛出异常。
    """
    from sqlalchemy import create_engine, inspect, text
    from sqlalchemy.orm import sessionmaker

    import app.models  # noqa: F401 确保所有模型注册到 Base
    from app.core.database import Base

    resolved_database_url = _resolve_database_url(
        None if data_dir is None else Path(data_dir),
        database_url=database_url,
        env_file=env_file,
    )
    dd = Path(data_dir).expanduser().resolve() if data_dir is not None else None
    if dd is not None:
        dd.mkdir(parents=True, exist_ok=True)

    connect_args = {"check_same_thread": False} if resolved_database_url.startswith("sqlite") else {}
    local_engine = create_engine(resolved_database_url, connect_args=connect_args)
    cfg = _alembic_config(resolved_database_url)

    prev_alembic_url = os.environ.get("ALEMBIC_DATABASE_URL")
    os.environ["ALEMBIC_DATABASE_URL"] = resolved_database_url
    try:
        if reset:
            print("[init] 正在清空数据库（drop_all）...")
            Base.metadata.drop_all(bind=local_engine)
            with local_engine.begin() as conn:
                conn.execute(text("DROP TABLE IF EXISTS alembic_version"))

        tables = inspect(local_engine).get_table_names()
        if "alembic_version" in tables and _alembic_state(local_engine) == "managed":
            print("[init] 应用数据库迁移（alembic upgrade head）...")
            _run_alembic("upgrade", cfg=cfg, database_url=resolved_database_url)
        else:
            if "alembic_version" in tables:
                print("[init] 清理无法识别的 alembic 历史版本号后重新登记...")
                with local_engine.begin() as conn:
                    conn.execute(text("DELETE FROM alembic_version"))
            print("[init] 创建/校验数据表（对齐当前 ORM 模型）...")
            Base.metadata.create_all(bind=local_engine)
            _run_alembic("stamp", cfg=cfg, database_url=resolved_database_url)

        SessionFactory = sessionmaker(bind=local_engine, autocommit=False, autoflush=False)
        db = SessionFactory()
        try:
            _seed_subjects(db)
            from app.modules.settings.service import seed_default_settings

            seed_default_settings(db)
            if seed_defaults:
                _seed_users(db)
                _seed_semester(db)
                cls = _seed_class(db)
                _seed_class_subjects(db, cls)
                if with_xlsx:
                    _seed_students_and_scores(db, cls, xlsx_path=xlsx_path, data_dir=dd)
            db.commit()
            print("[init] 数据库初始化完成。")
        except Exception as e:
            db.rollback()
            print(f"[init] 初始化失败: {e}")
            raise
        finally:
            db.close()
    finally:
        if prev_alembic_url is None:
            os.environ.pop("ALEMBIC_DATABASE_URL", None)
        else:
            os.environ["ALEMBIC_DATABASE_URL"] = prev_alembic_url
        local_engine.dispose()


def _seed_users(db) -> None:
    from app.models import User
    from app.core.security import get_password_hash

    created_any = False
    if not db.query(User).filter(User.username == "admin").first():
        db.add(User(
            username="admin",
            hashed_password=get_password_hash("admin123"),
            real_name="系统管理员",
            role="admin",
            is_active=True,
        ))
        print("[init] 已创建管理员账号 admin/admin123")
        created_any = True

    if not db.query(User).filter(User.username == "teacher1").first():
        db.add(User(
            username="teacher1",
            hashed_password=get_password_hash("123456"),
            real_name="测试班主任",
            role="class_teacher",
            is_active=True,
        ))
        print("[init] 已创建班主任账号 teacher1/123456")
        created_any = True
    db.flush()  # autoflush=False，显式 flush 让后续查询可见

    if created_any:
        print("[init] 安全提醒：以上账号使用默认初始密码，请首次登录后立即修改默认密码！")


def _seed_subjects(db) -> None:
    from app.models import Subject
    existing = {s.name for s in db.query(Subject).all()}
    for name in STANDARD_SUBJECTS:
        if name not in existing:
            db.add(Subject(name=name))
    db.flush()
    if len(existing) < len(STANDARD_SUBJECTS):
        print(f"[init] 已补齐标准科目（共 {len(STANDARD_SUBJECTS)} 个）")


def _seed_semester(db) -> None:
    from app.models import Semester
    if not db.query(Semester).filter(Semester.name == SEMESTER_NAME).first():
        db.add(Semester(name=SEMESTER_NAME, year=SEMESTER_YEAR, is_active=True))
        print(f"[init] 已创建学期 {SEMESTER_NAME}")


def _seed_class(db):
    from app.models import Class, User
    cls = db.query(Class).filter(Class.name == CLASS_NAME).first()
    if not cls:
        cls = Class(name=CLASS_NAME, grade=CLASS_GRADE)
        db.add(cls)
        db.flush()
        print(f"[init] 已创建班级 {CLASS_NAME}（{CLASS_GRADE}年级）")
        teacher1 = db.query(User).filter(User.username == "teacher1").first()
        if teacher1 and not teacher1.class_id:
            teacher1.class_id = cls.id
    return cls


def _seed_class_subjects(db, cls) -> None:
    """为种子班级配置全部标准科目：计分科目 is_score_related=True，等级科目 False"""
    from app.models import Subject, ClassSubject
    subjects = {s.name: s for s in db.query(Subject).all()}
    existing = {
        cs.subject_id for cs in db.query(ClassSubject).filter(ClassSubject.class_id == cls.id)
    }
    added = 0
    for name in STANDARD_SUBJECTS:
        subject = subjects.get(name)
        if not subject or subject.id in existing:
            continue
        db.add(ClassSubject(
            class_id=cls.id,
            subject_id=subject.id,
            teacher_id=None,
            is_teaching=True,
            is_score_related=name in SCORE_SUBJECTS,
        ))
        added += 1
    if added:
        print(f"[init] 已为班级 {CLASS_NAME} 配置 {added} 个科目（计分 {len(SCORE_SUBJECTS)} 个）")


def _resolve_xlsx_file(xlsx_path: str | Path | None, data_dir: Path | None) -> Path | None:
    if xlsx_path is not None:
        candidate = Path(xlsx_path).expanduser()
        return candidate if candidate.is_file() else None

    candidates = []
    if data_dir is not None:
        candidates.append(Path(data_dir) / "七下期末.xlsx")
    else:
        candidates.append(Path.cwd() / "七下期末.xlsx")
    # 源码仓库根目录回退（wheel 安装目录不会有此文件，exists 检查自然跳过；绝不从包内嵌资源读 xlsx）
    candidates.append(Path(__file__).resolve().parent.parent / "七下期末.xlsx")
    for path in candidates:
        if path.is_file():
            return path
    return None


def _read_xlsx(path: Path) -> list[tuple[str, str, dict[str, float]]]:
    """读取指定 xlsx 文件，返回 [(student_no, name, {科目: 分数}), ...]"""
    import openpyxl
    wb = openpyxl.load_workbook(str(path), data_only=True, read_only=True)
    try:
        ws = wb[wb.sheetnames[0]]
        rows = list(ws.iter_rows(values_only=True))
    finally:
        wb.close()
    if not rows:
        return []
    header = [str(c).strip() if c is not None else "" for c in rows[0]]

    idx_no = header.index("学号")
    idx_name = header.index("姓名")
    subject_cols = {}
    for name in SCORE_SUBJECTS:
        if name in header:
            subject_cols[name] = header.index(name)

    students = []
    for row in rows[1:]:
        if row is None or row[idx_name] is None:
            continue
        no = str(row[idx_no]).strip() if row[idx_no] is not None else ""
        name = str(row[idx_name]).strip()
        if not name:
            continue
        scores = {s: float(row[i]) for s, i in subject_cols.items()
                  if row[i] is not None and isinstance(row[i], (int, float))}
        students.append((no, name, scores))
    return students


def _seed_students_and_scores(
    db,
    cls,
    xlsx_path: str | Path | None = None,
    data_dir: Path | None = None,
) -> None:
    from app.models import Student, Subject, Score
    from sqlalchemy import func

    resolved_xlsx = _resolve_xlsx_file(xlsx_path, data_dir)
    if resolved_xlsx is None:
        shown = str(xlsx_path) if xlsx_path is not None else f"{data_dir or Path.cwd()}/七下期末.xlsx"
        print(f"[init] 未找到 {shown}，跳过学生与成绩种子。")
        return

    xlsx_students = _read_xlsx(resolved_xlsx)
    if not xlsx_students:
        print("[init] 七下期末.xlsx 无有效数据，跳过。")
        return

    # 学生：按学号幂等写入
    existing_nos = {s.student_no for s in db.query(Student).filter(Student.class_id == cls.id)}
    student_map = {s.student_no: s for s in db.query(Student).filter(Student.class_id == cls.id)}
    added = 0
    for no, name, _scores in xlsx_students:
        if no and no in existing_nos:
            continue
        stu = Student(name=name, student_no=no or None, class_id=cls.id)
        db.add(stu)
        db.flush()
        student_map[no] = stu
        added += 1
    if added:
        print(f"[init] 已从 xlsx 导入 {added} 名学生到 {CLASS_NAME}")

    # 成绩：仅当该班级此学期无成绩时写入（不重复导入）
    score_count = db.query(func.count()).select_from(Score).filter(
        Score.class_id == cls.id, Score.semester == SEMESTER_NAME
    ).scalar()
    if score_count:
        print(f"[init] 班级 {CLASS_NAME} 学期 {SEMESTER_NAME} 已有 {score_count} 条成绩，跳过成绩种子。")
        return

    subjects = {s.name: s for s in db.query(Subject).all()}
    inserted = 0
    for no, name, scores in xlsx_students:
        stu = student_map.get(no)
        if not stu:
            continue
        for subject_name, val in scores.items():
            subject = subjects.get(subject_name)
            if not subject:
                continue
            db.add(Score(
                student_id=stu.id,
                subject_id=subject.id,
                class_id=cls.id,
                score=val,
                exam_type=EXAM_TYPE,
                exam_date=EXAM_DATE,
                semester=SEMESTER_NAME,
            ))
            inserted += 1
    db.flush()
    print(f"[init] 已写入 {EXAM_TYPE} 成绩 {inserted} 条（学期 {SEMESTER_NAME}，科目 {len(SCORE_SUBJECTS)} 个）")
