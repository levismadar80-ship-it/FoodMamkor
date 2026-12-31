#!/usr/bin/env python3
"""
Module:   uniform_words
Purpose:  One wording for one thing in he.json: a failure, a button, a wait, an
          empty field, «עמוד» and not «דף». Applies the tables below, and
          with no --write only lists what would change.
How:      TEXTS swaps a whole text wherever it appears. KEYS sets one key, and
          only while it still holds the text it was written for. PAGE changes
          the word «דף» inside a sentence. Quote marks don't count in a match.
Leaves:   legal texts (they carry a version), and names: דף הבית, דף היום.
          --write also swaps the same text, whole and in quotes, in the
          server and the tests. --check fails on a second wording.
Usage:    python3 scripts/codemods/uniform_words.py [--write | --check]
After:    ruff format; WRITE_CHAT_KNOWLEDGE=1 vitest ChatFaqSync ChatKnowledgeSync;
          --update-baseline of messages-hygiene-guard; read each text that
          SiteClaimsEnforced lists; the tests that press a button by its name.
History:  MEH-4467 (Sapir 31/12/2026)
"""

import hashlib
import json
import re
import sys
from pathlib import Path

HE = Path(__file__).resolve().parents[2] / "frontend/messages/he.json"
# A name of the feature, or Facebook's own word.
SKIP = ("oauth_authorize.admin_scope_write", "story.canvas.owner.links.facebook")
EN = HE.with_name("en.json")
LEGAL = ("terms.", "terms_business.", "privacy.", "accessibility.", "social_consent.")

COULD_NOT_SAVE = "לא הצלחנו לשמור. נסו שוב."
COULD_NOT_SEND = "לא הצלחנו לשלוח. נסו שוב."
COULD_NOT_UPLOAD = "לא הצלחנו להעלות את התמונה. נסו שוב."
WENT_WRONG = "משהו השתבש. נסו שוב."
DID_NOT_WORK = "הפעולה לא הצליחה. נסו שוב."

