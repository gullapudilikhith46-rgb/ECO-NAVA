from flask import Blueprint, jsonify, request
from sqlalchemy import func
from models import BiogasRequest, DemandForecastItem, DonationRecord, db
from schemas import serialize_forecast

analytics_bp = Blueprint("analytics", __name__, url_prefix="/api")


@analytics_bp.get("/impact")
def get_live_impact():
    """Dynamically aggregate all 5 live KPIs from persisted database records."""
    record_totals = db.session.query(
        func.coalesce(func.sum(DonationRecord.meals_saved), 0),
        func.coalesce(func.sum(DonationRecord.waste_diverted_kg), 0.0),
        func.coalesce(func.sum(DonationRecord.biogas_m3), 0.0),
        func.coalesce(func.sum(DonationRecord.co2e_avoided_kg), 0.0),
    ).one()

    verified_donations_completed = (
        db.session.query(func.count(DonationRecord.id))
        .filter(DonationRecord.pathway == "Food Donation")
        .scalar()
        or 0
    )

    # Include active in-flight biogas pickups that have left the generator (Collected / Processing)
    in_flight_biogas = db.session.query(
        func.coalesce(func.sum(BiogasRequest.weight_kg), 0.0),
        func.coalesce(func.sum(BiogasRequest.estimated_biogas_m3), 0.0),
        func.coalesce(func.sum(BiogasRequest.estimated_co2e_avoided_kg), 0.0),
    ).filter(BiogasRequest.status.in_(["Collected", "Processing"])).one()

    total_meals_saved = int(record_totals[0] or 0)
    organic_waste_diverted_kg = round(
        float(record_totals[1] or 0.0) + float(in_flight_biogas[0] or 0.0), 1
    )
    estimated_biogas_m3 = round(
        float(record_totals[2] or 0.0) + float(in_flight_biogas[1] or 0.0), 2
    )
    estimated_co2e_avoided_kg = round(
        float(record_totals[3] or 0.0) + float(in_flight_biogas[2] or 0.0), 1
    )

    return (
        jsonify(
            {
                "total_meals_saved": total_meals_saved,
                "verified_donations_completed": int(verified_donations_completed),
                "organic_waste_diverted_kg": organic_waste_diverted_kg,
                "estimated_biogas_m3": estimated_biogas_m3,
                "estimated_co2e_avoided_kg": estimated_co2e_avoided_kg,
            }
        ),
        200,
    )


@analytics_bp.get("/analytics/demand-forecast")
def get_demand_forecast():
    business = request.args.get("business", type=str)
    query = db.session.query(DemandForecastItem)
    if business and business != "all":
        query = query.filter(DemandForecastItem.business_name == business)

    items = query.all()
    summary = {
        "total_prepared": round(sum(i.avg_daily_prepared for i in items), 1),
        "total_sold": round(sum(i.avg_daily_sold for i in items), 1),
        "total_predicted_surplus": round(sum(i.predicted_surplus_qty for i in items), 1),
    }
    return (
        jsonify(
            {
                "forecasts": [serialize_forecast(item) for item in items],
                "summary": summary,
            }
        ),
        200,
    )


@analytics_bp.get("/analytics/biogas-trends")
def get_biogas_trends():
    verified_records = (
        db.session.query(DonationRecord)
        .filter(DonationRecord.pathway == "Waste-to-Biogas")
        .order_by(DonationRecord.date.asc(), DonationRecord.id.asc())
        .all()
    )

    cumulative_waste = 0.0
    cumulative_biogas = 0.0
    series = []
    for rec in verified_records:
        cumulative_waste = round(cumulative_waste + rec.waste_diverted_kg, 1)
        cumulative_biogas = round(cumulative_biogas + rec.biogas_m3, 2)
        series.append(
            {
                "date": rec.date,
                "record_id": rec.record_id,
                "waste_diverted_kg": rec.waste_diverted_kg,
                "biogas_m3": rec.biogas_m3,
                "cumulative_waste_kg": cumulative_waste,
                "cumulative_biogas_m3": cumulative_biogas,
            }
        )

    return jsonify({"trends": series}), 200
