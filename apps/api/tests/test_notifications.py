"""Payment receipts: the text, the WhatsApp link and the email channel."""

from collections.abc import Callable
from datetime import date
from decimal import Decimal
from email.message import EmailMessage
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from app.core import clock
from app.core.config import get_settings
from app.services import notifications
from app.services.notifications import Receipt, receipt_text

EMPLOYEES = "/api/v1/employees"
GROUPS = "/api/v1/groups"
PAYMENTS = "/api/v1/payments"
BATCHES = "/api/v1/payment-batches"
TODAY = "/api/v1/attendance/today"

SignIn = Callable[[str], TestClient]


def receipt(balance: str, language: str = "en", company_name: str = "") -> Receipt:
    return Receipt(
        employer_name="Kaaj Builders",
        employee_name="Ravi",
        amount=Decimal("1500"),
        paid_on=date(2026, 6, 15),
        method="cash",
        balance=Decimal(balance),
        language=language,
        company_name=company_name,
    )


# --- the receipt text ----------------------------------------------------------------


def test_receipt_in_english() -> None:
    subject, body = receipt_text(receipt("250.50"))
    assert subject == "Payment of ₹1,500 from Kaaj Builders"
    assert "Kaaj Builders paid you ₹1,500 on 15 Jun 2026 (Cash)." in body
    assert "Still due to you: ₹250.50" in body
    assert "Paid in advance: ₹300" in receipt_text(receipt("-300"))[1]
    assert "You are fully paid." in receipt_text(receipt("0"))[1]
    assert body.endswith("Still due to you: ₹250.50\n\nThank you.")


def test_receipt_puts_the_company_above_the_thanks() -> None:
    _, body = receipt_text(receipt("0", company_name="  Maiti Traders "))
    assert body.endswith("You are fully paid.\n\nMaiti Traders\nThank you.")
    _, body = receipt_text(receipt("0", "bn", company_name="Maiti Traders"))
    assert body.endswith("\n\nMaiti Traders\nধন্যবাদ।")


def test_receipt_in_bengali() -> None:
    subject, body = receipt_text(receipt("250", "bn"))
    assert subject == "Kaaj Builders-এর থেকে ₹1,500 পেমেন্ট"
    assert "15 জুন 2026" in body and "(নগদ)" in body
    assert "বাকি পাওনা: ₹250" in body
    assert "অগ্রিম দেওয়া হয়েছে: ₹300" in receipt_text(receipt("-300", "bn"))[1]


# --- through the API -----------------------------------------------------------------