TEXTS = {
    # Failures: «לא הצלחנו…», then what to do.
    "השמירה נכשלה. נסו שוב.": COULD_NOT_SAVE,
    "שגיאה בשמירה, נסו שוב": COULD_NOT_SAVE,
    "לא הצלחנו לשמור, נסו שוב": COULD_NOT_SAVE,
    "לא הצלחנו לשמור. אפשר לנסות שוב.": COULD_NOT_SAVE,
    "השמירה לא הצליחה. כדאי לנסות שוב.": COULD_NOT_SAVE,
    "לא נשמר, אפשר לנסות שוב": COULD_NOT_SAVE,
    "השמירה נכשלה, נסי שוב": "לא הצלחנו לשמור. נסי שוב",
    "השמירה לא הצליחה. בדקו את החיבור ונסו שוב.": "לא הצלחנו לשמור. בדקו את החיבור ונסו שוב.",
    "לא הצלחנו לשמור. כדאי לנסות שוב בעוד רגע.": "לא הצלחנו לשמור. נסו שוב בעוד רגע.",
    "העלאת התמונה נכשלה. נסו שוב.": COULD_NOT_UPLOAD,
    "העלאת התמונה לא הצליחה. נסו שוב.": COULD_NOT_UPLOAD,
    "שגיאה בהעלאת התמונה. נסו שוב": COULD_NOT_UPLOAD,
    "שגיאה בהעלאת תמונה. נסו שוב": COULD_NOT_UPLOAD,
    "התמונה לא עלתה. אפשר לנסות שוב.": COULD_NOT_UPLOAD,
    "העלאת הלוגו נכשלה. נסו שוב.": "לא הצלחנו להעלות את הלוגו. נסו שוב.",
    "העלאת הצילום לא הצליחה. נסו שוב.": "לא הצלחנו להעלות את הצילום. נסו שוב.",
    "השליחה נכשלה. נסו שוב.": COULD_NOT_SEND,
    "השליחה לא הצליחה. נסו שוב.": COULD_NOT_SEND,
    "שגיאה בשליחה. נסו שוב": COULD_NOT_SEND,
    "שגיאה בשליחה, נסו שוב מאוחר יותר": "לא הצלחנו לשלוח. נסו שוב מאוחר יותר.",
    "הבקשה לא נשלחה. אפשר לנסות שוב.": "לא הצלחנו לשלוח את הבקשה. נסו שוב.",
    "שגיאה בשליחת הבקשה. נסו שוב": "לא הצלחנו לשלוח את הבקשה. נסו שוב.",
    "שליחת הבקשה נכשלה. נסו שוב.": "לא הצלחנו לשלוח את הבקשה. נסו שוב.",
    "שליחת הבקשה לא הצליחה. נסו שוב.": "לא הצלחנו לשלוח את הבקשה. נסו שוב.",
    "שליחת הטופס נכשלה. אפשר לשלוח לנו מייל ישירות.": "לא הצלחנו לשלוח את הטופס. אפשר לשלוח לנו מייל ישירות.",
    "המחיקה לא הצליחה. נסו שוב.": "לא הצלחנו למחוק. נסו שוב.",
    "לא הוסר, אפשר לנסות שוב": "לא הצלחנו להסיר. נסו שוב.",
    "המבצע לא נשמר, אפשר לנסות שוב": "לא הצלחנו לשמור את המבצע. נסו שוב.",
    "שגיאה בעדכון הסיסמה, נסו שוב": "לא הצלחנו לעדכן את הסיסמה. נסו שוב.",
    "שגיאה ביצירת האירוע. נסו שוב.": "לא הצלחנו ליצור את האירוע. נסו שוב.",
    "העתקת הקישור נכשלה. נסו שוב.": "לא הצלחנו להעתיק את הקישור. נסו שוב.",
    "לא הצלחנו להתחבר, נסו שוב": "לא הצלחנו להתחבר. נסו שוב.",
    "לא הצלחנו להוסיף את המכשיר. אפשר לנסות שוב.": "לא הצלחנו להוסיף את המכשיר. נסו שוב.",
    "לא הצלחנו לצרף אתכם. אפשר לנסות שוב.": "לא הצלחנו לצרף אתכם. נסו שוב.",
    "לא הצלחנו לעצור. אפשר לנסות שוב.": "לא הצלחנו לעצור. נסו שוב.",
    "הייבוא לא הצליח. נסו שוב בעוד כמה דקות.": "לא הצלחנו לייבא. נסו שוב בעוד כמה דקות.",
    "החיפוש לא הצליח.": "לא הצלחנו לחפש.",
    "שגיאה, נסו שוב": WENT_WRONG,
    "משהו השתבש, נסו שוב": WENT_WRONG,
    "משהו השתבש, אפשר לנסות שוב": WENT_WRONG,
    "משהו נתקע. נסו שוב.": WENT_WRONG,
    "הפעולה נכשלה. נסו שוב.": DID_NOT_WORK,
    "הפעולה לא הצליחה, נסו שוב": DID_NOT_WORK,
    "הפעולה לא הצליחה. אפשר לנסות שוב.": DID_NOT_WORK,
    "מחיקת בית העסק נכשלה. נסו שוב.": "לא הצלחנו למחוק את בית העסק. נסו שוב.",
    "מחיקת הקטגוריה נכשלה. נסו שוב.": "לא הצלחנו למחוק את הקטגוריה. נסו שוב.",
    "שמירת הקטגוריה נכשלה. נסו שוב.": "לא הצלחנו לשמור את הקטגוריה. נסו שוב.",
    "טעינת הרשימה נכשלה.": "לא הצלחנו לטעון את הרשימה.",
    "טעינת הבקשות נכשלה": "לא הצלחנו לטעון את הבקשות.",
    "טעינת הצילומים נכשלה": "לא הצלחנו לטעון את הצילומים.",
    "טעינת הסרטונים נכשלה": "לא הצלחנו לטעון את הסרטונים.",
    "החיפוש נכשל, נסי שוב": "לא הצלחנו לחפש. נסי שוב",
    "האימות נכשל": "לא הצלחנו לאמת",
    "הבקשה לא נשלחה. אפשר לנסות שוב מאוחר יותר, או לכתוב לנו.": "לא הצלחנו לשלוח את הבקשה. נסו שוב מאוחר יותר, או כתבו לנו.",
    "העלאת התמונה נכשלה": "לא הצלחנו להעלות את התמונה",
    "האימות לא הצליח. אפשר לנסות שוב": "לא הצלחנו לאמת. נסו שוב",
    "לא הצלחנו לאשר עם מפתח הגישה. כדאי לנסות שוב.": "לא הצלחנו לאשר עם מפתח הגישה. נסו שוב.",
    "שגיאה בהעלאת התמונה. נסו שוב בעוד רגע": "לא הצלחנו להעלות את התמונה. נסו שוב בעוד רגע",
    "השליחה נכשלה. אפשר לנסות שוב בעוד כמה דקות.": "לא הצלחנו לשלוח. נסו שוב בעוד כמה דקות.",
    "לא הצלחנו לשלוח קוד. אפשר לנסות שוב בעוד רגע.": "לא הצלחנו לשלוח קוד. נסו שוב בעוד רגע.",
    "לא הצלחנו לטעון את הלוח. כדאי לנסות שוב בעוד רגע.": "לא הצלחנו לטעון את הלוח. נסו שוב בעוד רגע.",
    "לא הצלחנו לשלוח את ההזמנה לדוגמה. אפשר לנסות שוב בעוד כמה דקות.": "לא הצלחנו לשלוח את ההזמנה לדוגמה. נסו שוב בעוד כמה דקות.",
    "לא הצלחנו להביא את רשימת היישובים. אפשר לנסות שוב בעוד כמה דקות.": "לא הצלחנו להביא את רשימת היישובים. נסו שוב בעוד כמה דקות.",
    "לא הצלחנו לקרוא את הגיליון כרגע. אפשר לנסות שוב בעוד כמה דקות.": "לא הצלחנו לקרוא את הגיליון כרגע. נסו שוב בעוד כמה דקות.",
    "ההעתקה לא הצליחה. אפשר לסמן את הקישור ולהעתיק ידנית.": "לא הצלחנו להעתיק. אפשר לסמן את הקישור ולהעתיק ידנית.",
    "הבדיקה לא הצליחה.": "לא הצלחנו לבדוק.",
    "הייצוא נכשל. אפשר לנסות שוב.": "לא הצלחנו לייצא. נסו שוב.",
    "האפשרויות לא נשמרו. נסו שוב.": "לא הצלחנו לשמור את האפשרויות. נסו שוב.",
    # Waiting: what is happening, «ב…» or «טעינת…».
    "שומרים…": "בשמירה…",
    "שומרת…": "בשמירה…",
    "שולחים…": "בשליחה…",
    "שולחת…": "בשליחה…",
    "שולח…": "בשליחה…",
    "מעלים…": "בהעלאה…",
    "טוענת…": "בטעינה…",
    "מחפשת…": "בחיפוש…",
    "מחפשים…": "בחיפוש…",
    "בודקת…": "בבדיקה…",
    "מעלה תמונה…": "העלאת תמונה…",
    "מעלה תמונה {n} מתוך {total}…": "העלאת תמונה {n} מתוך {total}…",
    "מעלה את הלוגו…": "העלאת הלוגו…",
    "מעלה את הצילום…": "העלאת הצילום…",
    "טוענים את החנות…": "טעינת החנות…",
    "טוענים את הסלים של היום…": "טעינת הסלים של היום…",
    "טוענים את הסל…": "טעינת הסל…",
    "טוענים את ההזמנה…": "טעינת ההזמנה…",
    "שולחים שוב…": "בשליחה…",
    "יוצרים…": "ביצירה…",
    "מוחקים…": "במחיקה…",
    "יוצרת קישור…": "יצירת קישור…",
    "מעדכנים…": "בעדכון…",
    "בודקים את התמונות…": "בדיקת התמונות…",
    "יוצרים תיאור…": "יצירת תיאור…",
    "בודקים את הבקשה…": "בדיקת הבקשה…",
    "בודקים את האתר…": "בדיקת האתר…",
    # Buttons.
    "סגרו": "סגירה",
    "בטלו": "ביטול",
    "סגרו חלונית": "סגירת החלונית",
    "סגרו תצוגה": "סגירת התצוגה",
    "בטלו את ההצטרפות": "ביטול ההצטרפות",
    "הוסיפו למועדפים": "הוספה למועדפים",
    "הוסיפו מיקום": "הוספת מיקום",
    "מחקו מיקום": "מחיקת מיקום",
    "ערכו מיקום": "עריכת מיקום",
    "ערכו תיאור": "עריכת התיאור",
    "ערכו את העסק": "עריכת העסק",
    "שמרו שינויים": "שמירת השינויים",
    "שמרו הגדרות": "שמירת ההגדרות",
    # An empty field: «כתבו» or «בחרו», and what.
    "שם מלא הוא שדה חובה": "כתבו שם מלא",
    "שם הוא שדה חובה": "כתבו שם",
    "שם המוצר הוא שדה חובה": "כתבו את שם המוצר",
    "הזינו סיסמה": "כתבו סיסמה",
    "הזינו את המייל שאיתו נרשמתם": "כתבו את המייל שאיתו נרשמתם",
    "הזינו את הקוד שקיבלתם בוואטסאפ.": "כתבו את הקוד שקיבלתם בוואטסאפ.",
    "הזינו את כתובת המייל ונשלח קישור לאיפוס סיסמה.": "כתבו את כתובת המייל ונשלח קישור לאיפוס סיסמה.",
    "יש לאמת את כתובת המייל תחילה כדי לפרסם.": "אמתו קודם את כתובת המייל כדי לפרסם.",
    "יש לאמת את כתובת המייל תחילה כדי לקבל את החנות.": "אמתו קודם את כתובת המייל כדי לקבל את החנות.",
    "יש לאשר את תנאי השימוש לפני ההצטרפות": "אשרו את תנאי השימוש כדי להצטרף",
    "יש לאשר את ההצהרה לפני ההצטרפות": "אשרו את ההצהרה כדי להצטרף",
    "יש לאשר את הצהרת החקלאית לפני ההצטרפות": "אשרו את הצהרת החקלאית כדי להצטרף",
    'יש לפרט את סיבת הדחייה כשנבחר "אחר"': 'בחרתם "אחר", אז כתבו את סיבת הדחייה',
    "יש למלא שם מלא": "כתבו שם מלא",
    "יש למלא כתובת מייל": "כתבו כתובת מייל",
    "יש לבחור סיסמה": "בחרו סיסמה",
    "יש למלא שם עסק": "כתבו את שם העסק",
    "יש למלא מספר טלפון תקין": "כתבו מספר טלפון מלא",
    "יש למלא יישוב": "כתבו יישוב",
    "יש לבחור יישוב מהרשימה": "בחרו יישוב מהרשימה",
    "יש לבחור לפחות קטגוריה אחת": "בחרו לפחות קטגוריה אחת",
    "יש לכתוב משוב": "כתבו משוב",
    "יש למלא איסוף או משלוח": "בחרו איסוף או משלוח",
    "יש למלא גם את תחילת האיסוף וגם את סופו": "כתבו גם את תחילת האיסוף וגם את סופו",
    "יש למלא הערה": "כתבו הערה",
    "יש להזין מספר שלם": "כתבו מספר שלם",
    "יש למלא את שם בית העסק": "כתבו את שם בית העסק",
    "יש לבחור עיר": "בחרו עיר",
    "יש להזין מספר טלפון ישראלי תקין כדי להפעיל": "כדי להפעיל, כתבו מספר טלפון ישראלי מלא",
    "יש לפרט מה נדרש להשלים.": "כתבו מה צריך להשלים.",
    'יש לבחור סיבה, ולפרט כשנבחר "אחר".': 'בחרו סיבה. אם בחרתם "אחר", כתבו מה הסיבה.',
}

