"""Tests for Resolution Stage 1-5 persistence, review invalidation, and auto language schema."""

from collections.abc import Callable

from fastapi.testclient import TestClient


def test_resolution_stage_4_and_5_lifecycle_and_review_invalidation(
    client_factory: Callable[[], TestClient],
) -> None:
    client = client_factory()
    # Stage 1 -> Create case starts at Stage 2 (Evidence check)
    create_resp = client.post(
        "/api/v1/resolutions",
        json={
            "incident_description": "Received urgent KYC alert asking verification code 482190 for INR 1999.",
        },
    )
    assert create_resp.status_code == 201
    case = create_resp.json()
    case_id = case["id"]
    assert case["workflow_stage"] == 2
    assert case["draft_reviewed_at"] is None
    assert "482190" not in case["incident_description"]
    assert "482190" not in case["complaint_draft"]
    assert "1999" in case["incident_description"]

    # Cannot jump directly to Stage 5 without completing Stage 4 review
    invalid_jump = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={"workflow_stage": 5},
    )
    assert invalid_jump.status_code == 400
    assert invalid_jump.json()["error"]["code"] == "REVIEW_REQUIRED_BEFORE_STAGE_5"

    # Stage 2 -> Continue to Stage 3 (Prepare Draft)
    s3_resp = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={"workflow_stage": 3},
    )
    assert s3_resp.status_code == 200
    assert s3_resp.json()["workflow_stage"] == 3

    # Stage 3 -> Save edits and enter Stage 4 (Review Your Report)
    s4_resp = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={
            "complaint_draft": "Edited local incident report draft for INR 1999 with OTP 994411 redacted.",
            "workflow_stage": 4,
        },
    )
    assert s4_resp.status_code == 200
    s4_data = s4_resp.json()
    assert s4_data["workflow_stage"] == 4
    assert s4_data["draft_reviewed_at"] is None
    assert "994411" not in s4_data["complaint_draft"]

    # Confirm Review & Save -> enters Stage 5, keeps status open until explicitly saved
    confirm_resp = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={"confirm_review": True},
    )
    assert confirm_resp.status_code == 200
    confirmed = confirm_resp.json()
    assert confirmed["workflow_stage"] == 5
    assert confirmed["draft_reviewed_at"] is not None
    assert confirmed["status"] == "open"

    # Stats should still show 0 resolved because status is open
    stats_before = client.get("/api/v1/dashboard/stats").json()
    assert stats_before["resolved_cases"] == 0
    assert stats_before["resolution_rate"] == 0.0

    # Editing reviewed draft invalidates prior review and steps back to Stage 3
    edit_after = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={"complaint_draft": "Modified report draft requiring re-review before final status."},
    )
    assert edit_after.status_code == 200
    assert edit_after.json()["workflow_stage"] == 3
    assert edit_after.json()["draft_reviewed_at"] is None

    # Confirm review again, then explicitly save Stage 5 outcome
    client.patch(f"/api/v1/resolutions/{case_id}", json={"confirm_review": True})
    final_resp = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={"status": "avoided_unsafe_payment"},
    )
    assert final_resp.status_code == 200
    assert final_resp.json()["status"] == "avoided_unsafe_payment"
    assert final_resp.json()["workflow_stage"] == 5

    # Reload list to confirm persistence across refresh
    listed = client.get("/api/v1/resolutions").json()
    assert listed[0]["workflow_stage"] == 5
    assert listed[0]["status"] == "avoided_unsafe_payment"
    assert listed[0]["draft_reviewed_at"] is not None

    stats_after = client.get("/api/v1/dashboard/stats").json()
    assert stats_after["resolved_cases"] == 1
    assert stats_after["resolution_rate"] == 100.0
