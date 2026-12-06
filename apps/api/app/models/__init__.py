"""ORM models. Importing this package registers every table on Base.metadata."""

from app.models.employee import Employee, Employment
from app.models.employer import Employer, EmployerAllowlist
from app.models.group import GROUP_COLORS, Group, GroupEvent

__all__ = [
    "GROUP_COLORS",
    "Employee",
    "Employer",
    "EmployerAllowlist",
    "Employment",
    "Group",
    "GroupEvent",
]