TEXTS_EN = {
    # The same failure, the same words.
    "Save failed. Please try again.": "We couldn't save. Try again.",
    "Saving failed. Try again.": "We couldn't save. Try again.",
    "We couldn't save. Please try again.": "We couldn't save. Try again.",
    "Couldn't save. Try again": "We couldn't save. Try again.",
    "Couldn't save. Try again.": "We couldn't save. Try again.",
    "We couldn't save that. Please try again.": "We couldn't save. Try again.",
    "Save error. Please try again": "We couldn't save. Try again.",
    "Save error, please try again": "We couldn't save. Try again.",
    "The image didn't upload. Try again.": "We couldn't upload the photo. Try again.",
    "Photo upload failed. Please try again.": "We couldn't upload the photo. Try again.",
    "Something got stuck. Try again.": "Something went wrong. Try again.",
    "Error, please try again": "Something went wrong. Try again.",
    "An error occurred. Please try again": "Something went wrong. Try again.",
    "Something went wrong, try again": "Something went wrong. Try again.",
    "Something went wrong. Please try again": "Something went wrong. Try again.",
    "Something went wrong. Try again in a moment": "Something went wrong. Try again in a moment.",
    "That did not work. Please try again.": "That didn't work. Try again.",
    "That didn't work. Please try again.": "That didn't work. Try again.",
    "We could not load the messages.": "We couldn't load the messages.",
    "We couldn't load your products": "We couldn't load your products.",
    "Not saved, try again": "We couldn't save. Try again.",
    "Couldn't save, try again": "We couldn't save. Try again.",
    "The sale was not saved, try again": "We couldn't save the sale. Try again.",
    "Not removed, try again": "We couldn't remove it. Try again.",
    "We couldn't connect, try again": "We couldn't connect. Try again.",
    "Image upload failed. Try again.": "We couldn't upload the photo. Try again.",
    "Upload error. Try again": "We couldn't upload the photo. Try again.",
    "The photo did not upload. Try again.": "We couldn't upload the photo. Try again.",
    "Couldn't send. Try again.": "We couldn't send it. Try again.",
    "Sending the request failed. Try again.": "We couldn't send the request. Try again.",
    "The request was not sent. Try again.": "We couldn't send the request. Try again.",
    "Failed to send request. Try again.": "We couldn't send the request. Try again.",
    "Error submitting the request. Try again": "We couldn't send the request. Try again.",
    "Failed to save the category. Try again.": "We couldn't save the category. Try again.",
    "Error creating the event. Try again.": "We couldn't create the event. Try again.",
    "Error submitting the experience. Try again.": "We couldn't send the experience. Try again.",
    "The options were not saved. Try again.": "We couldn't save the options. Try again.",
    "Couldn't copy the link. Try again.": "We couldn't copy the link. Try again.",
    # The same button, label or state, the same words.
    "Saved.": "Saved",
    "Copied!": "Copied",
    "Copied! ✓": "Copied",
    "Link copied!": "Link copied",
    "✓ Verified": "Verified",
    "Whatsapp": "WhatsApp",
    "Clear the filter": "Clear filters",
    "Reset filters": "Clear filters",
    "Self pickup": "Pickup",
    "Self-pickup": "Pickup",
    "Accepting orders": "Open for orders",
    "Open to orders": "Open for orders",
    "On break": "On a break",
    "Remove image": "Remove photo",
    "Upload image": "Upload photo",
    "Submitting…": "Sending…",
    "FAQ for businesses": "Frequently asked questions for businesses",
    "Frequently-asked questions for businesses": "Frequently asked questions for businesses",
    "Go to delivery": "To delivery",
    "Go to products": "To products",
    "Go to the dashboard": "Go to dashboard",
    "To my dashboard": "Go to dashboard",
    "Your password must contain at least {min} characters": "Password must be at least {min} characters",
    "Your password must be at least {min} characters": "Password must be at least {min} characters",
    "Ships nationwide": "Nationwide delivery",
    "Nationwide shipping": "Nationwide delivery",
    "Delivery nationwide": "Nationwide delivery",
    "Delivery zones": "Delivery areas",
    "Reached its goal": "Reached the goal",
    "Fulfilled": "Completed",
    "Maximum participants": "Max participants",
    "Search a city…": "Search city…",
    "Back to login": "Back to sign in",
    "Back to site": "Back to the site",
    "The order was not found": "Order not found",
    "Event not found.": "Event not found",
    "Milk & cheese": "Dairy & cheese",
    "Fruits": "Fruit",
    "Fermented & pickled": "Ferments & pickles",
    "Prepared foods": "Ready-made foods",
    "Candles & aroma": "Candles & aromatics",
    "Spices & culinary herbs": "Spices & herbs",
    "No pending requests.": "No pending requests",
    "Badge removed.": "Badge removed",
    "Founding year": "Year founded",
    "Record of consent": "Consent record",
    "Pick a product": "Choose a product",
    "Delivery & pickup": "Delivery and pickup",
    "Products & prices": "Products and prices",
    "Kosher certificate": "Kashrut certificate",
    "Kashrut verified": "Verified kosher",
    "Create a link to this list": "Create a link to the list",
    "Free delivery above": "Free delivery over",
    "In review": "Under review",
    "Order is ready": "The order is ready",
    "Sign in to reserve a bag.": "To reserve a bag, sign in to your account.",
    "No results on Google": "No Google results found",
    "Fewer than 10 reviews, so the line won't be shown": "Fewer than 10 reviews, so the line won't show",
    "Jump to a section": "Jump to section",
    "Orders total: {total} ₪": "Orders total: ₪{total}",
    'Hi! I\'d like to register for "{title}"': 'Hi! I\'d like to sign up for "{title}"',
    "Register →": "Sign up →",
}

