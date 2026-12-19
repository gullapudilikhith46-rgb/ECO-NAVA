from datetime import timedelta
import random
from flask import Blueprint, current_app, jsonify, request
from pydantic import ValidationError
from models import BiogasFacility, BiogasRequest, DonationRecord, FoodDonation, db
from schemas import (
    ClaimFoodDonationSchema,
    CreateFoodDonationSchema,
    UpdateDonationStatusSchema,
    parse_user_role,
    serialize_biogas_request,
    serialize_donation,
    serialize_record,
)
from utils.calculations import (
    SAFE_WINDOW_HOURS,
    VALID_DONATION_TRANSITIONS,
    calculate_biogas_metrics,
    estimate_meals,
    estimate_weight_kg,
    map_category_to_waste_type,
    utc_now,
)

donations_bp = Blueprint("donations", __name__, url_prefix="/api/donations")


def _check_role_allowed(allowed_roles: set[str]):
    role = parse_user_role(request.headers.get("X-User-Role"))
    if role is not None and role not in allowed_roles:
        return (
            jsonify(
                {
                    "error": (
                        f"Role '{role}' is not permitted for this action. "
                        f"Required: {', '.join(sorted(allowed_roles))}."
                    )
                }
            ),
            403,
        )
    return None


@donations_bp.get("")
def list_donations():
    status_filter = request.args.get("status", type=str)
    category_filter = request.args.get("category", type=str)
    q = (request.args.get("q", type=str) or "").strip().lower()

    query = db.session.query(FoodDonation)
    if status_filter and status_filter != "all":
        if status_filter == "active":
            query = query.filter(FoodDonation.status.in_(["Listed", "Matched", "Picked Up"]))
        else:
            query = query.filter(FoodDonation.status == status_filter)
    if category_filter and category_filter != "all":
        query = query.filter(FoodDonation.category == category_filter)

    rows = query.all()
    if q:
        rows = [
            row
            for row in rows
            if q in row.title.lower()
            or q in row.donor_name.lower()
            or q in row.location.lower()
            or q in row.record_code.lower()
        ]

    serialized = [serialize_donation(row) for row in rows]
    # Sort active listings by computed urgency_score descending, completed/rerouted after
    serialized.sort(
        key=lambda item: (
            1 if item["status"] in {"Listed", "Matched", "Picked Up"} else 0,
            item["urgency_score"],
        ),
        reverse=True,
    )
    return jsonify({"donations": serialized, "count": len(serialized)}), 200


@donations_bp.post("")
def create_donation():
    try:
        role_err = _check_role_allowed({"Donor", "Admin"})
        if role_err:
            return role_err
        payload = CreateFoodDonationSchema.model_validate(request.get_json(silent=True) or {})
    except (ValidationError, ValueError) as exc:
        return jsonify({"error": str(exc)}), 400

    safe_hours = SAFE_WINDOW_HOURS[payload.category]
    if payload.prepared_hours_ago >= safe_hours:
        return (
            jsonify(
                {
                    "error": (
                        f"Prepared time ({payload.prepared_hours_ago}h) exceeds the "
                        f"{safe_hours}-hour preset safe window for {payload.category}."
                    )
                }
            ),
            400,
        )

    now = utc_now()
    created_at = now - timedelta(hours=payload.prepared_hours_ago)
    expires_at = created_at + timedelta(hours=safe_hours)
    record_code = f"FD-{random.randint(1055, 9999)}"

    donation = FoodDonation(
        record_code=record_code,
        title=payload.title.strip(),
        category=payload.category,
        quantity=payload.quantity,
        unit=payload.unit,
        pickup_window=payload.pickup_window.strip(),
        location=payload.location.strip(),
        notes=payload.notes.strip() if payload.notes else None,
        donor_name=payload.donor_name.strip(),
        status="Listed",
        safe_window_hours=safe_hours,
        created_at=created_at,
        expires_at=expires_at,
        check_sealed=payload.check_sealed,
        check_no_spoilage=payload.check_no_spoilage,
        check_within_window=payload.check_within_window,
    )

    db.session.add(donation)
    db.session.commit()
    return jsonify({"donation": serialize_donation(donation)}), 201


@donations_bp.patch("/<int:donation_id>/claim")
def claim_donation(donation_id: int):
    try:
        role_err = _check_role_allowed({"NGO Receiver", "Admin"})
        if role_err:
            return role_err
        payload = ClaimFoodDonationSchema.model_validate(request.get_json(silent=True) or {})
    except (ValidationError, ValueError) as exc:
        return jsonify({"error": str(exc)}), 400

    donation = db.session.get(FoodDonation, donation_id)
    if not donation:
        return jsonify({"error": f"Food donation {donation_id} not found."}), 404

    if donation.status != "Listed":
        return (
            jsonify({"error": f"Cannot claim donation in status '{donation.status}'."}),
            400,
        )

    donation.assigned_ngo = payload.assigned_ngo.strip()
    if payload.pickup_window:
        donation.pickup_window = payload.pickup_window.strip()
    donation.status = "Matched"

    db.session.commit()
    return jsonify({"donation": serialize_donation(donation)}), 200


