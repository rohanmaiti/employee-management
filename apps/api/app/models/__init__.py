"""ORM models. Importing this package registers every table on Base.metadata."""

from app.models.attendance import Attendance
from app.models.employee import Employee, Employment
from app.models.employer import Employer, EmployerAllowlist
from app.models.group import GROUP_COLORS, Group, GroupEvent
from app.models.notification import Notification
from app.models.payment import IdempotencyKey, Payment, PaymentBatch, PaymentMethod

__all__ = [
    "GROUP_COLORS",
    "Attendance",
    "Employee",
    "Employer",
    "EmployerAllowlist",
    "Employment",
    "Group",
    "GroupEvent",
    "IdempotencyKey",
    "Notification",
    "Payment",
    "PaymentBatch",
    "PaymentMethod",
]