WORDS_EN = [
    (re.compile(r"\bplease try again"), "try again"),
    (re.compile(r"\bPlease try again"), "Try again"),
    (re.compile(r"\bDelivery nationwide\b"), "Nationwide delivery"),
    (re.compile(r"\bWe could not\b"), "We couldn't"),
    (re.compile(r"\bfavourite"), "favorite"),
    (re.compile(r"\borganis(?=e|ing|ation)"), "organiz"),
    (re.compile(r"\bcatalogue"), "catalog"),
]

# The same word is a button here and something else elsewhere.
KEYS = {
    "admin.common.save": ("שמרו", "שמירה"),
    "admin.common.delete": ("מחקו", "מחיקה"),
    "modals.install_prompt.android_cta": ("הוסיפו", "הוספה"),
    "admin.content.categories.save": ("שמרו", "שמירה"),
    "dashboard.producer.availability.vacation_confirm": ("שמרו", "שמירה"),
    "dashboard.producer.description_card.save_cta": ("שמרו", "שמירה"),
    "dashboard.producer.owner_story.save_cta": ("שמרו", "שמירה"),
    "settings.common.save_cta": ("שמרו", "שמירה"),
    "settings.locations.save_cta": ("שמרו", "שמירה"),
}

SECOND = [
    (
        re.compile(r"נכשל[הו]?[.,] (נסו|נסי|אפשר|כדאי)|^שגיאה ?(,|ב)"),
        "לא הצלחנו ל…. נסו שוב.",
    ),
    (re.compile(r"^(לא הצלחנו|משהו השתבש).*(אפשר|כדאי) לנסות שוב\.?$"), "… נסו שוב."),
    (
        re.compile(
            r"^(שומר|שולח|טוענ|מחפש|בודק|מעל|מוחק|יוצר|מעדכנ)(ים|ת|ה)?( [^…]{1,30})?…$"
        ),
        "בשמירה… / טעינת …",
    ),
    (re.compile(r"^(שמרו|סגרו|בטלו|מחקו)$"), "שמירה / סגירה / ביטול / מחיקה"),
    (
        re.compile(r"^(יש|נא|אנא) (למלא|לבחור|להזין|לכתוב)|^הזינו|הוא שדה חובה$"),
        "כתבו … / בחרו …",
    ),
]
# «Save» as in «to my favourites», next to a heart.
FINE = {"favorites.button.inline_label"}
# Server texts with no key of their own.
IN_CODE = {
    "יש לאמת את כתובת המייל תחילה": "אמתו קודם את כתובת המייל",
    "לא מצאנו את הדף הזה | מהמקור": "לא מצאנו את העמוד הזה | מהמקור",
}
# Tests that press a button or wait for a text by its short name.
PRESSES = (
    "frontend/e2e",
    "frontend/__tests__/AdminReviewChecklist.test.jsx",
    "frontend/__tests__/AdminSettingsShowsOnce.test.jsx",
    "frontend/__tests__/GooglePlaceLink.test.jsx",
    "frontend/__tests__/SupportContactSheet.test.jsx",
    "frontend/__tests__/ChecklistSettings.test.jsx",
)
# The assistant's facts name buttons in the middle of a sentence.
NAMES_BUTTONS = "backend/app/routers/chat.py"
PINS = "frontend/__tests__/site-claims"
CODE = {
    "backend/app": {".py"},
    "tests": {".py"},
    "frontend/__tests__": {".js", ".jsx", ".ts", ".tsx"},
    "frontend/e2e": {".js", ".mjs", ".ts"},
    # errors.js knows an unverified email by the server's own sentence.
    "frontend/lib": {".js"},
    "frontend/app": {".js"},
}

