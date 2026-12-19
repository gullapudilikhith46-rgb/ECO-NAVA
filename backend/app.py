import os
from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS
from config import Config
from models import db
from routes.analytics import analytics_bp
from routes.biogas import biogas_bp
from routes.donations import donations_bp
from routes.records import records_bp
from schemas import parse_user_role
from seed import seed_database

load_dotenv()


def create_app(test_config: dict | None = None) -> Flask:
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    db.init_app(app)
    CORS(app, resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}})

    app.register_blueprint(donations_bp)
    app.register_blueprint(biogas_bp)
    app.register_blueprint(records_bp)
    app.register_blueprint(analytics_bp)

    @app.get("/api/health")
    def health_check():
        try:
            role = parse_user_role(request.headers.get("X-User-Role"))
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400
        return (
            jsonify(
                {
                    "status": "ok",
                    "service": "econova-flask-api",
                    "team": "team econova",
                    "active_role": role or "Unspecified",
                }
            ),
            200,
        )

    @app.errorhandler(404)
    def not_found(_err):
        return jsonify({"error": "Requested resource or endpoint was not found."}), 404

    @app.errorhandler(500)
    def internal_error(_err):
        db.session.rollback()
        return jsonify({"error": "An unexpected internal server error occurred."}), 500

    with app.app_context():
        db.create_all()
        if app.config.get("AUTO_SEED", True):
            seed_database()

    return app


if __name__ == "__main__":
    application = create_app()
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    application.run(host="0.0.0.0", port=port, debug=debug)
