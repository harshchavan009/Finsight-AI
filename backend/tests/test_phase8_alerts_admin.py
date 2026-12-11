from datetime import UTC, datetime

from httpx import ASGITransport, AsyncClient
from sqlalchemy import update

from app.core import security_middleware
from app.core.security_middleware import _MEM_BUCKET
from app.db.models import User
from app.db.session import AsyncSessionLocal
from app.main import create_app
from app.providers.schemas import DataProvenance, FilingMetadata
from app.services.market_data import market_data_service


async def test_alerts_lifecycle_evaluation_preferences_and_admin_rbac(monkeypatch) -> None:
    now = datetime.now(UTC)
    sample_filing = FilingMetadata(
        ticker="AAPL",
        cik="0000320193",
        accession_number="0000320193-26-000888",
        form="8-K",
        filing_date=now.date().isoformat(),
        report_date=now.date().isoformat(),
        primary_document="a8k.htm",
        sec_url="https://www.sec.gov/Archives/edgar/data/320193/000032019326000888/a8k.htm",
        is_amended=False,
        provenance=DataProvenance(source="sec_edgar", as_of=now, is_delayed=False),
    )

    async def fake_resolve_cik(sym: str, db=None):
        return sym.upper(), "0000320193", "Apple Inc."

    async def fake_get_filings(sym: str, forms=None, limit: int = 5, db=None):
        return [sample_filing]

    async def fail_redis():
        raise RuntimeError("use memory fallback in unit test")

    _MEM_BUCKET.clear()
    monkeypatch.setattr(security_middleware, "get_redis", fail_redis)
    monkeypatch.setattr(market_data_service.sec, "resolve_cik", fake_resolve_cik)
    monkeypatch.setattr(market_data_service.sec, "get_filings", fake_get_filings)

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Unauthenticated fail-closed checks
        assert (await client.get("/api/v1/alerts")).status_code == 401
        assert (await client.get("/api/v1/notifications")).status_code == 401
        assert (await client.get("/api/v1/admin/telemetry")).status_code == 401
        assert (await client.get("/api/v1/admin/users")).status_code == 401

        # Register user A and elevate to admin in DB
        admin_email = f"admin-p8-{int(now.timestamp() * 1000)}@finsight.test"
        reg_admin = await client.post(
            "/api/v1/auth/register",
            json={"email": admin_email, "password": "StrongPassword123!"},
        )
        assert reg_admin.status_code == 201
        admin_id = reg_admin.json()["user"]["id"]

        async with AsyncSessionLocal() as db:
            await db.execute(update(User).where(User.id == admin_id).values(role="admin"))
            await db.commit()

        # Update user alert delivery preferences
        pref_res = await client.patch(
            "/api/v1/account/preferences",
            json={"email_alerts_enabled": True, "in_app_alerts_enabled": True},
        )
        assert pref_res.status_code == 200
        assert pref_res.json()["email_alerts_enabled"] is True

        # Change password and re-login cleanly
        pw_res = await client.post(
            "/api/v1/auth/password-change",
            json={
                "current_password": "StrongPassword123!",
                "new_password": "UpdatedPassword456!",
            },
        )
        assert pw_res.status_code == 204
        relogin = await client.post(
            "/api/v1/auth/login",
            json={"email": admin_email, "password": "UpdatedPassword456!"},
        )
        assert relogin.status_code == 200
        assert relogin.json()["user"]["role"] == "admin"

        # Price alert requires threshold_value
        bad_rule = await client.post(
            "/api/v1/alerts",
            json={"ticker": "AAPL", "alert_type": "price_above"},
        )
        assert bad_rule.status_code == 400

        # Create a new_filing alert with email enabled (SMTP unconfigured reports honestly)
        create_res = await client.post(
            "/api/v1/alerts",
            json={
                "ticker": "AAPL",
                "alert_type": "new_filing",
                "channel_in_app": True,
                "channel_email": True,
            },
        )
        assert create_res.status_code == 201
        rule_id = create_res.json()["id"]

        # Evaluate rule manually against SEC EDGAR filings
        eval_res = await client.post(f"/api/v1/alerts/{rule_id}/evaluate")
        assert eval_res.status_code == 200
        eval_data = eval_res.json()
        assert eval_data["triggered"] is True
        assert eval_data["notification"] is not None
        assert "not_sent" in eval_data["notification"]["email_status"]
        notif_id = eval_data["notification"]["id"]

        # Notifications list & mark read
        notifs_res = await client.get("/api/v1/notifications")
        assert notifs_res.status_code == 200
        assert notifs_res.json()["unread_count"] >= 1

        read_res = await client.post(f"/api/v1/notifications/{notif_id}/read")
        assert read_res.status_code == 200
        assert read_res.json()["is_read"] is True

        # Admin telemetry + users endpoints succeed for admin
        telem_res = await client.get("/api/v1/admin/telemetry")
        assert telem_res.status_code == 200
        assert len(telem_res.json()["jobs"]) >= 2

        users_res = await client.get("/api/v1/admin/users")
        assert users_res.status_code == 200

        # Admin cannot self-demote
        self_demote = await client.patch(
            f"/api/v1/admin/users/{admin_id}", json={"role": "analyst"}
        )
        assert self_demote.status_code == 400

        # Cleanup rule before switching user session
        assert (await client.delete(f"/api/v1/alerts/{rule_id}")).status_code == 204

        # Register second user (guaranteed analyst when other users exist) -> verify 403 on admin endpoints
        analyst_email = f"analyst-p8-{int(now.timestamp() * 1000)}@finsight.test"
        reg_analyst = await client.post(
            "/api/v1/auth/register",
            json={"email": analyst_email, "password": "StrongPassword123!"},
        )
        assert reg_analyst.status_code == 201
        analyst_id = reg_analyst.json()["user"]["id"]
        assert reg_analyst.json()["user"]["role"] == "analyst"
        assert (await client.get("/api/v1/admin/telemetry")).status_code == 403
        assert (await client.get("/api/v1/admin/users")).status_code == 403

        # Re-login as admin -> toggle analyst role/active cleanly
        await client.post(
            "/api/v1/auth/login",
            json={"email": admin_email, "password": "UpdatedPassword456!"},
        )
        promote_res = await client.patch(
            f"/api/v1/admin/users/{analyst_id}",
            json={"role": "admin", "is_active": True},
        )
        assert promote_res.status_code == 200
        assert promote_res.json()["role"] == "admin"