NAMES = r"(?! (?:הבית|היום|הכנה|סיכום|הפייסבוק|אחד: מה|לכל יום|עם מה לארוז))"
PAGE = re.compile(r"(?<![א-ת])([ו]?[בהלשכ]{0,2})דף(?![א-ת])" + NAMES)
FROM_PAGE = re.compile(
    r"(?<![א-ת])מדף (?=העסק|בית העסק|תוצאות|טיוטה)|(?<![א-ת])מהדף(?![א-ת])"
)
PAGES = re.compile(r"(?<![א-ת])([ו]?[בהלשכ]{0,2})(דפים|דפי)(?![א-ת])")


def plain(text):
    return re.sub(r"[«»\"״“”]", '"', text).strip()


def quoted_names(text, names):
    """A guide that names a button by its text says the button's new text."""
    return re.sub(
        r"([«\"“])([^«»\"“”]{2,40})([»\"”])",
        lambda m: m[1] + names.get(m[2], m[2]) + m[3],
        text,
    )


def try_again(text):
    """«X. נסו שוב.»: plural, a full stop before and after; a button has none."""
    text = text.replace("נסי שוב", "נסו שוב")
    return re.sub(r"(?<=[^\s.,])[.,] נסו שוב$", ". נסו שוב.", text)


def new_text(key, text, swaps):
    if key.startswith(LEGAL + SKIP):
        return text
    return try_again(one_wording(key, text, swaps))


