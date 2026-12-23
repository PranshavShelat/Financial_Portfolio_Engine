"""H2 / L8: document routes need a login; uploads must be PDFs, are size-capped and never use the client's filename
as a path; page text is not logged."""
import os

import pytest
from llama_index.core import Document

from app import rag

PDF = b"%PDF-1.4\n%fake but starts like a PDF\n"


@pytest.fixture(autouse=True)
def model_loaded(monkeypatch):
    """The embedding model counts as loaded, so these tests don't need HuggingFace or a cached model."""
    monkeypatch.setattr(rag, "ensure_ready", lambda: None)


@pytest.fixture
def fake_index(monkeypatch):
    """No parsing or embedding: the reader returns one page and the index records what was inserted."""
    seen = {"paths": [], "docs": []}

    class Reader:
        def load_data(self, file_path, **kw):
            seen["paths"].append(str(file_path))
            return [Document(text="SECRET PAGE TEXT that must not reach the logs")]

    class Index:
        def insert(self, doc):
            seen["docs"].append(doc)

    monkeypatch.setattr(rag, "PyMuPDFReader", Reader)
    class Collection:
        def delete(self, where):
            seen.setdefault("deleted", []).append(where)

    monkeypatch.setattr(rag, "get_index", lambda: Index())
    monkeypatch.setattr(rag, "chroma_collection", Collection())
    return seen


@pytest.mark.parametrize("method,path", [
    ("post", "/api/rag/query"),
    ("get", "/api/rag/ingest/auto/us/AAPL"),
    ("get", "/api/rag/ingest/auto/india/RELIANCE.NS"),
])
def test_rag_routes_need_login(client, method, path):
    kw = {"json": {"query": "risks?", "ticker": "AAPL"}} if method == "post" else {}
    assert getattr(client, method)(path, **kw).status_code == 401


def test_upload_needs_login(client):
    r = client.post("/api/rag/ingest/manual?ticker=AAPL", files={"file": ("a.pdf", PDF, "application/pdf")})
    assert r.status_code == 401


def test_traversal_filename_is_not_used_as_path(client, auth, fake_index, tmp_path, capsys):
    target = tmp_path / "evil.pdf"
    name = os.path.relpath(target, "/tmp")  # e.g. pytest-of-root/.../evil.pdf
    r = client.post("/api/rag/ingest/manual?ticker=aapl", headers=auth,
                    files={"file": ("../../../../../../tmp/" + name, PDF, "application/pdf")})
    assert r.status_code == 200, r.text
    assert r.json()["chunks"] == 1
    assert not target.exists()
    (path,) = fake_index["paths"]
    assert os.path.basename(path) != "evil.pdf" and path.endswith(".pdf")
    doc = fake_index["docs"][0]
    assert doc.metadata == {"source": "evil.pdf", "ticker": "AAPL", "owner": "user:1"}
    assert "SECRET PAGE TEXT" not in capsys.readouterr().out


def test_non_pdf_is_rejected(client, auth, fake_index):
    r = client.post("/api/rag/ingest/manual?ticker=AAPL", headers=auth,
                    files={"file": ("notes.pdf", b"<html>not a pdf</html>", "application/pdf")})
    assert r.status_code == 400
    assert "PDF" in r.json()["detail"]
    assert fake_index["paths"] == []


def test_empty_upload_is_rejected(client, auth, fake_index):
    r = client.post("/api/rag/ingest/manual", headers=auth, files={"file": ("e.pdf", b"", "application/pdf")})
    assert r.status_code == 400


def test_oversize_upload_is_rejected(client, auth, fake_index, monkeypatch):
    monkeypatch.setattr(rag, "MAX_PDF_BYTES", 64)
    r = client.post("/api/rag/ingest/manual", headers=auth,
                    files={"file": ("big.pdf", PDF + b"x" * 100, "application/pdf")})
    assert r.status_code == 413
    assert fake_index["paths"] == []


def test_unreadable_pdf_gives_clean_400(client, auth, monkeypatch):
    class Broken:
        def load_data(self, file_path, **kw):
            raise RuntimeError("/tmp/internal/path cannot open")
    monkeypatch.setattr(rag, "PyMuPDFReader", Broken)
    r = client.post("/api/rag/ingest/manual", headers=auth, files={"file": ("b.pdf", PDF, "application/pdf")})
    assert r.status_code == 400
    assert "/tmp" not in r.json()["detail"]