@donations_bp.patch("/<int:donation_id>/status")
def update_donation_status(donation_id: int):
    try:
        role_err = _check_role_allowed({"NGO Receiver", "Donor", "Admin"})
        if role_err:
            return role_err
        payload = UpdateDonationStatusSchema.model_validate(request.get_json(silent=True) or {})
    except (ValidationError, ValueError) as exc:
        return jsonify({"error": str(exc)}), 400

    donation = db.session.get(FoodDonation, donation_id)
    if not donation:
        return jsonify({"error": f"Food donation {donation_id} not found."}), 404

    allowed_next = VALID_DONATION_TRANSITIONS.get(donation.status, [])
    if payload.status not in allowed_next:
        return (
            jsonify(
                {
                    "error": (
                        f"Invalid lifecycle transition from '{donation.status}' "
                        f"to '{payload.status}'."
                    )
                }
            ),
            400,
        )

    if payload.status == "Matched":
        if payload.assigned_ngo:
            donation.assigned_ngo = payload.assigned_ngo.strip()
        elif not donation.assigned_ngo:
            return jsonify({"error": "assigned_ngo is required when matching a donation."}), 400

    donation.status = payload.status
    created_record = None

    if payload.status == "Delivered":
        meals = estimate_meals(donation.quantity, donation.unit, donation.category)
        co2e_factor = current_app.config.get("FOOD_CO2E_KG_PER_MEAL", 0.75)
        co2e = round(meals * co2e_factor, 1)
        qty_display = (
            f"{donation.quantity:g} kg ({meals} meals)"
            if donation.unit == "kg"
            else f"{meals} meals"
        )
        created_record = DonationRecord(
            date=utc_now().strftime("%Y-%m-%d"),
            record_id=f"REC-{random.randint(9000, 9999)}",
            pathway="Food Donation",
            item_or_waste_type=donation.title,
            quantity_display=qty_display,
            donor_or_generator=donation.donor_name,
            recipient_or_facility=donation.assigned_ngo or "Verified Community Kitchen",
            status="Delivered",
            meals_saved=meals,
            waste_diverted_kg=0.0,
            biogas_m3=0.0,
            co2e_avoided_kg=co2e,
        )
        db.session.add(created_record)

    db.session.commit()
    response_body: dict = {"donation": serialize_donation(donation)}
    if created_record is not None:
        response_body["donation_record"] = serialize_record(created_record)
    return jsonify(response_body), 200


@donations_bp.post("/<int:donation_id>/reroute-to-biogas")
def reroute_to_biogas(donation_id: int):
    try:
        role_err = _check_role_allowed({"Donor", "Biogas Operator", "Admin"})
        if role_err:
            return role_err
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    try:
        donation = db.session.get(FoodDonation, donation_id)
        if not donation:
            return jsonify({"error": f"Food donation {donation_id} not found."}), 404

        if donation.status in {"Delivered", "Rerouted"}:
            return (
                jsonify(
                    {
                        "error": (
                            f"Donation {donation.record_code} cannot be rerouted "
                            f"from status '{donation.status}'."
                        )
                    }
                ),
                400,
            )

        waste_type = map_category_to_waste_type(donation.category)
        weight_kg = estimate_weight_kg(donation.quantity, donation.unit, donation.category)

        # Select best available BiogasFacility by capacity & shortest distance
        facilities = (
            db.session.query(BiogasFacility)
            .filter(BiogasFacility.available_capacity_kg >= weight_kg)
            .order_by(BiogasFacility.distance_km.asc())
            .all()
        )
        matched_facility = next(
            (f for f in facilities if waste_type in f.accepted_types_list()),
            facilities[0] if facilities else None,
        )
        if not matched_facility:
            return (
                jsonify({"error": "No authorized biogas facility has sufficient capacity."}),
                409,
            )

        kwh_per_m3 = current_app.config.get("BIOGAS_ELECTRICITY_KWH_PER_M3", 2.1)
        biogas_m3, electricity_kwh, co2e_kg = calculate_biogas_metrics(
            waste_type=waste_type,
            weight_kg=weight_kg,
            kwh_per_m3=kwh_per_m3,
        )

        biogas_req = BiogasRequest(
            record_code=f"BIO-{random.randint(410, 999)}",
            waste_type=waste_type,
            weight_kg=weight_kg,
            location=donation.location,
            pickup_slot="Next Available Organics Dispatch",
            generator_name=donation.donor_name,
            facility_id=matched_facility.id,
            status="Collection Scheduled",
            estimated_biogas_m3=biogas_m3,
            estimated_electricity_kwh=electricity_kwh,
            estimated_co2e_avoided_kg=co2e_kg,
            source_donation_id=donation.id,
        )
        db.session.add(biogas_req)
        db.session.flush()

        donation.status = "Rerouted"
        donation.linked_biogas_id = biogas_req.id

        db.session.commit()
        return (
            jsonify(
                {
                    "donation": serialize_donation(donation),
                    "biogas_request": serialize_biogas_request(biogas_req),
                }
            ),
            201,
        )
    except Exception:
        db.session.rollback()
        return jsonify({"error": "Failed to reroute donation to biogas transactionally."}), 500
