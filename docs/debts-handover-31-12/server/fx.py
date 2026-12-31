import sys
p=sys.argv[1]; s=open(p).read()
s=s.replace('["ProductOrderPhoneCode", "OutboxRowColumns", "ProductOrderNotification"]','["ProductOrderPhoneCode", "OutboxRowColumns"]')
s=s.replace('''Purpose:   What an order sends: the one-time phone code before it, and the
           outbox of messages it owes someone.
Touches:   DB tables product_order_phone_codes, product_order_notifications.
           No other side effects.''','''Purpose:   Around the messages of an order: the one-time phone code before it,
           and the delivery columns every outbox row shares.
Touches:   DB table product_order_phone_codes. No other side effects.''')
s=s.replace("imports all three back, so the old\n           paths work; order","imports both back, so the old\n           paths work; order")
s=s.replace('''            if isinstance(n, (ast.Import, ast.ImportFrom))
        ]''','''            if isinstance(n, (ast.Import, ast.ImportFrom))
            # not the ones kept only so an old import path works
            and "noqa: F401" not in lines[n.lineno - 1]
        ]''')
s=s.replace('''        back = ", ".join(f"{n} as {n}" for n in names)
        line = f"from app.models.{target[:-3]} import {back}  # noqa: E402  (moved MEH-4467; old import path kept)"
''','''        note = "  # noqa: E402  (moved MEH-4467; old import path kept)"
        module = f"from app.models.{target[:-3]} import "
        if len(names) == 1:
            line = f"{module}{names[0]} as {names[0]}{note}"
        else:
            back = "".join(f"    {n} as {n},\\n" for n in names)
            line = f"{module}({note}\\n{back})"
''')
open(p,"w").write(s)
