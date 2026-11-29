import re

from sqlalchemy import select

from app.modules.notifications.models import Notification
from tests.factories import PASSWORD, customer_tokens

API = "/api/v1/customer"


async def test_register_login_me_and_no_secrets(client):
    tokens = await customer_tokens(client, "ivan@example.com")
    me = await client.get(f"{API}/me", headers=tokens["headers"])
    assert me.status_code == 200
    body = me.json()
    assert body["email"] == "ivan@example.com" and body["marketingConsent"] is False and body["emailVerified"] is False
    assert not {"passwordHash", "password", "mfaSecretEncrypted"} & set(body)

    login = await client.post(f"{API}/auth/login", json={"email": "IVAN@example.com", "password": PASSWORD})
    assert login.status_code == 200
    bad = await client.post(f"{API}/auth/login", json={"email": "ivan@example.com", "password": "wrong-pass1"})
    assert bad.status_code == 401 and bad.json()["error"]["code"] == "invalid_credentials"


async def test_register_validation_and_duplicates(client):
    weak = await client.post(
        f"{API}/auth/register", json={"email": "a@example.com", "password": "short", "consentPersonalData": True}
    )
    assert weak.status_code == 422 and weak.json()["error"]["fieldErrors"]["password"] == ["passwordTooShort"]
    no_consent = await client.post(
        f"{API}/auth/register", json={"email": "a@example.com", "password": PASSWORD, "consentPersonalData": False}
    )
    assert no_consent.status_code == 422
    await customer_tokens(client, "dup@example.com")
    dup = await client.post(
        f"{API}/auth/register", json={"email": "DUP@example.com", "password": PASSWORD, "consentPersonalData": True}
    )
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "email_taken"


async def test_refresh_rotation_and_reuse_detection(client, session):
    tokens = await customer_tokens(client)
    first = await client.post(f"{API}/auth/refresh", json={"refreshToken": tokens["refreshToken"]})
    assert first.status_code == 200
    new_refresh = first.json()["refreshToken"]
    assert new_refresh != tokens["refreshToken"]

    # Simulate the grace window having passed, then replay the old (rotated) token → whole family revoked.
    from sqlalchemy import update

    from app.modules.users.models import UserSession

    await session.execute(
        update(UserSession)
        .where(UserSession.rotated_at.is_not(None))
        .values(rotated_at=UserSession.rotated_at - __import__("datetime").timedelta(minutes=5))
    )
    await session.commit()
    reuse = await client.post(f"{API}/auth/refresh", json={"refreshToken": tokens["refreshToken"]})
    assert reuse.status_code == 401 and reuse.json()["error"]["code"] == "refresh_token_reused"
    after = await client.post(f"{API}/auth/refresh", json={"refreshToken": new_refresh})
    assert after.status_code == 401
    me = await client.get(f"{API}/me", headers={"Authorization": f"Bearer {first.json()['accessToken']}"})
    assert me.status_code == 401


async def test_logout_revokes_access_token(client):
    tokens = await customer_tokens(client)
    assert (await client.post(f"{API}/auth/logout", headers=tokens["headers"])).status_code == 200
    assert (await client.get(f"{API}/me", headers=tokens["headers"])).status_code == 401


async def test_password_reset_flow_and_email_verification(client, session):
    tokens = await customer_tokens(client, "reset@example.com")
    assert (await client.post(f"{API}/auth/password/forgot", json={"email": "reset@example.com"})).status_code == 202
    assert (await client.post(f"{API}/auth/password/forgot", json={"email": "nobody@example.com"})).status_code == 202
    mail = await session.scalar(select(Notification).where(Notification.template == "password_reset"))
    token = re.search(r"token=([\w-]+)", mail.body).group(1)
    ok = await client.post(f"{API}/auth/password/reset", json={"token": token, "newPassword": "N3wPassword!"})
    assert ok.status_code == 200
    again = await client.post(f"{API}/auth/password/reset", json={"token": token, "newPassword": "N3wPassword!"})
    assert again.status_code == 422  # single use
    assert (await client.get(f"{API}/me", headers=tokens["headers"])).status_code == 401  # sessions revoked
    login = await client.post(f"{API}/auth/login", json={"email": "reset@example.com", "password": "N3wPassword!"})
    assert login.status_code == 200

    verify_mail = await session.scalar(select(Notification).where(Notification.template == "verify_email"))
    vtoken = re.search(r"token=([\w-]+)", verify_mail.body).group(1)
    assert (await client.post(f"{API}/auth/email/verify", json={"token": vtoken})).status_code == 200
    me = await client.get(f"{API}/me", headers={"Authorization": f"Bearer {login.json()['accessToken']}"})
    assert me.json()["emailVerified"] is True


async def test_account_lockout(client):
    await customer_tokens(client, "lock@example.com")
    for _ in range(5):
        await client.post(f"{API}/auth/login", json={"email": "lock@example.com", "password": "Wrong-pass1"})
    locked = await client.post(f"{API}/auth/login", json={"email": "lock@example.com", "password": PASSWORD})
    assert locked.status_code == 401 and locked.json()["error"]["code"] == "account_locked"


async def test_sms_login_reports_not_configured(client):
    r = await client.post(f"{API}/auth/phone/otp", json={"phone": "+79991234567"})
    assert r.status_code == 501 and r.json()["error"]["code"] == "sms_not_configured"
