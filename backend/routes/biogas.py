import random
from flask import Blueprint, current_app, jsonify, request
from pydantic import ValidationError
from models import BiogasFacility, BiogasRequest, DonationRecord, db
from schemas import (
    CreateBiogasRequestSchema,
    UpdateBiogasStatusSchema,
    parse_user_role,
    serialize_biogas_request,
    serialize_facility,
    serialize_record,
)
from utils.calculations import VALID_BIOGAS_TRANSITIONS, calculate_biogas_metrics, utc_now

biogas_bp = Blueprint("biogas", __name__, url_prefix="/api/biogas")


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


@biogas_bp.get("/facilities")
def list_facilities():
    waste_type = request.args.get("waste_type", type=str)
    facilities = (
        db.session.query(BiogasFacility)
        .order_by(BiogasFacility.distance_km.asc())
        .all()
    )
    if waste_type:
        facilities = [f for f in facilities if waste_type in f.accepted_types_list()]
    return jsonify({"facilities": [serialize_facility(f) for f in facilities]}), 200


@biogas_bp.get("/requests")
def list_biogas_requests():
    status_filter = request.args.get("status", type=str)
    query = db.session.query(BiogasRequest).order_by(BiogasRequest.created_at.desc())
    if status_filter and status_filter != "all":
        query = query.filter(BiogasRequest.status == status_filter)
    rows = query.all()
    return jsonify({"requests": [serialize_biogas_request(r) for r in rows]}), 200


@biogas_bp.post("/requests")
def create_biogas_request():
    try:
        role_err = _check_role_allowed({"Donor", "Biogas Operator", "Admin"})
        if role_err:
            return role_err
        payload = CreateBiogasRequestSchema.model_validate(request.get_json(silent=True) or {})
    except (ValidationError, ValueError) as exc:
        return jsonify({"error": str(exc)}), 400

    facility = None
    if payload.facility_id is not None:
        facility = db.session.get(BiogasFacility, payload.facility_id)
        if not facility:
            return jsonify({"error": f"Facility {payload.facility_id} not found."}), 404
        if payload.waste_type not in facility.accepted_types_list():
            return (
                jsonify(
                    {
                        "error": (
                            f"Facility '{facility.name}' does not accept '{payload.waste_type}'."
                        )
                    }
                ),
                400,
            )
        if facility.available_capacity_kg < payload.weight_kg:
            return (
                jsonify(
                    {
                        "error": (
                            f"Facility '{facility.name}' only has "
                            f"{facility.available_capacity_kg} kg available capacity."
                        )
                    }
                ),
                409,
            )
    else:
        candidates = (
            db.session.query(BiogasFacility)
            .filter(BiogasFacility.available_capacity_kg >= payload.weight_kg)
            .order_by(BiogasFacility.distance_km.asc())
            .all()
        )
        facility = next(
            (f for f in candidates if payload.waste_type in f.accepted_types_list()),
            None,
        )
        if not facility:
            return (
                jsonify(
                    {
                        "error": (
                            f"No authorized biogas facility found for {payload.weight_kg} kg "
                            f"of '{payload.waste_type}'."
                        )
                    }
                ),
                409,
            )

    kwh_per_m3 = current_app.config.get("BIOGAS_ELECTRICITY_KWH_PER_M3", 2.1)
    biogas_m3, electricity_kwh, co2e_kg = calculate_biogas_metrics(
        waste_type=payload.waste_type,
        weight_kg=payload.weight_kg,
        kwh_per_m3=kwh_per_m3,
    )

    biogas_req = BiogasRequest(
        record_code=f"BIO-{random.randint(410, 999)}",
        waste_type=payload.waste_type,
        weight_kg=payload.weight_kg,
        location=payload.location.strip(),
        pickup_slot=payload.pickup_slot.strip(),
        generator_name=payload.generator_name.strip(),
        facility_id=facility.id,
        status="Collection Scheduled",
        estimated_biogas_m3=biogas_m3,
        estimated_electricity_kwh=electricity_kwh,
        estimated_co2e_avoided_kg=co2e_kg,
    )

    db.session.add(biogas_req)
    db.session.commit()
    return jsonify({"biogas_request": serialize_biogas_request(biogas_req)}), 201


@biogas_bp.patch("/requests/<int:request_id>/status")
def update_biogas_status(request_id: int):
    try:
        role_err = _check_role_allowed({"Biogas Operator", "Admin"})
        if role_err:
            return role_err
        payload = UpdateBiogasStatusSchema.model_validate(request.get_json(silent=True) or {})
    except (ValidationError, ValueError) as exc:
        return jsonify({"error": str(exc)}), 400

    biogas_req = db.session.get(BiogasRequest, request_id)
    if not biogas_req:
        return jsonify({"error": f"Biogas request {request_id} not found."}), 404

    allowed_next = VALID_BIOGAS_TRANSITIONS.get(biogas_req.status, [])
    if payload.status not in allowed_next:
        return (
            jsonify(
                {
                    "error": (
                        f"Invalid lifecycle transition from '{biogas_req.status}' "
                        f"to '{payload.status}'."
                    )
                }
            ),
            400,
        )

    biogas_req.status = payload.status
    created_record = None

    if payload.status == "Biogas Verified":
        facility = db.session.get(BiogasFacility, biogas_req.facility_id)
        if facility:
            facility.available_capacity_kg = max(
                0.0, round(facility.available_capacity_kg - biogas_req.weight_kg, 2)
            )

        created_record = DonationRecord(
            date=utc_now().strftime("%Y-%m-%d"),
            record_id=f"REC-{random.randint(9000, 9999)}",
            pathway="Waste-to-Biogas",
            item_or_waste_type=biogas_req.waste_type,
            quantity_display=f"{biogas_req.weight_kg:g} kg ({biogas_req.estimated_biogas_m3} m3)",
            donor_or_generator=biogas_req.generator_name,
            recipient_or_facility=facility.name if facility else "Authorized Digester",
            status="Biogas Verified",
            meals_saved=0,
            waste_diverted_kg=biogas_req.weight_kg,
            biogas_m3=biogas_req.estimated_biogas_m3,
            co2e_avoided_kg=biogas_req.estimated_co2e_avoided_kg,
        )
        db.session.add(created_record)

    db.session.commit()
    response_body: dict = {"biogas_request": serialize_biogas_request(biogas_req)}
    if created_record is not None:
        response_body["donation_record"] = serialize_record(created_record)
    return jsonify(response_body), 200
