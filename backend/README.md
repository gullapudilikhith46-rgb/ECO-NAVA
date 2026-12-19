# EcoNova Flask REST API (`by team econova`)

Modular Python 3.11+ & Flask REST API backend for the **EcoNova** Two-Pathway Sustainability Platform:
- **Pathway 1 (Food Donation):** Category-based preset storage-duration limits (`4h`, `24h`, `36h`, `72h`), mandatory 3-item safety checklist enforcement, dynamic urgency scoring, and lifecycle tracking (`Listed -> Matched -> Picked Up -> Delivered`).
- **One-Click Fallback Routing:** Transactional `POST /api/donations/<id>/reroute-to-biogas` converting unclaimed/expired food listings into linked `BiogasRequest` records matched to local facilities.
- **Pathway 2 (Organic Waste-to-Biogas):** Facility capacity matching, methane/electricity/CO2e yield estimation, and lifecycle verification (`Collection Scheduled -> Collected -> Processing -> Biogas Verified`).
- **Unified Audit Records & Analytics:** Searchable `DonationRecord` ledger with filtered CSV export, live aggregated KPIs (`/api/impact`), demand forecast analytics, and biogas trend series.

## Local Setup

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python app.py
```

The API listens on `http://localhost:5000` by default and uses `sqlite:///econova.db`.

## Production Deployment

Set `DATABASE_URL` to your PostgreSQL connection string and run with Gunicorn:

```bash
export DATABASE_URL="postgresql://user:password@host:5432/econova"
gunicorn -w 4 -b 0.0.0.0:5000 "app:create_app()"
```

## Key API Endpoints

- `GET /api/health` (reads optional `X-User-Role` header)
- `GET /api/impact`
- `GET /api/donations` | `POST /api/donations`
- `PATCH /api/donations/<id>/claim` | `PATCH /api/donations/<id>/status`
- `POST /api/donations/<id>/reroute-to-biogas`
- `GET /api/biogas/facilities` | `GET /api/biogas/requests` | `POST /api/biogas/requests`
- `PATCH /api/biogas/requests/<id>/status`
- `GET /api/records` | `GET /api/records/export`
- `GET /api/analytics/demand-forecast` | `GET /api/analytics/biogas-trends`
- `POST /api/reset`

## Running Tests

```bash
pytest -v
```
