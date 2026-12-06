"""Phone normalisation to E.164. Never log or echo the numbers handled here.

Numbers without a country code are taken to be Indian (+91). Accepted inputs include
"98765 43210", "098765-43210", "919876543210" and "+91 98765 43210"; other countries
must be written with a leading "+".
"""

import re

DEFAULT_COUNTRY_CODE = "91"

_INDIAN_MOBILE = re.compile(r"[6-9]\d{9}")
_SEPARATORS = re.compile(r"[\s\-().]")


class InvalidPhoneError(ValueError):
    """The input cannot be read as a phone number. The message never contains the input."""

    def __init__(self) -> None:
        super().__init__("Not a valid phone number")


def normalize_phone(raw: str) -> str:
    """Return the number in E.164 form (e.g. "+919876543210"), or raise InvalidPhoneError."""
    value = _SEPARATORS.sub("", raw.strip())
    if value.startswith("+"):
        digits = value[1:]
        if not digits.isdigit():
            raise InvalidPhoneError()
        if digits.startswith(DEFAULT_COUNTRY_CODE):
            return _indian(digits[len(DEFAULT_COUNTRY_CODE) :])
        # E.164 allows up to 15 digits; very short numbers are almost certainly typos.
        if not 8 <= len(digits) <= 15 or digits.startswith("0"):
            raise InvalidPhoneError()
        return f"+{digits}"

    if not value.isdigit():
        raise InvalidPhoneError()
    if len(value) == 10:
        return _indian(value)
    if len(value) == 11 and value.startswith("0"):
        return _indian(value[1:])
    if len(value) == 12 and value.startswith(DEFAULT_COUNTRY_CODE):
        return _indian(value[2:])
    raise InvalidPhoneError()


def _indian(national: str) -> str:
    if not _INDIAN_MOBILE.fullmatch(national):
        raise InvalidPhoneError()
    return f"+{DEFAULT_COUNTRY_CODE}{national}"


def mask_phone(phone: str) -> str:
    """Hide all but the last 4 digits: "+919876543210" -> "+91******3210"."""
    if phone.startswith(f"+{DEFAULT_COUNTRY_CODE}"):
        prefix, rest = phone[:3], phone[3:]
    else:
        prefix, rest = "+", phone[1:]
    return prefix + "*" * max(len(rest) - 4, 0) + rest[-4:]
