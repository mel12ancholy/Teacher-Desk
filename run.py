"""Teacher Desk（班主任工作台）源码树一键启动入口。

直接委托 `app.cli.main`，默认 `data_dir` 为仓库根目录（保持 `python run.py` 读取根目录
`.env`、默认 SQLite 路径与可选 `七下期末.xlsx` 种子的历史兼容行为）。

常用示例：
    python run.py                          # 初始化并启动单端口服务（API + 班主任端 + /parent 家长端）
    python run.py --reload                 # 开发模式热重载
    python run.py --init-only --no-xlsx    # 仅初始化数据库
    python run.py --help                   # 查看全部参数（无副作用）

前端采用 React monorepo（apps/web 与 apps/parent），构建产物由后端单端口托管（无需单独 Vite 端口）。
部署与公网访问说明见 docs/delivery/configuration-and-deployment.md；已安装包入口为 `teacher-desk` 或
`python -m app.cli`（默认 data_dir 为当前工作目录）。
"""

from pathlib import Path

from app.cli import main


if __name__ == "__main__":
    raise SystemExit(main(default_data_dir=Path(__file__).resolve().parent) or 0)