@pytest.fixture
def a(employer_client: SignIn, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(clock, "today", lambda: date(2026, 6, 15))
    return employer_client("a@example.com")


@pytest.fixture
def outbox(monkeypatch: pytest.MonkeyPatch) -> list[EmailMessage]:
    """A fake SMTP server: messages land here."""
    sent: list[EmailMessage] = []
    monkeypatch.setattr(get_settings(), "smtp_host", "smtp.test")
    monkeypatch.setattr(get_settings(), "smtp_from", "pay@kaaj.test")
    monkeypatch.setattr(notifications, "send_mail", sent.append)
    return sent


def employee(client: TestClient, name: str, phone: str, **fields: object) -> dict:
    body = {"name": name, "phone": phone, "rate": "100", "work_hours": "8"}
    response = client.post(EMPLOYEES, json={**body, "joined_at": "2026-01-01", **fields})
    assert response.status_code == 201, response.text
    return response.json()


def pay(client: TestClient, employment_id: int, amount: str) -> dict:
    response = client.post(PAYMENTS, json={"employment_id": employment_id, "amount": amount})
    assert response.status_code == 201, response.text
    return response.json()


def status_of(client: TestClient, payment_id: int) -> list[dict]:
    return client.get(f"{PAYMENTS}/{payment_id}").json()["notifications"]


def test_email_goes_out_after_the_payment(a: TestClient, outbox: list[EmailMessage]) -> None:
    ravi = employee(a, "Ravi", "9876543210", email="ravi@example.com", language="en")
    a.put(
        TODAY,
        json={
            "present": [{"employment_id": ravi["id"], "regular_hours": "8", "overtime_hours": "0"}]
        },
    )  # earns 800
    saved = pay(a, ravi["id"], "500")

    # The response is written before the send runs.
    assert saved["payment"]["notifications"] == [
        {"channel": "email", "status": "pending", "error": None}
    ]
    assert status_of(a, saved["payment"]["id"]) == [
        {"channel": "email", "status": "sent", "error": None}
    ]
    (message,) = outbox
    assert message["To"] == "ravi@example.com"
    assert message["From"] == "pay@kaaj.test"
    assert "paid you ₹500" in message.get_content()
    assert "Still due to you: ₹300" in message.get_content()


def test_no_email_on_file_is_skipped(a: TestClient, outbox: list[EmailMessage]) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    saved = pay(a, ravi["id"], "500")
    assert saved["payment"]["notifications"] == [
        {"channel": "email", "status": "skipped", "error": "No email on file"}
    ]
    assert outbox == []


def test_no_smtp_skips_email(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210", email="ravi@example.com")
    saved = pay(a, ravi["id"], "500")
    assert saved["payment"]["notifications"][0]["status"] == "skipped"
    assert saved["payment"]["notifications"][0]["error"] == "Email is not set up on the server"


def test_a_failed_email_keeps_the_payment_and_can_be_resent(
    a: TestClient, outbox: list[EmailMessage], monkeypatch: pytest.MonkeyPatch
) -> None:
    def down(message: EmailMessage) -> None:
        raise ConnectionRefusedError("smtp down")

    monkeypatch.setattr(notifications, "send_mail", down)
    ravi = employee(a, "Ravi", "9876543210", email="ravi@example.com")
    saved = pay(a, ravi["id"], "500")
    payment_id = saved["payment"]["id"]

    (row,) = status_of(a, payment_id)
    assert row["status"] == "failed"
    assert "smtp down" in row["error"]
    assert a.get(f"{EMPLOYEES}/{ravi['id']}").json()["balance"] == "-500.00"

    monkeypatch.setattr(notifications, "send_mail", outbox.append)
    resent = a.post(f"{PAYMENTS}/{payment_id}/notify")
    assert resent.status_code == 200
    assert resent.json() == [{"channel": "email", "status": "pending", "error": None}]
    assert status_of(a, payment_id)[0]["status"] == "sent"
    assert len(outbox) == 1
    # Already sent: a second resend sends nothing.
    a.post(f"{PAYMENTS}/{payment_id}/notify")
    assert len(outbox) == 1


def test_resend_picks_up_an_email_added_later(a: TestClient, outbox: list[EmailMessage]) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    payment_id = pay(a, ravi["id"], "500")["payment"]["id"]
    assert status_of(a, payment_id)[0]["status"] == "skipped"

    a.patch(f"{EMPLOYEES}/{ravi['id']}", json={"email": "ravi@example.com"})
    a.post(f"{PAYMENTS}/{payment_id}/notify")
    assert status_of(a, payment_id)[0]["status"] == "sent"
    assert outbox[0]["To"] == "ravi@example.com"


def test_group_payout_notifies_each_member(a: TestClient, outbox: list[EmailMessage]) -> None:
    ravi = employee(a, "Ravi", "9876543210", email="ravi@example.com")
    anita = employee(a, "Anita", "9123456789", has_whatsapp=True)
    body = {
        "name": "Masons",
        "color": "#0ea5e9",
        "rate": "100",
        "work_hours": "8",
        "employment_ids": [ravi["id"], anita["id"]],
    }
    masons = a.post(GROUPS, json=body).json()
    saved = a.post(
        BATCHES,
        json={
            "group_id": masons["id"],
            "items": [
                {"employment_id": ravi["id"], "amount": "100"},
                {"employment_id": anita["id"], "amount": "200"},
            ],
        },
    ).json()

    links = {m["employment_id"]: m["whatsapp_url"] for m in saved["balances"]}
    assert links[anita["id"]].startswith("https://wa.me/919123456789?text=")
    # Ravi's number is not marked as on WhatsApp: SMS only.
    assert links[ravi["id"]] is None
    sms = {m["employment_id"]: m["sms_url"] for m in saved["balances"]}
    assert sms[anita["id"]].startswith("sms:+919123456789?&body=")
    detail = a.get(f"{BATCHES}/{saved['batch']['id']}").json()
    status = {i["employment_id"]: i["notifications"][0]["status"] for i in detail["items"]}
    assert status == {ravi["id"]: "sent", anita["id"]: "skipped"}
    assert [m["To"] for m in outbox] == ["ravi@example.com"]


def test_whatsapp_link_is_encoded(a: TestClient) -> None:
    ravi = employee(a, "রবি", "9876543210", language="bn", has_whatsapp=True)
    saved = pay(a, ravi["id"], "500")
    url = urlparse(saved["whatsapp_url"])
    assert (url.scheme, url.netloc, url.path) == ("https", "wa.me", "/919876543210")
    assert " " not in saved["whatsapp_url"] and "\n" not in saved["whatsapp_url"]
    text = parse_qs(url.query)["text"][0]
    assert text.startswith("নমস্কার রবি,")
    assert "₹500" in text and "অগ্রিম দেওয়া হয়েছে: ₹500" in text
    # The detail view offers the same link.
    detail = a.get(f"{PAYMENTS}/{saved['payment']['id']}").json()
    assert detail["whatsapp_url"] == saved["whatsapp_url"]


def test_sms_link_is_encoded(a: TestClient) -> None:
    ravi = employee(a, "রবি", "9876543210", language="bn", has_whatsapp=True)
    saved = pay(a, ravi["id"], "500")
    sms = saved["sms_url"]
    assert sms.startswith("sms:+919876543210?&body=")
    assert " " not in sms and "\n" not in sms
    body = parse_qs(urlparse(sms).query)["body"][0]
    assert body.startswith("নমস্কার রবি,") and "₹500" in body
    # The same text as the WhatsApp link, and offered on the detail view too.
    assert body == parse_qs(urlparse(saved["whatsapp_url"]).query)["text"][0]
    detail = a.get(f"{PAYMENTS}/{saved['payment']['id']}").json()
    assert detail["sms_url"] == sms


def test_receipt_signs_off_with_the_company(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210", language="en")
    body = lambda saved: parse_qs(urlparse(saved["sms_url"]).query)["body"][0]  # noqa: E731
    assert body(pay(a, ravi["id"], "100")).endswith("\n\nThank you.")
    assert a.patch("/api/v1/auth/me", json={"company_name": "Maiti Traders"}).status_code == 200
    assert body(pay(a, ravi["id"], "100")).endswith("\n\nMaiti Traders\nThank you.")


def test_whatsapp_link_only_when_marked(a: TestClient) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    assert ravi["has_whatsapp"] is False
    saved = pay(a, ravi["id"], "100")
    assert saved["whatsapp_url"] is None
    assert saved["sms_url"].startswith("sms:")
    detail = a.get(f"{PAYMENTS}/{saved['payment']['id']}").json()
    assert detail["whatsapp_url"] is None

    # Turning it on applies to the receipt links from then on, old payments included.
    updated = a.patch(f"{EMPLOYEES}/{ravi['id']}", json={"has_whatsapp": True}).json()
    assert updated["has_whatsapp"] is True
    detail = a.get(f"{PAYMENTS}/{saved['payment']['id']}").json()
    assert detail["whatsapp_url"].startswith("https://wa.me/919876543210?text=")


def test_other_employer_cannot_change_whatsapp(a: TestClient, employer_client: SignIn) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    b = employer_client("b@example.com")
    assert b.patch(f"{EMPLOYEES}/{ravi['id']}", json={"has_whatsapp": True}).status_code == 404


def test_other_employer_cannot_resend(a: TestClient, employer_client: SignIn) -> None:
    ravi = employee(a, "Ravi", "9876543210")
    payment_id = pay(a, ravi["id"], "500")["payment"]["id"]
    b = employer_client("b@example.com")
    assert b.post(f"{PAYMENTS}/{payment_id}/notify").status_code == 404
