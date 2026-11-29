"""Create the first super_admin. No hardcoded passwords.

python -m scripts.create_admin                      # interactive (password via getpass)
python -m scripts.create_admin --from-env           # FIRST_ADMIN_EMAIL / FIRST_ADMIN_PASSWORD
python -m scripts.create_admin --from-env --if-missing   # no-op when any staff user already exists
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import os
import sys

from sqlalchemy import select

from app.core.security import hash_password
from app.db.session import dispose_engine, get_sessionmaker
from app.modules.admin.audit import SYSTEM_ACTOR, record
from app.modules.auth.schemas import validate_password
from app.modules.auth.service import find_user_by_email
from app.modules.users.models import Role, User, UserStatus


async def create(email: str, password: str, if_missing: bool) -> int:
    async with get_sessionmaker()() as session:
        if if_missing and await session.scalar(select(User.id).where(User.is_staff.is_(True)).limit(1)):
            print("Staff users already exist — nothing to do.")
            return 0
        if await find_user_by_email(session, email):
            print(f"User {email} already exists.", file=sys.stderr)
            return 1
        role = await session.scalar(select(Role).where(Role.code == "super_admin"))
        if role is None:
            print("Role super_admin not found — run migrations first.", file=sys.stderr)
            return 1
        user = User(
            email=email,
            password_hash=hash_password(password),
            is_staff=True,
            status=UserStatus.active,
            first_name="Super",
            last_name="Admin",
            roles=[role],
        )
        session.add(user)
        await session.flush()
        await record(
            session,
            SYSTEM_ACTOR,
            "staff.create",
            entity_type="user",
            entity_id=user.id,
            category="security",
            changes={"email": email, "roles": ["super_admin"], "source": "cli"},
        )
        await session.commit()
        print(f"super_admin {email} created.")
        return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from-env", action="store_true")
    parser.add_argument("--if-missing", action="store_true")
    args = parser.parse_args()
    if args.from_env:
        email = os.environ.get("FIRST_ADMIN_EMAIL", "").strip()
        password = os.environ.get("FIRST_ADMIN_PASSWORD", "")
        if not email or not password:
            print("FIRST_ADMIN_EMAIL / FIRST_ADMIN_PASSWORD not set — skipping admin creation.")
            return 0
    else:
        email = input("Admin email: ").strip()
        password = getpass.getpass("Password: ")
        if password != getpass.getpass("Repeat password: "):
            print("Passwords do not match.", file=sys.stderr)
            return 1
    try:
        validate_password(password)
    except ValueError as exc:
        print(f"Weak password: {exc}", file=sys.stderr)
        return 1

    async def _run() -> int:
        try:
            return await create(email, password, args.if_missing)
        finally:
            await dispose_engine()

    return asyncio.run(_run())


if __name__ == "__main__":
    raise SystemExit(main())
