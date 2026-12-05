"""Email normalisation shared by the CLI and the auth flow."""


def normalize_email(email: str) -> str:
    """Trim and lower-case an email so it can be compared with a plain equality match."""
    return email.strip().lower()


def looks_like_email(email: str) -> bool:
    """A loose sanity check (one '@', something on both sides, a dot in the domain)."""
    local, sep, domain = email.partition("@")
    return bool(sep and local and "." in domain and "@" not in domain and " " not in email)
