import csv
import io
from flask import Blueprint, Response, jsonify, request
from models import DonationRecord, db
from schemas import parse_user_role, serialize_record
from seed import reset_database
from utils.calculations import escape_csv_cell

records_bp = Blueprint("records", __name__, url_prefix="/api")


def _query_filtered_records():
    pathway = request.args.get("pathway", type=str)
    status = request.args.get("status", type=str)
    date_val = request.args.get("date", type=str)
    q = (request.args.get("q", type=str) or "").strip().lower()

    query = db.session.query(DonationRecord).order_by(
        DonationRecord.date.desc(), DonationRecord.id.desc()
    )
    if pathway and pathway != "all":
        query = query.filter(DonationRecord.pathway == pathway)
    if status and status != "all":
        query = query.filter(DonationRecord.status == status)
    if date_val:
        query = query.filter(DonationRecord.date == date_val)

    rows = query.all()
    if q:
        rows = [
            r
            for r in rows
            if q in r.item_or_waste_type.lower()
            or q in r.donor_or_generator.lower()
            or q in r.recipient_or_facility.lower()
            or q in r.record_id.lower()
            or q in r.date.lower()
        ]
    return rows


@records_bp.get("/records")
def list_records():
    rows = _query_filtered_records()
    return jsonify({"records": [serialize_record(r) for r in rows], "count": len(rows)}), 200


@records_bp.get("/records/export")
def export_records_csv():
    rows = _query_filtered_records()

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "Date",
            "Record ID",
            "Pathway",
            "Item/Waste Type",
            "Quantity",
            "Donor/Generator",
            "Recipient/Facility",
            "Status",
        ]
    )

    for rec in rows:
        writer.writerow(
            [
                escape_csv_cell(rec.date),
                escape_csv_cell(rec.record_id),
                escape_csv_cell(rec.pathway),
                escape_csv_cell(rec.item_or_waste_type),
                escape_csv_cell(rec.quantity_display),
                escape_csv_cell(rec.donor_or_generator),
                escape_csv_cell(rec.recipient_or_facility),
                escape_csv_cell(rec.status),
            ]
        )

    return Response(
        buffer.getvalue(),
        status=200,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="econova-records-export.csv"'},
    )


@records_bp.post("/reset")
def reset_demo():
    try:
        role = parse_user_role(request.headers.get("X-User-Role"))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    if role is not None and role not in {"Admin", "Donor"}:
        return (
            jsonify({"error": f"Role '{role}' cannot reset demo state."}),
            403,
        )

    reset_database()
    return jsonify({"message": "Demo database reset successfully."}), 200
