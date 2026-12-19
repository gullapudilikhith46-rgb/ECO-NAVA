import os


class Config:
    """Application configuration loaded from environment variables."""

    SECRET_KEY = os.environ.get("FLASK_SECRET_KEY", "econova-dev-secret-change-in-prod")
    SQLALCHEMY_DATABASE_URI = os.environ.get("DATABASE_URL", "sqlite:///econova.db")
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    # Comma-separated list of allowed frontend origins
    CORS_ORIGINS = [
        origin.strip()
        for origin in os.environ.get(
            "CORS_ORIGINS", "http://localhost:3000,http://localhost:5173"
        ).split(",")
        if origin.strip()
    ]

    AUTO_SEED = os.environ.get("ECONOVA_AUTO_SEED", "true").lower() == "true"

    # Configurable biogas conversion baselines
    BIOGAS_ELECTRICITY_KWH_PER_M3 = float(
        os.environ.get("BIOGAS_ELECTRICITY_KWH_PER_M3", "2.1")
    )
    FOOD_CO2E_KG_PER_MEAL = float(os.environ.get("FOOD_CO2E_KG_PER_MEAL", "0.75"))
