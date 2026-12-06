"""What a day of work earns. The one place the earnings formula lives."""

from decimal import ROUND_HALF_UP, Decimal

from app.services.terms import Terms

CENT = Decimal("0.01")
ZERO = Decimal("0.00")


def day_earnings(regular_hours: Decimal, overtime_hours: Decimal, terms: Terms) -> Decimal:
    """regular_hours × rate + overtime_hours × OT rate, rounded to the paisa."""
    earned = regular_hours * terms.rate + overtime_hours * terms.ot_rate
    return earned.quantize(CENT, rounding=ROUND_HALF_UP)
