"""The fixed half of the model-approval trial (docs/ops/model-approval-trial.md).

It runs the script's own cases, then checks on the real module that each
subject Sapir kept is refused even beside a harmless file.
"""
import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "pr" / "model-approval.py"
_spec = importlib.util.spec_from_file_location("model_approval", SCRIPT)
model_approval = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(model_approval)

HARMLESS = {"filename": "frontend/components/ProducerCard.jsx", "status": "modified", "patch": "+x", "changes": 1}


def test_own_cases_pass():
    assert model_approval.self_test() == 0


def test_a_harmless_file_alone_may_go_to_a_model():
    assert model_approval.reasons([HARMLESS]) == []


@pytest.mark.parametrize("path", [
    "backend/alembic/versions/20261224_x.py",
    "backend/app/routers/auth.py",
    "frontend/components/orders/OrderPayments.jsx",
    "frontend/app/[locale]/terms/page.jsx",
    "frontend/components/admin/WhatsappBlockedSection.jsx",
    "frontend/lib/claim-token.js",
    ".claude/rules/workflow.md",
    ".github/workflows/pr-checks.yml",
    "scripts/pr/model-approval.py",
    "docs/STANDING_RULES.md",
])
def test_what_sapir_kept_is_never_a_models(path):
    assert model_approval.reasons([HARMLESS, {**HARMLESS, "filename": path}])
