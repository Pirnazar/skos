"""Print fresh random secrets for a new environment (paste them into the server's .env, never into git).

python -m scripts.generate_keys
"""

from __future__ import annotations

import secrets

from cryptography.fernet import Fernet


def main() -> None:
    print(f"SECRET_KEY={secrets.token_urlsafe(64)}")
    print(f"DATA_ENCRYPTION_KEY={Fernet.generate_key().decode()}")
    print(f"STOREFRONT_API_KEY={secrets.token_urlsafe(32)}")
    print(f"POSTGRES_PASSWORD={secrets.token_urlsafe(24)}")
    print(f"REDIS_PASSWORD={secrets.token_urlsafe(24)}")


if __name__ == "__main__":
    main()
