import pytest
from app import create_app


@pytest.fixture()
def client(tmp_path):
    db_file = tmp_path / "test_econova.db"
    app = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_file}",
            "AUTO_SEED": True,
        }
    )
    with app.test_client() as test_client:
        yield test_client


def test_health_and_role_header(client):
    res = client.get("/api/health", headers={"X-User-Role": "Donor"})
    assert res.status_code == 200
    body = res.get_json()
    assert body["status"] == "ok"
    assert body["active_role"] == "Donor"

    bad_role = client.get("/api/health", headers={"X-User-Role": "UnknownRole"})
    assert bad_role.status_code == 400


def test_reject_missing_checklist_and_extra_fields(client):
    res = client.post(
        "/api/donations",
        json={
            "title": "Fresh Pasta",
            "category": "Cooked Meals",
            "quantity": 20,
            "unit": "meals",
            "pickup_window": "Today 16:00",
            "location": "10 Main St",
            "donor_name": "Bistro",
            "check_sealed": True,
            "check_no_spoilage": False,
            "check_within_window": True,
        },
    )
    assert res.status_code == 400

    extra_field_res = client.post(
        "/api/donations",
        json={
            "title": "Fresh Pasta",
            "category": "Cooked Meals",
            "quantity": 20,
            "unit": "meals",
            "pickup_window": "Today 16:00",
            "location": "10 Main St",
            "donor_name": "Bistro",
            "check_sealed": True,
            "check_no_spoilage": True,
            "check_within_window": True,
            "unexpected_sensor": "4",
        },
    )
    assert extra_field_res.status_code == 400


def test_donation_lifecycle_and_impact_update(client):
    before_impact = client.get("/api/impact").get_json()

    create_res = client.post(
        "/api/donations",
        headers={"X-User-Role": "Donor"},
        json={
            "title": "Vegetable Soup Batch",
            "category": "Cooked Meals",
            "quantity": 30,
            "unit": "meals",
            "pickup_window": "Today 15:00 - 17:00",
            "location": "412 Elm Ave",
            "donor_name": "Saffron Table Bistro",
            "prepared_hours_ago": 1.0,
            "check_sealed": True,
            "check_no_spoilage": True,
            "check_within_window": True,
        },
    )
    assert create_res.status_code == 201
    donation = create_res.get_json()["donation"]
    assert donation["safe_window_hours"] == 4

    claim_res = client.patch(
        f"/api/donations/{donation['id']}/claim",
        headers={"X-User-Role": "NGO Receiver"},
        json={"assigned_ngo": "Hope Community Kitchen"},
    )
    assert claim_res.status_code == 200
    assert claim_res.get_json()["donation"]["status"] == "Matched"

    pickup_res = client.patch(
        f"/api/donations/{donation['id']}/status",
        json={"status": "Picked Up"},
    )
    assert pickup_res.status_code == 200

    deliver_res = client.patch(
        f"/api/donations/{donation['id']}/status",
        json={"status": "Delivered"},
    )
    assert deliver_res.status_code == 200
    assert deliver_res.get_json()["donation_record"]["pathway"] == "Food Donation"

    after_impact = client.get("/api/impact").get_json()
    assert after_impact["total_meals_saved"] == before_impact["total_meals_saved"] + 30
    assert (
        after_impact["verified_donations_completed"]
        == before_impact["verified_donations_completed"] + 1
    )


def test_transactional_reroute_to_biogas_and_verify(client):
    listings = client.get("/api/donations").get_json()["donations"]
    target = next(item for item in listings if item["status"] == "Listed")

    reroute_res = client.post(f"/api/donations/{target['id']}/reroute-to-biogas")
    assert reroute_res.status_code == 201
    data = reroute_res.get_json()
    assert data["donation"]["status"] == "Rerouted"
    assert data["biogas_request"]["source_donation_id"] == target["id"]

    biogas_id = data["biogas_request"]["id"]
    for stage in ("Collected", "Processing", "Biogas Verified"):
        step_res = client.patch(
            f"/api/biogas/requests/{biogas_id}/status",
            headers={"X-User-Role": "Biogas Operator"},
            json={"status": stage},
        )
        assert step_res.status_code == 200

    csv_res = client.get("/api/records/export?pathway=Waste-to-Biogas")
    assert csv_res.status_code == 200
    csv_text = csv_res.get_data(as_text=True)
    assert "Waste-to-Biogas" in csv_text
    assert "Food Donation" not in csv_text
