"""The callers that called a route handler as a function call the plain function. Repo root. Exact text; stops if one is missing."""
import pathlib
E=[("backend/app/services/mcp_admin_writes.py",[
 ("from app.routers.admin_outreach import create_lead, mint_prefill_token, update_lead\n","from app.services.outreach_leads import add_lead, change_lead, new_prefill_token\n"),
 ("create_lead(data=data, _=ctx.session.user, db=ctx.db)","add_lead(data=data, db=ctx.db)"),
 ("update_lead(\n            lead_id=lead_id, data=data, _=ctx.session.user, db=ctx.db\n        )","change_lead(lead_id=lead_id, data=data, db=ctx.db)"),
 ("mint_prefill_token(\n            lead_id=lead_id, _=ctx.session.user, db=ctx.db\n        )","new_prefill_token(lead_id=lead_id, db=ctx.db)")]),
 ("backend/app/services/mcp_owner_reviews.py",[
 ("from app.routers.producer_me_analytics import producer_analytics\n","from app.services.business_analytics import business_analytics\n"),
 ("producer_analytics(user=ctx.session.user, db=ctx.db)","business_analytics(user=ctx.session.user, db=ctx.db)"),
 ("reads routers/producer_me_analytics.producer_analytics","reads services/business_analytics.business_analytics")]),
 ("backend/app/routers/admin_owned_merge.py",[
 ("from app.routers.admin import admin_delete_producer\n","from app.services.business_delete import delete_business\n"),
 ("    admin_delete_producer(other_id, background_tasks, user, db)","    delete_business(other_id, background_tasks, db)")]),
 ("backend/app/routers/admin_draft_merge.py",[
 ("from app.routers.admin import admin_delete_producer\n","from app.services.business_delete import delete_business\n"),
 ("    admin_delete_producer(body.target_producer_id, background_tasks, user, db)","    delete_business(body.target_producer_id, background_tasks, db)")])]
for f,xs in E:
    p=pathlib.Path(f); s=p.read_text("utf-8")
    for a,b in xs:
        assert s.count(a)==1,(f,a,s.count(a)); s=s.replace(a,b)
    p.write_text(s,"utf-8")
