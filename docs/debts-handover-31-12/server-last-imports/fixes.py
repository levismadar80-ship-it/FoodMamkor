"""What a rename can't see: tests and scripts that name a moved function's old home in a string. python fixes.py <area>, repo root."""
import pathlib, sys
F = {
 "signin": [
  ('scripts/checks/pr-evidence-guard.sh', 'is_cve_file "$f" && cve="$f"', 'is_cve_file "$f" && { cve="$f"; router="$f"; }  # sign-in, token and upload code owes the security review wherever it lives'),
  ('tests/test_meh1641_stolen_token.py', 'where.startswith("routers/auth.py")', 'where.startswith("services/login_session.py")'),
  ('.claude/central-components.json', '    "backend/app/routers/auth.py",\n', '    "backend/app/routers/auth.py",\n    "backend/app/services/login_session.py",\n'),
  ('scripts/checks/pr-evidence-guard.sh', 'backend/app/routers/chat_owner_photo.py|', 'backend/app/services/login_session.py|\\\n    backend/app/routers/chat_owner_photo.py|'),
  ("tests/test_meh4467_logout_ends_session.py", 'where.startswith("routers/auth.py")', 'where.startswith("services/login_session.py")'),
  ("tests/test_meh4467_logout_ends_session.py", "(both in routers/auth.py)", "(both in services/login_session.py)"),
  ("tests/test_meh3305_admin_passkeys_routes.py", "auth_router.create_access_token(", "auth.create_access_token("),
  ("docs/SECURITY.md", "`backend/app/routers/auth.py` — `_set_fingerprint_cookie`", "`backend/app/services/login_session.py` — `_set_fingerprint_cookie`"),
 ],
 "phone": [
  ('scripts/checks/pr-evidence-guard.sh', 'backend/app/routers/chat_owner_photo.py|', 'backend/app/services/phone_code_send.py|\\\n    backend/app/routers/chat_owner_photo.py|'),
  ('.claude/rules/notifications.md', '  - "backend/app/routers/producer_me_review.py"\n', '  - "backend/app/routers/producer_me_review.py"\n  - "backend/app/services/phone_code_send.py"\n'),
  ("tests/_test_meh2952_send_layer__common.py", '("routers/producer_me_review.py", "_send_whatsapp_otp"', '("services/phone_code_send.py", "_send_whatsapp_otp"'),
  ("tests/test_meh4370_preview_code_claims.py", "app.routers.producer_me_review._otp_test_code_for", "app.services.phone_code_send._otp_test_code_for"),
  ("tests/test_meh2231_otp_test_numbers.py", "producer_me.engine", "phone_code_send.engine"),
  ("tests/test_meh2231_otp_test_numbers.py", "backend/app/routers/producer_me.py (_otp_test_mode_allowed", "backend/app/services/phone_code_send.py (_otp_test_mode_allowed"),
 ],
 "passkey": [
  ('scripts/checks/pr-evidence-guard.sh', 'backend/app/routers/chat_owner_photo.py|', 'backend/app/services/passkey_answers.py|\\\n    backend/app/routers/chat_owner_photo.py|'),
 ],
 "invite": [
  ('scripts/checks/pr-evidence-guard.sh', 'backend/app/routers/chat_owner_photo.py|', 'backend/app/services/owner_invite_link.py|\\\n    backend/app/routers/chat_owner_photo.py|'),
  ("tests/_test_producer_owner_invite__p02.py", "        from app.services import owner_invite_link\n", "        import app.routers.producer_owner_invite as module\n"),
  ("tests/_test_producer_owner_invite__p02.py", "owner_invite_link._email_taken", "module._email_taken"),
 ],
 "upload": [
  ('tests/test_seed_demo_producers_upload.py', '"app", "routers", "upload.py")', '"app", "services", "image_upload.py")'),
  ('.claude/rules/security-code.md', '**Magic-byte file upload validation.** `backend/app/routers/upload.py`', '**Magic-byte file upload validation.** `backend/app/services/image_upload.py`'),
  ('scripts/checks/pr-evidence-guard.sh', 'backend/app/routers/chat_owner_photo.py|', 'backend/app/services/image_upload.py|backend/app/services/menu_upload.py|\\\n    backend/app/routers/chat_owner_photo.py|'),
  ('scripts/checks/pr-evidence-guard.sh', 'backend/app/auth.py|backend/app/routers/upload.py) red=', 'backend/app/auth.py|backend/app/routers/upload.py|backend/app/services/image_upload.py) red='),
  ("tests/test_meh2551_upload_off_event_loop.py", 'with patch("app.routers.upload.settings") as s, patch(', 'with patch("app.routers.upload.settings") as s, patch(\n        "app.services.image_upload.settings", s\n    ), patch('),
  ("scripts/shared_constants.py", "        menu_import,\n", ""),
  ("scripts/shared_constants.py", "menu_import.MAX_FILES", "menu_upload.MAX_FILES"),
  ("scripts/shared_constants.py", "from app.services import favorite_alerts\n", "from app.services import favorite_alerts, menu_upload\n"),
 ],
 "chat": [
  ('frontend/__tests__/SiteChatPrompts.test.js', 'backend/app/routers/chat.py', 'backend/app/services/chat_shared.py'),
  ('frontend/__tests__/GuideQuotedNames.test.js', 'backend/app/routers/chat.py', 'backend/app/services/chat_shared.py'),
  ('docs/SECURITY.md', '`chat_owner._owner_user`', '`owner_chat_gate._owner_user`'),
  ('scripts/ai_golden/touched.sh', 'services/(chat_|', 'services/(chat_|owner_chat_gate|'),
  ('scripts/ai_golden/touched.sh', 'for f in routers/chat.py routers/chat_owner.py ', 'for f in routers/chat.py routers/chat_owner.py services/chat_shared.py services/owner_chat_gate.py '),
  ('scripts/ai_golden/touched.sh', 'for f in backend/app/routers/chat.py ', 'for f in backend/app/routers/chat.py backend/app/services/owner_chat_gate.py '),
  ("scripts/checks/brand-lexicon-baseline.txt", "backend/app/routers/chat.py\tsingular", "backend/app/services/chat_shared.py\tsingular"),
  ('scripts/checks/long-dash-guard.sh', '"services/experience_moderation.py",', '"services/chat_shared.py", "services/experience_moderation.py",'),
  ('scripts/checks/brand-lexicon-guard.sh', 'routers/chat.py (4)', 'services/chat_shared.py (4)'),
  ("tests/test_anthropic_http_client.py", '"app.routers.chat", "_get_client"', '"app.services.chat_shared", "_get_client"'),
  ("tests/test_meh4717_ai_client_timeouts.py", "_build(monkeypatch, chat)", "_build(monkeypatch, chat_shared)"),
  ("tests/test_ai_golden_chat.py", '''    chat = (_PATH.parents[2] / "backend" / "app" / "routers" / "chat.py").read_text(
        "utf-8"
    )
''', '''    app = _PATH.parents[2] / "backend" / "app"
    chat = "".join(
        (app / part).read_text("utf-8")
        for part in ("routers/chat.py", "services/chat_shared.py")
    )
'''),
 ],
 "handlers": [("tests/test_meh3180_closing.py", "admin_router.delist_business", "business_delete.delist_business")],
 "prices": [('scripts/checks/pr-evidence-guard.sh', "backend/app/services/product_options.py|", "backend/app/services/product_options.py|backend/app/models/product_prices.py|")],
 "models": [
  ('frontend/__tests__/CategoryTaxonomyGuard.test.js', 'backend/app/services/category_slug.py', 'backend/app/utils/hebrew_slug.py'),
  ('frontend/__tests__/CategoryTaxonomyGuard.test.js', 'read from category_slug.py', 'read from hebrew_slug.py'),
  ('frontend/__tests__/categoryGroupCoverage.test.js', 'backend/app/services/category_slug.py', 'backend/app/utils/hebrew_slug.py'),
  ('frontend/__tests__/SeedCategoryRegistryDrift.test.js', '"app", "services", "category_slug.py"', '"app", "utils", "hebrew_slug.py"'),
  ('frontend/__tests__/SeedCategoryRegistryDrift.test.js', 'category_slug.py', 'hebrew_slug.py'),
  ('frontend/__tests__/site-claims/ledger.js', 'backend/app/services/category_slug.py', 'backend/app/utils/hebrew_slug.py'),("tests/test_category_slug.py", '        "services",\n        "category_slug.py",', '        "utils",\n        "hebrew_slug.py",')],
}
for path, old, new in F.get(sys.argv[1], []):
    p = pathlib.Path(path); s = p.read_text("utf-8")
    if old not in s: sys.exit(f"fixes: {path}: not found: {old!r}")
    p.write_text(s.replace(old, new), "utf-8")