def one_wording(key, text, swaps):
    if key in KEYS:
        old, new = KEYS[key]
        return new if text == old else text
    if plain(text) in swaps:
        return swaps[plain(text)]
    text = quoted_names(text, swaps)
    text = PAGE.sub(r"\1עמוד", text)
    text = FROM_PAGE.sub(lambda m: "מעמוד " if m[0].endswith(" ") else "מהעמוד", text)
    return PAGES.sub(lambda m: m[1] + ("עמודים" if m[2] == "דפים" else "עמודי"), text)


def walk(node, key, swaps, changes):
    if isinstance(node, dict):
        return {
            k: walk(v, f"{key}.{k}" if key else k, swaps, changes)
            for k, v in node.items()
        }
    if isinstance(node, list):
        return [walk(v, f"{key}.{i}", swaps, changes) for i, v in enumerate(node)]
    if not isinstance(node, str):
        return node
    new = new_text(key, node, swaps)
    if new != node:
        changes.append((key, node, new))
    return new


def swap_presses(root):
    short = {**TEXTS, **dict(KEYS.values()), "נסי שוב": "נסו שוב"}
    names = "|".join(sorted(map(re.escape, short), key=len, reverse=True))
    pressed = re.compile(rf"(?<=[\"'`/(|«^>])({names})(?=[\"'`$/|)»:<])")
    for start in PRESSES:
        path = root / start
        for file in [path] if path.is_file() else sorted(path.rglob("*")):
            if file.suffix not in {".js", ".jsx", ".mjs", ".ts"}:
                continue
            before = file.read_text(encoding="utf-8")
            text = pressed.sub(lambda m: short[m[1]], before)
            if text != before:
                file.write_text(text, encoding="utf-8")
                print(file.relative_to(root), file=sys.stderr)
    chat = root / NAMES_BUTTONS
    text = chat.read_text(encoding="utf-8")
    chat.write_text(quoted_names(text, TEXTS), encoding="utf-8")


