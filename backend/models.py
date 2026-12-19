from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from utils.calculations import utc_now

db = SQLAlchemy()


class FoodDonation(db.Model):
    __tablename__ = "food_donations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    record_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    category: Mapped[str] = mapped_column(String(48), nullable=False)
    quantity: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(16), nullable=False)
    pickup_window: Mapped[str] = mapped_column(String(120), nullable=False)
    location: Mapped[str] = mapped_column(String(220), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    donor_name: Mapped[str] = mapped_column(String(140), nullable=False)
    assigned_ngo: Mapped[str | None] = mapped_column(String(140), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="Listed", index=True)
    safe_window_hours: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    expires_at: Mapped[object] = mapped_column(DateTime(timezone=True), nullable=False)
    linked_biogas_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("biogas_requests.id", ondelete="SET NULL"), nullable=True
    )

    # Mandatory 3-item safety checklist booleans
    check_sealed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    check_no_spoilage: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    check_within_window: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class BiogasFacility(db.Model):
    __tablename__ = "biogas_facilities"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    location: Mapped[str] = mapped_column(String(200), nullable=False)
    distance_km: Mapped[float] = mapped_column(Float, nullable=False)
    available_capacity_kg: Mapped[float] = mapped_column(Float, nullable=False)
    accepted_types: Mapped[str] = mapped_column(Text, nullable=False)

    requests: Mapped[list["BiogasRequest"]] = relationship(
        "BiogasRequest", back_populates="facility", lazy="selectin"
    )

    def accepted_types_list(self) -> list[str]:
        return [item.strip() for item in self.accepted_types.split(",") if item.strip()]


class BiogasRequest(db.Model):
    __tablename__ = "biogas_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    record_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    waste_type: Mapped[str] = mapped_column(String(64), nullable=False)
    weight_kg: Mapped[float] = mapped_column(Float, nullable=False)
    location: Mapped[str] = mapped_column(String(220), nullable=False)
    pickup_slot: Mapped[str] = mapped_column(String(120), nullable=False)
    generator_name: Mapped[str] = mapped_column(String(140), nullable=False)
    facility_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("biogas_facilities.id", ondelete="RESTRICT"), nullable=False
    )
    status: Mapped[str] = mapped_column(
        String(40), nullable=False, default="Collection Scheduled", index=True
    )
    estimated_biogas_m3: Mapped[float] = mapped_column(Float, nullable=False)
    estimated_electricity_kwh: Mapped[float] = mapped_column(Float, nullable=False)
    estimated_co2e_avoided_kg: Mapped[float] = mapped_column(Float, nullable=False)
    source_donation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    facility: Mapped[BiogasFacility] = relationship("BiogasFacility", back_populates="requests")


class DonationRecord(db.Model):
    __tablename__ = "donation_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    date: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    record_id: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    pathway: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    item_or_waste_type: Mapped[str] = mapped_column(String(180), nullable=False)
    quantity_display: Mapped[str] = mapped_column(String(64), nullable=False)
    donor_or_generator: Mapped[str] = mapped_column(String(140), nullable=False)
    recipient_or_facility: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    meals_saved: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    waste_diverted_kg: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    biogas_m3: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    co2e_avoided_kg: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)


class DemandForecastItem(db.Model):
    __tablename__ = "demand_forecast_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    business_name: Mapped[str] = mapped_column(String(140), nullable=False)
    item_name: Mapped[str] = mapped_column(String(160), nullable=False)
    category: Mapped[str] = mapped_column(String(48), nullable=False)
    avg_daily_prepared: Mapped[float] = mapped_column(Float, nullable=False)
    avg_daily_sold: Mapped[float] = mapped_column(Float, nullable=False)
    predicted_surplus_qty: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(16), nullable=False)
    confidence_note: Mapped[str] = mapped_column(String(200), nullable=False)
    peak_days: Mapped[str] = mapped_column(String(64), nullable=False)
