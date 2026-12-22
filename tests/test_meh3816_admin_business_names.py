"""MEH-3816 (design sweep rows 72-73): two admin lists showed a business only
as its id. GET /admin/audit-log now carries `target_name` (the business name
when the row's target is a business) and GET /admin/category-requests carries
`producer_name` per request. Both are read with one query per page, no column.
"""

import uuid

from app.models.admin_ops import AdminAuditLog, CategoryRequest

from tests.conftest import auth_header, make_producer, make_user


def _audit_items(client, admin):
    resp = client.get("/admin/audit-log", headers=auth_header(admin))
    assert resp.status_code == 200, resp.text
    return resp.json()["items"]


def test_audit_log_row_on_a_business_carries_its_name(client, db):
    admin = make_user(db, role="admin")
    producer = make_producer(db, name="מאפיית הבדיקה", status="approved")
    resp = client.post(
        f"/admin/producers/{producer.id}/toggle-status", headers=auth_header(admin)
    )
    assert resp.status_code == 200, resp.text
    (item,) = _audit_items(client, admin)
    assert item["target_type"] == "producer"
    assert item["target_name"] == "מאפיית הבדיקה"


def test_audit_log_other_targets_have_no_name(client, db):
    """A user target, a slug and a business that no longer exists: no name,
    and the list still loads."""
    admin = make_user(db, role="admin")
    target = make_user(db, role="consumer")
    for target_type, target_id in (
        ("user", str(target.id)),
        ("slug", "about"),
        ("producer", "not-a-uuid"),
        ("producer", str(uuid.uuid4())),
        (None, None),
    ):
        db.add(
            AdminAuditLog(
                actor_id=admin.id,
                action="POST /x",
                target_type=target_type,
                target_id=target_id,
            )
        )
    db.commit()
    items = _audit_items(client, admin)
    assert len(items) == 5
    assert all(i["target_name"] is None for i in items)


def test_category_request_carries_the_business_name(client, db):
    admin = make_user(db, role="admin")
    producer = make_producer(db, name="משק התבלינים")
    db.add(CategoryRequest(requested_name="תבלינים", producer_id=producer.id))
    db.add(CategoryRequest(requested_name="תבלינים", producer_id=None))
    db.commit()
    resp = client.get("/admin/category-requests", headers=auth_header(admin))
    assert resp.status_code == 200, resp.text
    (group,) = resp.json()
    names = sorted(r["producer_name"] or "" for r in group["requests"])
    assert names == ["", "משק התבלינים"]
