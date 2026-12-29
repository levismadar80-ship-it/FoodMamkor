"""Create or reset the admin user.

Usage:
    python scripts/create_admin.py                    # interactive prompt
    python scripts/create_admin.py EMAIL PASSWORD     # non-interactive

If a user with the given email already exists, the script:
  - upgrades them to role=admin
  - resets their password
  - clears any is_blocked flag

Otherwise it creates a new admin user.
"""
import asyncio
import getpass
import os
import re
import sys
from datetime import datetime, timezone

os.environ.setdefault(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/mehamakor"
)
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from app.auth import hash_password
from app.database import SessionLocal
from app.models import User
from app.services.password_policy import MIN_LENGTH, validate_password

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def prompt(label: str) -> str:
    while True:
        value = input(label).strip()
        if value:
            return value
        print("ערך ריק — נסי שוב.")


# A separate reader for the password, so nothing read by getpass shares a
# return path with the email that the messages below print (CodeQL
# py/clear-text-logging-sensitive-data, alerts #2/#3).
def prompt_password(label: str) -> str:
    while True:
        secret = getpass.getpass(label)
        if secret.strip():
            return secret
        print("ערך ריק — נסי שוב.")


def main() -> int:
    if len(sys.argv) >= 3:
        email, password = sys.argv[1], sys.argv[2]
    else:
        email = prompt("Email: ")
        password = prompt_password("Password: ")

    if not EMAIL_RE.match(email):
        print(f"❌ אימייל לא תקין: {email}")
        return 1
    # MEH-4874: the same rules as on the site; an admin's password is the one
    # worth guessing.
    failures = asyncio.run(validate_password(password)).failures
    if "too_short" in failures:
        print(f"❌ הסיסמה חייבת להיות לפחות {MIN_LENGTH} תווים")
    if "too_common" in failures:
        print("❌ הסיסמה נפוצה מדי או בנויה על שם האתר")
    if failures:
        return 1

    db = SessionLocal()
    try:
        # Refs MEH-4259: one address in any letter case is one account.
        from app.services.admin_passkey import forget_all
        from app.services.signup_race import user_by_email

        existing = user_by_email(db, email)
        if existing:
            # A key that signed the owner in alone must not become an admin's. An
            # admin keeps the keys: a new password must not drop the second step.
            if existing.role != "admin":
                forget_all(db, existing)
            existing.role = "admin"
            existing.password_hash = hash_password(password)
            # MEH-4900: whoever was signed in with the old password is out.
            existing.password_changed_at = datetime.now(timezone.utc)
            existing.token_version = (existing.token_version or 1) + 1
            existing.is_blocked = False
            # MEH-1553: admins are provisioned out-of-band, not via the email
            # verification flow — stamp verified so they don't see the verify
            # banner and aren't blocked by require_verified_email.
            existing.email_verified = True
            db.commit()
            print(f"✓ עודכן {email} → role=admin, סיסמה אופסה")
        else:
            user = User(
                email=email,
                name="מהמקור אדמין",
                password_hash=hash_password(password),
                role="admin",
                # MEH-1553: see the existing-user branch above — admins are
                # verified by provisioning, never through the email flow.
                email_verified=True,
            )
            db.add(user)
            db.commit()
            print(f"✓ נוצר משתמש אדמין חדש: {email}")
        print("\nכניסה: http://localhost:3000/login")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    sys.exit(main())
