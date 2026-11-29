from sqlalchemy import select

from app.modules.admin.models import AuditLog
from app.modules.auth.permissions import ROLES, P
from app.modules.users.models import Permission, Role
from tests.factories import PASSWORD, admin_headers, create_staff, customer_tokens

ADMIN = "/api/v1/admin"


async def test_db_permissions_match_code_catalog(session):
    db_perms = set((await session.scalars(select(Permission.code))).all())
    assert db_perms == {p.value for p in P}
    for role in (await session.scalars(select(Role))).all():
        assert {p.code for p in role.permissions} == {p.value for p in ROLES[role.code][2]}, role.code


async def test_customers_and_anonymous_cannot_use_admin_api(client, store):
    assert (await client.get(f"{ADMIN}/products")).status_code == 401
    customer = await customer_tokens(client)
    r = await client.get(f"{ADMIN}/products", headers=customer["headers"])
    assert r.status_code == 401 and r.json()["error"]["code"] == "invalid_token"  # wrong JWT audience
    r = await client.get(f"{ADMIN}/dashboard/summary", headers=customer["headers"])
    assert r.status_code == 401


async def test_staff_cannot_login_as_customer_and_vice_versa(client, session):
    await create_staff(session, "staff@staff.example.com", ["support"])
    r = await client.post(
        "/api/v1/customer/auth/login", json={"email": "staff@staff.example.com", "password": PASSWORD}
    )
    assert r.status_code == 401
    customer = await customer_tokens(client, "c@example.com")
    r = await client.post(f"{ADMIN}/auth/login", json={"email": customer["email"], "password": PASSWORD})
    assert r.status_code == 401


async def test_permission_denied_is_enforced_and_audited(client, session, store):
    headers = await admin_headers(client, session, "support", "support@staff.example.com")
    assert (await client.get(f"{ADMIN}/orders", headers=headers)).status_code == 200
    r = await client.patch(f"{ADMIN}/products/{store.tee_id}", json={"name": "Hacked"}, headers=headers)
    assert r.status_code == 403 and r.json()["error"]["details"]["missing"] == ["catalog.write"]
    denied = await session.scalar(select(AuditLog).where(AuditLog.action == "access.denied"))
    assert denied is not None and denied.actor_email == "support@staff.example.com" and denied.result == "denied"


async def test_warehouse_manager_scope(client, session, store):
    headers = await admin_headers(client, session, "warehouse_manager")
    r = await client.post(
        f"{ADMIN}/inventory/adjustments",
        headers=headers,
        json={
            "adjustments": [
                {"variantId": store.variants["tee-black-M"], "delta": 3, "reason": "receipt", "comment": "Поставка"}
            ]
        },
    )
    assert r.status_code == 200 and r.json()[0]["onHand"] == 8
    assert (await client.get(f"{ADMIN}/customers", headers=headers)).status_code == 403
    assert (await client.post(f"{ADMIN}/promotions", headers=headers, json={})).status_code in (403, 422)


async def test_admin_cannot_escalate_privileges(client, session):
    admin = await admin_headers(client, session, "admin", "plain-admin@staff.example.com")
    r = await client.post(
        f"{ADMIN}/staff",
        headers=admin,
        json={"email": "evil@staff.example.com", "password": PASSWORD, "roles": ["super_admin"]},
    )
    assert r.status_code == 403 and r.json()["error"]["code"] == "privileged_role"
    me = await client.get(f"{ADMIN}/me", headers=admin)
    r = await client.patch(f"{ADMIN}/staff/{me.json()['id']}", headers=admin, json={"roles": ["super_admin"]})
    assert r.status_code == 403 and r.json()["error"]["code"] == "self_privilege_change"
    ok = await client.post(
        f"{ADMIN}/staff",
        headers=admin,
        json={"email": "picker@staff.example.com", "password": PASSWORD, "roles": ["warehouse_manager"]},
    )
    assert ok.status_code == 201

    catalog_mgr = await admin_headers(client, session, "catalog_manager")
    r = await client.post(
        f"{ADMIN}/staff",
        headers=catalog_mgr,
        json={"email": "x@staff.example.com", "password": PASSWORD, "roles": ["support"]},
    )
    assert r.status_code == 403


async def test_super_admin_can_manage_admins(client, session):
    root = await admin_headers(client, session, "super_admin")
    r = await client.post(
        f"{ADMIN}/staff",
        headers=root,
        json={"email": "second-admin@staff.example.com", "password": PASSWORD, "roles": ["admin"]},
    )
    assert r.status_code == 201 and r.json()["roles"] == ["admin"]
    logs = (await session.scalars(select(AuditLog).where(AuditLog.action == "staff.create"))).all()
    assert any(log.changes.get("roles") == ["admin"] for log in logs)


def test_every_admin_route_declares_permissions(app):
    """Guards against a new admin endpoint shipped without ``require(...)`` (only auth and /me are exempt)."""
    from fastapi.routing import APIRoute

    def dependency_names(dependant) -> set[str]:
        names = {getattr(d.call, "__qualname__", "") for d in dependant.dependencies}
        for d in dependant.dependencies:
            names |= dependency_names(d)
        return names

    exempt = ("/api/v1/admin/auth/", "/api/v1/admin/me")
    routes = [
        r
        for r in app.routes
        if isinstance(r, APIRoute) and r.path.startswith("/api/v1/admin") and not r.path.startswith(exempt)
    ]
    unprotected = [
        f"{sorted(r.methods)[0]} {r.path}"
        for r in routes
        if "require.<locals>.dependency" not in dependency_names(r.dependant)
    ]
    assert len(routes) > 100 and unprotected == []
