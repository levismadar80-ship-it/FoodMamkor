# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   auth_email_copy_en
Purpose:  The English twin of auth_email_copy: what a customer on the English
          site (/en) reads by email about her account, under the same names.
Touches:  nothing.
Does NOT: hold a business's text or an admin's: those stay in Hebrew.
          DO NOT add a sentence the Hebrew email does not say.
Related:  auth_email_copy.py (the Hebrew, approved by Sapir), auth_emails.py
          (the senders), app/data/site_languages.py,
          tests/test_english_account_emails.py
History:  MEH-4467 (creation)
"""

GREETING = "Hello {name},"
GREETING_NO_NAME = "Hello,"
SIGN_OFF = "The Mehamakor team"
COPY_THE_LINK = "If the button doesn't work, copy this link into your browser:"

RESET_SUBJECT = "Reset your Mehamakor password"
RESET_ASKED = "We got a request to reset the password of your Mehamakor account."
RESET_LINK = "To choose a new password, open this link. It works for one hour."
RESET_PRESS = "To choose a new password, press the button. The link works for one hour."
RESET_BUTTON = "Reset password"
RESET_NOT_YOU = (
    "If you didn't ask for this, you can ignore this email. Your account is safe."
)

VERIFY_SUBJECT = "Verify your email address for Mehamakor"
VERIFY_LINK = "To verify your email address, open this link:"
VERIFY_PRESS = "To verify your email address, press the button:"
VERIFY_BUTTON = "Verify email"
VERIFY_VALID = "The link works for 24 hours."
VERIFY_NOT_YOU = "If you didn't sign up for Mehamakor, you can ignore this email."

MOVE_SUBJECT = "Confirm your new email address for Mehamakor"
MOVE_LINK = "To confirm the new address of your account, open this link:"
MOVE_PRESS = "To confirm the new address of your account, press the button:"
MOVE_BUTTON = "Confirm address"
MOVE_NOT_YOU = "If you didn't ask to change your address, you can ignore this email."

WELCOME_SUBJECT = "Welcome to Mehamakor"
# As the English site says it (frontend/messages/en.json «seo.site.description»).
WELCOME_ABOUT = (
    "Mehamakor is where you find food from local businesses. "
    "You order from the business and pay it directly."
)
WELCOME_NEXT = "What now?"
WELCOME_FIND = "Find businesses by city or category"
WELCOME_MAP = "Open the map and see what is near you"
WELCOME_SAVE = "Save your favorites so you don't lose them"
WELCOME_QUESTION = "Have a question? Just reply to this email."
WELCOME_BUTTON = "Find businesses"

TRIED_SUBJECT = "Sign-up attempt on Mehamakor: you already have an account"
TRIED_SIGN_IN_BODY = (
    "{greeting}\n\n"
    "Someone tried to sign up for Mehamakor with this email address.\n"
    "There is already an account here with a password. If it was you, you can sign in.\n\n"
    "Sign in: {login_url}\n\n"
    "If it wasn't you, your password was not exposed and there is nothing to do.\n"
    "{sign_off}"
)
TRIED_PROVIDER_BODY = (
    "{greeting}\n\n"
    "Someone tried to sign up for Mehamakor with this email address.\n"
    "There is already an account here through {provider}. If it was you, you can sign in.\n\n"
    "Sign in: {login_url}\n\n"
    "If it wasn't you, your account was not harmed and there is nothing to do.\n"
    "{sign_off}"
)

DELETED_SUBJECT = "Your Mehamakor account was deleted"
DELETED_BODY = (
    "{greeting}\n\n"
    "Your Mehamakor account was deleted for good, "
    "along with your favorites, products and reviews. "
    "A registration for an event or a workshop is kept for up to 30 days after its date. "
    "Orders you placed stay with the business, without your name, phone and address. "
    "Billing records are kept as the law requires, without personal details.\n\n"
    "If you didn't ask to delete the account, contact us right away.\n\n"
    "Contact us: {contact_url}\n\n"
    "{sign_off}"
)

EMAIL_CHANGED_SUBJECT = "The email address of your Mehamakor account was changed"
EMAIL_CHANGED_BODY = (
    "{greeting}\n\n"
    "The email address of your Mehamakor account was changed to {new_email}.\n"
    "From now on, messages from the site go to the new address.\n\n"
    "If you changed it, there is nothing to do.\n"
    "If you didn't, contact us right away and we will get the account back to you.\n\n"
    "Contact us: {contact_url}\n\n"
    "{sign_off}"
)

SIGN_IN_CHANGED_SUBJECT = "The password of your Mehamakor account was changed"
PASSKEYS_STILL_IN = (
    "You can still sign in without a password from devices you added. "
    "Devices on the list: {passkeys}.\n"
    "See or remove devices: {settings_url}\n\n"
)
SIGN_IN_CHANGED_BODY = (
    "{greeting}\n\n"
    "The password of your Mehamakor account was just changed, "
    "and every other device that was signed in was signed out.\n\n"
    "{still_in}"
    "If you changed it, there is nothing to do.\n"
    "If you didn't, choose a new password right away and tell us.\n\n"
    "Choose a new password: {forgot_url}\n"
    "Contact us: {contact_url}\n\n"
    "{sign_off}"
)
