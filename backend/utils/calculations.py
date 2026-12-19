from datetime import datetime, timezone
from typing import Tuple

SAFE_WINDOW_HOURS: dict[str, int] = {
    "Cooked Meals": 4,
    "Fresh Produce": 24,
    "Baked Goods": 36,
    "Packaged Items": 72,
}

VALID_DONATION_TRANSITIONS: dict[str, list[str]] = {
    "Listed": ["Matched"],
    "Matched": ["Picked Up"],
    "Picked Up": ["Delivered"],
    "Delivered": [],
    "Rerouted": [],
}

VALID_BIOGAS_TRANSITIONS: dict[str, list[str]] = {
    "Collection Scheduled": ["Collected"],
    "Collected": ["Processing"],
    "Processing": ["Biogas Verified"],
    "Biogas Verified": [],
}

WASTE_YIELD_M3_PER_KG: dict[str, float] = {
    "Vegetable Peels & Trimmings": 0.11,
    "Mixed Organic": 0.12,
    "Expired Cooked Food": 0.14,
    "Bakery Waste": 0.15,
}

WASTE_CO2E_KG_PER_KG: dict[str, float] = {
    "Vegetable Peels & Trimmings": 0.32,
    "Mixed Organic": 0.35,
    "Expired Cooked Food": 0.41,
    "Bakery Waste": 0.44,
}


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def estimate_meals(quantity: float, unit: str, category: str) -> int:
    if unit == "meals":
        return max(1, round(quantity))
    meals_per_kg = {
        "Cooked Meals": 2.2,
        "Fresh Produce": 2.5,
        "Baked Goods": 3.0,
        "Packaged Items": 2.8,
    }.get(category, 2.5)
    return max(1, round(quantity * meals_per_kg))


def estimate_weight_kg(quantity: float, unit: str, category: str) -> float:
    if unit == "kg":
        return round(max(1.0, quantity), 2)
    kg_per_meal = {
        "Cooked Meals": 0.45,
        "Fresh Produce": 0.40,
        "Baked Goods": 0.33,
        "Packaged Items": 0.36,
    }.get(category, 0.40)
    return round(max(1.0, quantity * kg_per_meal), 2)


def map_category_to_waste_type(category: str) -> str:
    return {
        "Cooked Meals": "Expired Cooked Food",
        "Baked Goods": "Bakery Waste",
        "Fresh Produce": "Vegetable Peels & Trimmings",
        "Packaged Items": "Mixed Organic",
    }.get(category, "Mixed Organic")


def compute_urgency_metrics(
    expires_at: datetime,
    quantity: float,
    unit: str,
    category: str,
    status: str,
    now: datetime | None = None,
) -> Tuple[float, str, int]:
    """Compute urgency_score, urgency_badge, and remaining_minutes dynamically."""
    current = ensure_utc(now or utc_now())
    expiry = ensure_utc(expires_at)
    remaining_seconds = (expiry - current).total_seconds()
    remaining_minutes = max(0, int(round(remaining_seconds / 60)))

    meals = estimate_meals(quantity, unit, category)
    is_high_qty = meals >= 40

    if remaining_seconds <= 0:
        urgency_badge = "Urgent – < 2 hrs left"
        urgency_score = 1500.0
    elif remaining_minutes <= 120:
        urgency_badge = "Urgent – < 2 hrs left"
        urgency_score = 1000.0 - remaining_minutes
    elif is_high_qty:
        urgency_badge = "High Quantity"
        urgency_score = 600.0 - min(500.0, remaining_minutes / 10.0)
    else:
        urgency_badge = "Safe Window Active"
        urgency_score = 300.0 - min(250.0, remaining_minutes / 20.0)

    quantity_bonus = min(200.0, meals * 1.5)
    status_bonus = 400.0 if status == "Listed" else (150.0 if status == "Matched" else 0.0)

    total_score = round(status_bonus + urgency_score + quantity_bonus, 2)
    return total_score, urgency_badge, remaining_minutes


def calculate_biogas_metrics(
    waste_type: str, weight_kg: float, kwh_per_m3: float = 2.1
) -> Tuple[float, float, float]:
    """Return (estimated_biogas_m3, estimated_electricity_kwh, estimated_co2e_avoided_kg)."""
    m3_rate = WASTE_YIELD_M3_PER_KG.get(waste_type, 0.12)
    co2_rate = WASTE_CO2E_KG_PER_KG.get(waste_type, 0.35)

    biogas_m3 = round(weight_kg * m3_rate, 2)
    electricity_kwh = round(biogas_m3 * kwh_per_m3, 1)
    co2e_avoided_kg = round(weight_kg * co2_rate, 1)
    return biogas_m3, electricity_kwh, co2e_avoided_kg


def escape_csv_cell(value: object) -> str:
    """Safely format a CSV cell and neutralize spreadsheet formula prefixes."""
    text = str("" if value is None else value)
    if text.startswith(("=", "+", "-", "@")):
        text = "'" + text
    return text
