"""SPA 静态资源托管：真实文件直接返回，前端深链回退 index.html，API/静态缺失返回 JSON 404。"""

from __future__ import annotations

from pathlib import Path
from typing import Any
from urllib.parse import unquote

from fastapi.responses import FileResponse, JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.routing import Match, Mount
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

RESERVED_FIRST_SEGMENTS = frozenset({"api", "docs", "redoc", "openapi.json", "health"})


def _not_found() -> JSONResponse:
    return JSONResponse({"detail": "Not Found"}, status_code=404)


class SPAStaticMount(Mount):
    """Mount 子类：使裸挂载路径（如 /parent 无尾斜杠）也进入挂载内部，由 StaticFiles 正常重定向或响应。

    保持 Mount 类型（无 HTTP method 集合），因此不会增加 API method/path 路由对。
    """

    def matches(self, scope: Scope) -> tuple[Match, Scope]:
        match, child_scope = super().matches(scope)
        if match is Match.NONE and scope.get("type") == "http":
            root_path = scope.get("root_path", "")
            scope_path = scope.get("path", "")
            route_path = scope_path[len(root_path):] if root_path and scope_path.startswith(root_path) else scope_path
            if route_path == self.path and self.path != "/":
                child_scope = {
                    "path_params": dict(scope.get("path_params", {})),
                    "app_root_path": scope.get("app_root_path", scope.get("root_path", "")),
                    "root_path": scope.get("root_path", "") + self.path,
                    "endpoint": self.app,
                }
                return Match.FULL, child_scope
        return match, child_scope


class SPAStaticFiles(StaticFiles):
    """StaticFiles 子类：仅在路径不像 API/资源文件时回退到目录内 index.html。"""

    def __init__(self, *args: Any, reserved_prefixes: frozenset[str] | None = None, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._reserved_prefixes = reserved_prefixes if reserved_prefixes is not None else RESERVED_FIRST_SEGMENTS

    def _should_fallback(self, path: str, scope: dict[str, Any]) -> bool:
        rel = (path or "").replace("\\", "/").strip("/")
        rel_segments = [seg for seg in rel.split("/") if seg not in ("", ".")]

        raw_candidates = (
            rel,
            (path or "").replace("\\", "/"),
            unquote(str(scope.get("path", "") or "").replace("\\", "/")),
            unquote(str(scope.get("root_path", "") or "").replace("\\", "/")),
            unquote(raw_decoded_bytes.decode("utf-8", errors="ignore"))
            if isinstance((raw_decoded_bytes := scope.get("raw_path")), (bytes, bytearray))
            else "",
        )
        if any(".." in item.split("/") for item in raw_candidates):
            return False

        # 相对路径首段命中保留前缀时不回退（例如挂载下出现 api/... 或未挂载 parent 时的 parent/...）
        if rel_segments and rel_segments[0].lower() in self._reserved_prefixes:
            return False

        # 请求原始路径（含挂载前缀）首段检查
        raw_scope_path = str(scope.get("path", "") or "").replace("\\", "/")
        root_path = str(scope.get("root_path", "") or "").replace("\\", "/")
        raw_bytes = scope.get("raw_path")
        raw_decoded = ""
        if isinstance(raw_bytes, (bytes, bytearray)):
            raw_decoded = bytes(raw_bytes).decode("utf-8", errors="ignore").split("?", 1)[0]

        candidates = {
            raw_scope_path,
            f"{root_path.rstrip('/')}/{raw_scope_path.lstrip('/')}" if root_path else raw_scope_path,
            raw_decoded,
            f"/{rel}",
        }
        for candidate in candidates:
            first = next((seg for seg in candidate.split("/") if seg), "")
            if first.lower() in self._reserved_prefixes:
                return False

        # assets 目录下缺失文件一律 404（即使是路由式无扩展名请求）
        if rel.lower() == "assets" or rel.lower().startswith("assets/"):
            return False

        # 带扩展名的静态文件缺失一律 404
        if rel_segments and "." in rel_segments[-1]:
            return False

        index_file = Path(self.directory) / "index.html"
        return index_file.is_file()

    async def get_response(self, path: str, scope: dict[str, Any]):
        try:
            response = await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code == 405:
                # StaticFiles 在检查文件是否存在前先抛 405；非 SPA 回退资源（api/assets/带扩展名）统一 404 JSON。
                if not self._should_fallback(path, scope):
                    return _not_found()
                raise
            if exc.status_code != 404:
                raise
            if self._should_fallback(path, scope):
                return FileResponse(str(Path(self.directory) / "index.html"))
            return _not_found()

        if response.status_code == 405 and not self._should_fallback(path, scope):
            return _not_found()
        if response.status_code == 404:
            if self._should_fallback(path, scope):
                return FileResponse(str(Path(self.directory) / "index.html"))
            return _not_found()
        return response
