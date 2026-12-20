"""H1: tokens are signed with JWT_SECRET (not a constant in the source) and must carry an expiry."""
from datetime import datetime, timedelta

from jose import jwt

from app import auth


def test_secret_comes_from_env():
    assert auth.SECRET_KEY == "test-secret-not-for-production"


def test_random_secret_when_unset(monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    a, b = auth._load_secret(), auth._load_secret()
    assert a != b and len(a) >= 32
    assert a != "fse_super_secret_key_change_me_in_prod"


def test_token_signed_with_old_hardcoded_secret_is_rejected(client, auth):
    forged = jwt.encode({"sub": "alice", "exp": datetime.utcnow() + timedelta(days=1)},
                        "fse_super_secret_key_change_me_in_prod", algorithm="HS256")
    assert client.get("/api/watchlist", headers={"Authorization": f"Bearer {forged}"}).status_code == 401


def test_token_without_exp_is_rejected(client, auth):
    no_exp = jwt.encode({"sub": "alice"}, auth_secret(), algorithm="HS256")
    assert client.get("/api/watchlist", headers={"Authorization": f"Bearer {no_exp}"}).status_code == 401


def test_expired_token_is_rejected(client, auth):
    old = jwt.encode({"sub": "alice", "exp": datetime.utcnow() - timedelta(minutes=1)}, auth_secret(), algorithm="HS256")
    assert client.get("/api/watchlist", headers={"Authorization": f"Bearer {old}"}).status_code == 401


def test_valid_token_works(client, auth):
    assert client.get("/api/watchlist", headers=auth).status_code == 200


def auth_secret():
    return auth.SECRET_KEY