def sha12(text):
    return hashlib.sha256(text.encode()).hexdigest()[:12]


def move_pins(root, changes):
    """The claims were checked against these texts; a word for the same thing
    changed and no claim did, so the pin follows the text it was made for."""
    for path in sorted((root / PINS).iterdir()):
        text = path.read_text(encoding="utf-8")
        for key, old, new in changes:
            at = re.escape(key)
            text = re.sub(
                rf'("?{at}"?[:\s]\s*\{{?\s*(?:sha:\s*)?"?){sha12(old)}\b',
                rf"\g<1>{sha12(new)}",
                text,
            )
        path.write_text(text, encoding="utf-8")


def swap_literals(changes):
    """The same text, whole and in quotes, in the server and in the tests."""
    root, pairs = HE.parents[2], dict(IN_CODE)
    for _, old, new in changes:
        if len(old.split()) >= 3 and "\n" not in old:
            pairs.setdefault(old, new)
    for folder, kinds in CODE.items():
        for path in sorted((root / folder).rglob("*")):
            if path.suffix not in kinds or path.is_symlink():
                continue
            text = before = path.read_text(encoding="utf-8")
            for old, new in pairs.items():
                for q in "\"'`":
                    end = "'" if q in new else q
                    text = text.replace(f"{q}{old}{q}", f"{end}{new}{end}")
            if text != before:
                path.write_text(text, encoding="utf-8")
                print(path.relative_to(root), file=sys.stderr)


