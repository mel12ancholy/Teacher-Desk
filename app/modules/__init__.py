"""按领域拆分的后端模块包。

显式导入所有含 ORM 模型的领域 models 模块（模型间仅使用字符串 relationship，
无模块级循环导入），确保从任意 app.modules.* 子模块进入时 SQLAlchemy 均已注册全部 26 个模型类。
"""

from app.modules.attendance import models as _attendance_models  # noqa: F401
from app.modules.classes import models as _classes_models  # noqa: F401
from app.modules.conduct import models as _conduct_models  # noqa: F401
from app.modules.homework import models as _homework_models  # noqa: F401
from app.modules.logs import models as _logs_models  # noqa: F401
from app.modules.notifications import models as _notifications_models  # noqa: F401
from app.modules.page_access import models as _page_access_models  # noqa: F401
from app.modules.points import models as _points_models  # noqa: F401
from app.modules.scores import models as _scores_models  # noqa: F401
from app.modules.seating import models as _seating_models  # noqa: F401
from app.modules.semesters import models as _semesters_models  # noqa: F401
from app.modules.settings import models as _settings_models  # noqa: F401
from app.modules.students import models as _students_models  # noqa: F401
from app.modules.subjects import models as _subjects_models  # noqa: F401
from app.modules.teachers import models as _teachers_models  # noqa: F401
from app.modules.users import models as _users_models  # noqa: F401
