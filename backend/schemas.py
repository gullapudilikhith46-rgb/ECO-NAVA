from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator
from utils.calculations import compute_urgency_metrics, ensure_utc, estimate_meals

ALLOWED_ROLES = {"Donor", "NGO Receiver", "Biogas Operator", "Admin"}

FoodCategoryLiteral = Literal[
    "Cooked Meals",
    "Fresh Produce",
    "Baked Goods",
    "Packaged Items",
]
QuantityUnitLiteral = Literal["meals", "kg"]
DonationStatusLiteral = Literal["Listed", "Matched", "Picked Up", "Delivered", "Rerouted"]
WasteTypeLiteral = Literal[
    "Vegetable Peels & Trimmings",
    "Expired Cooked Food",
    "Bakery Waste",
    "Mixed Organic",
]
BiogasStatusLiteral = Literal[
    "Collection Scheduled",
    "Collected",
    "Processing",
    "Biogas Verified",
]


def parse_user_role(header_value: str | None) -> str | None:
    if header_value is None or not header_value.strip():
        return None
    normalized = header_value.strip()
    if normalized not in ALLOWED_ROLES:
        raise ValueError(
            f"Invalid X-User-Role '{normalized}'. Allowed: {', '.join(sorted(ALLOWED_ROLES))}."
        )
    return normalized


class CreateFoodDonationSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=2, max_length=180)
    category: FoodCategoryLiteral
    quantity: float = Field(..., gt=0, le=50000)
    unit: QuantityUnitLiteral
    pickup_window: str = Field(..., min_length=2, max_length=120)
    location: str = Field(..., min_length=2, max_length=220)
    notes: Optional[str] = Field(default=None, max_length=500)
    donor_name: str = Field(..., min_length=2, max_length=140)
    prepared_hours_ago: float = Field(default=0.0, ge=0.0, lt=72.0)

    check_sealed: bool
    check_no_spoilage: bool
    check_within_window: bool

    @field_validator("check_sealed", "check_no_spoilage", "check_within_window")
    @classmethod
    def must_be_confirmed(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError("All 3 mandatory food safety checklist items must be confirmed.")
        return value


class ClaimFoodDonationSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    assigned_ngo: str = Field(..., min_length=2, max_length=140)
    pickup_window: Optional[str] = Field(default=None, min_length=2, max_length=120)


class UpdateDonationStatusSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["Matched", "Picked Up", "Delivered"]
    assigned_ngo: Optional[str] = Field(default=None, min_length=2, max_length=140)


class CreateBiogasRequestSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    waste_type: WasteTypeLiteral
    weight_kg: float = Field(..., ge=5.0, le=100000.0)
    location: str = Field(..., min_length=2, max_length=220)
    pickup_slot: str = Field(..., min_length=2, max_length=120)
    generator_name: str = Field(..., min_length=2, max_length=140)
    facility_id: Optional[int] = Field(default=None, ge=1)


class UpdateBiogasStatusSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: BiogasStatusLiteral


def serialize_donation(donation) -> dict:
    score, badge, remaining_mins = compute_urgency_metrics(
        expires_at=donation.expires_at,
        quantity=donation.quantity,
        unit=donation.unit,
        category=donation.category,
        status=donation.status,
    )
    return {
        "id": donation.id,
        "record_code": donation.record_code,
        "title": donation.title,
        "category": donation.category,
        "quantity": donation.quantity,
        "unit": donation.unit,
        "estimated_meals": estimate_meals(donation.quantity, donation.unit, donation.category),
        "pickup_window": donation.pickup_window,
        "location": donation.location,
        "notes": donation.notes,
        "donor_name": donation.donor_name,
        "assigned_ngo": donation.assigned_ngo,
        "status": donation.status,
        "safe_window_hours": donation.safe_window_hours,
        "created_at": ensure_utc(donation.created_at).isoformat(),
        "expires_at": ensure_utc(donation.expires_at).isoformat(),
        "linked_biogas_id": donation.linked_biogas_id,
        "check_sealed": donation.check_sealed,
        "check_no_spoilage": donation.check_no_spoilage,
        "check_within_window": donation.check_within_window,
        "urgency_score": score,
        "urgency_badge": badge,
        "remaining_minutes": remaining_minutes,
    }


def serialize_facility(facility) -> dict:
    return {
        "id": facility.id,
        "name": facility.name,
        "location": facility.location,
        "distance_km": facility.distance_km,
        "available_capacity_kg": facility.available_capacity_kg,
        "accepted_types": facility.accepted_types_list(),
    }


def serialize_biogas_request(req) -> dict:
    return {
        "id": req.id,
        "record_code": req.record_code,
        "waste_type": req.waste_type,
        "weight_kg": req.weight_kg,
        "location": req.location,
        "pickup_slot": req.pickup_slot,
        "generator_name": req.generator_name,
        "facility_id": req.facility_id,
        "facility_name": req.facility.name if req.facility else None,
        "status": req.status,
        "estimated_biogas_m3": req.estimated_biogas_m3,
        "estimated_electricity_kwh": req.estimated_electricity_kwh,
        "estimated_co2e_avoided_kg": req.estimated_co2e_avoided_kg,
        "source_donation_id": req.source_donation_id,
        "created_at": ensure_utc(req.created_at).isoformat(),
    }


def serialize_record(rec) -> dict:
    return {
        "id": rec.id,
        "date": rec.date,
        "record_id": rec.record_id,
        "pathway": rec.pathway,
        "item_or_waste_type": rec.item_or_waste_type,
        "quantity_display": rec.quantity_display,
        "donor_or_generator": rec.donor_or_generator,
        "recipient_or_facility": rec.recipient_or_facility,
        "status": rec.status,
        "meals_saved": rec.meals_saved,
        "waste_diverted_kg": rec.waste_diverted_kg,
        "biogas_m3": rec.biogas_m3,
        "co2e_avoided_kg": rec.co2e_avoided_kg,
    }


def serialize_forecast(item) -> dict:
    return {
        "id": item.id,
        "business_name": item.business_name,
        "item_name": item.item_name,
        "category": item.category,
        "avg_daily_prepared": item.avg_daily_prepared,
        "avg_daily_sold": item.avg_daily_sold,
        "predicted_surplus_qty": item.predicted_surplus_qty,
        "unit": item.unit,
        "confidence_note": item.confidence_note,
        "peak_days": item.peak_days,
    }