def english_words(text):
    for pattern, word in WORDS_EN:
        text = pattern.sub(word, text)
    return text


def one_english(node, key, changes):
    if isinstance(node, dict):
        return {
            k: one_english(v, f"{key}.{k}" if key else k, changes)
            for k, v in node.items()
        }
    if isinstance(node, list):
        return [one_english(v, f"{key}.{i}", changes) for i, v in enumerate(node)]
    if not isinstance(node, str) or key.startswith(LEGAL):
        return node
    new = english_words(node)
    new = {english_words(old): say for old, say in TEXTS_EN.items()}.get(new, new)
    new = quoted_names(new, TEXTS_EN)
    if new != node:
        changes.append((key, node, new))
    return new


def second_wordings(node, key=""):
    """Texts that say one of these things in a way the tables don't know yet."""
    if isinstance(node, dict):
        for k, v in node.items():
            yield from second_wordings(v, f"{key}.{k}" if key else k)
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from second_wordings(v, f"{key}.{i}")
    elif isinstance(node, str) and not key.startswith(LEGAL + SKIP) and key not in FINE:
        for pattern, say in SECOND:
            if pattern.search(node):
                yield key, node, say


def save(path, raw, data):
    end = "\n" if raw.endswith("\n") else ""
    text = json.dumps(data, ensure_ascii=False, indent=2)
    path.write_text(text + end, encoding="utf-8")


def main():
    raw_he, raw_en = HE.read_text(encoding="utf-8"), EN.read_text(encoding="utf-8")
    he, en = [], []
    swaps = {plain(old): new for old, new in TEXTS.items()}
    new_he = walk(json.loads(raw_he), "", swaps, he)
    new_en = one_english(json.loads(raw_en), "", en)
    second = list(second_wordings(new_he))
    for key, text, say in second:
        print(f"a second wording: {key}: {text}  (say: {say})", file=sys.stderr)
    if "--check" in sys.argv:
        for key, old, new in he + en:
            print(f"{key}: {old}  (say: {new})", file=sys.stderr)
        sys.exit(1 if he or en or second else 0)
    for key, old, new in he + en:
        print(f"{key}\t{old}\t{new}".replace("\n", "/"))
    print(f"{len(he)} Hebrew texts, {len(en)} English", file=sys.stderr)
    if "--write" in sys.argv:
        save(HE, raw_he, new_he)
        save(EN, raw_en, new_en)
        swap_literals(he + en)
        swap_presses(HE.parents[2])
        move_pins(HE.parents[2], he)


if __name__ == "__main__":
    main()
