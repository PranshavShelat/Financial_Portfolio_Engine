"""M3 / M12 / L6: username rules, case-insensitive uniqueness, 409 on duplicates and races, password length."""
import threading

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import main
from app.database import engine
from conftest import login, register


@pytest.mark.parametrize("name", ["", "ab", "a" * 33, "has space", "ünï", "x" * 100000, "semi;colon"])
def test_bad_usernames_are_400(client, name):
    r = register(client, name)
    assert r.status_code == 400 and r.json()["detail"].startswith("Username")


@pytest.mark.parametrize("pw", ["", "short", "é" * 37])
def test_bad_passwords_are_400(client, pw):
    r = register(client, "bob_1", pw)
    assert r.status_code == 400 and r.json()["detail"].startswith("Password")


def test_username_is_trimmed_and_case_insensitive(client):
    assert register(client, "  Alice.B-1 ").status_code == 200
    for dup in ["alice.b-1", "ALICE.B-1"]:
        r = register(client, dup)
        assert r.status_code == 409 and "already registered" in r.json()["detail"]
    r = login(client, "alice.B-1")
    assert r.status_code == 200 and r.json()["username"] == "Alice.B-1"
    assert client.get("/api/watchlist", headers={"Authorization": f"Bearer {r.json()['access_token']}"}).status_code == 200


def test_long_password_login_is_401_not_500(client):
    assert register(client).status_code == 200
    assert login(client, password="x" * 200).status_code == 401
    assert login(client, "nobody", "whatever-password").status_code == 401


def test_concurrent_registers_one_wins(client):
    barrier, codes = threading.Barrier(6), []

    def go():
        barrier.wait()
        codes.append(c2.post("/api/register", json={"username": "racer", "password": "correct horse"}).status_code)

    with TestClient(main.app) as c2:
        ts = [threading.Thread(target=go) for _ in range(6)]
        [t.start() for t in ts]
        [t.join() for t in ts]
    assert sorted(codes) == [200] + [409] * 5


def test_migration_skips_index_with_case_duplicates(capsys):
    with engine.begin() as c:
        c.execute(text("DROP INDEX IF EXISTS users_username_lower_uq"))
        c.execute(text("INSERT INTO users (username, hashed_password) VALUES ('Dup', 'x'), ('dup', 'y')"))
    main.migrate_users()
    assert "skipping" in capsys.readouterr().out
    with engine.begin() as c:
        c.execute(text("DELETE FROM users WHERE lower(username) = 'dup'"))
    main.migrate_users()
    with engine.begin() as c:
        assert c.execute(text("SELECT 1 FROM pg_indexes WHERE indexname = 'users_username_lower_uq'")).scalar() == 1


def test_existing_case_variant_accounts_still_log_in(client):
    with engine.begin() as c:
        c.execute(text("DROP INDEX IF EXISTS users_username_lower_uq"))
    h1, h2 = main.auth.get_password_hash("password-one"), main.auth.get_password_hash("password-two")
    with engine.begin() as c:
        c.execute(text("INSERT INTO users (username, hashed_password) VALUES ('Carol', :a), ('carol', :b)"), {"a": h1, "b": h2})
    assert login(client, "Carol", "password-one").json()["username"] == "Carol"
    assert login(client, "carol", "password-two").json()["username"] == "carol"
    with engine.begin() as c:
        c.execute(text("TRUNCATE users RESTART IDENTITY CASCADE"))
    main.migrate_users()
