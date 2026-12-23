"""M9 / M11: the document stack loads lazily and fails as a 503 on its own routes only; questions need a Gemini key
and only search the asked ticker's documents; internal errors are not sent to clients."""
import pytest

from app import rag

PDF = b"%PDF-1.4\n"


@pytest.fixture
def broken_model(monkeypatch):
    def boom(**kw):
        raise OSError("We couldn't connect to 'https://huggingface.co'")
    monkeypatch.setattr(rag, "_ready", False)
    monkeypatch.setattr(rag, "HuggingFaceEmbedding", boom)


def test_api_starts_and_health_works_without_the_model(client, broken_model):
    assert client.get("/health").status_code == 200


def test_ingest_is_503_when_model_cannot_load(client, auth, broken_model):
    r = client.post("/api/rag/ingest/manual?ticker=AAPL", headers=auth, files={"file": ("a.pdf", PDF, "application/pdf")})
    assert r.status_code == 503
    assert "huggingface" not in r.json()["detail"].lower()
    assert client.get("/api/rag/ingest/auto/us/AAPL", headers=auth).status_code == 503


def test_query_without_gemini_key_is_503(client, auth, monkeypatch):
    monkeypatch.delenv("GEMINI_API", raising=False)
    r = client.post("/api/rag/query", headers=auth, json={"query": "What are the risks?", "ticker": "AAPL"})
    assert r.status_code == 503
    assert r.json()["detail"] == "Document Q&A needs a GEMINI_API key on the server."


def test_empty_question_is_400(client, auth):
    assert client.post("/api/rag/query", headers=auth, json={"query": "  ", "ticker": "AAPL"}).status_code == 400


class FakeResponse:
    def __init__(self, nodes):
        self.source_nodes = nodes

    def __str__(self):
        return "answer"


@pytest.fixture
def gemini(monkeypatch):
    monkeypatch.setenv("GEMINI_API", "dummy")
    monkeypatch.setattr(rag, "GoogleGenAI", lambda **kw: "llm")


def test_query_filters_by_ticker(client, auth, gemini, monkeypatch):
    seen = {}

    class Engine:
        def query(self, q):
            return FakeResponse([])

    class Index:
        def as_query_engine(self, **kw):
            seen.update(kw)
            return Engine()

    monkeypatch.setattr(rag, "get_index", lambda: Index())
    r = client.post("/api/rag/query", headers=auth, json={"query": "Revenue?", "ticker": "aapl"})
    assert r.status_code == 200
    assert r.json() == {"answer": "No documents have been ingested yet for AAPL.", "citations": []}
    f, visible = seen["filters"].filters
    assert (f.key, f.value) == ("ticker", "AAPL")
    assert visible.condition == "or" and {x.value for x in visible.filters} == {"shared", "user:1"}
    assert seen["llm"] == "llm"


def test_query_error_is_not_leaked(client, auth, gemini, monkeypatch):
    class Index:
        def as_query_engine(self, **kw):
            raise RuntimeError("secret internal path /srv/x and key=abc")

    monkeypatch.setattr(rag, "get_index", lambda: Index())
    r = client.post("/api/rag/query", headers=auth, json={"query": "Revenue?", "ticker": "AAPL"})
    assert r.status_code == 502
    assert "secret" not in r.json()["detail"]



def test_us_import_without_sec_identity_explains(client, auth, monkeypatch):
    monkeypatch.setattr(rag, "ensure_ready", lambda: None)
    monkeypatch.delenv("SEC_IDENTITY", raising=False)
    r = client.get("/api/rag/ingest/auto/us/AAPL", headers=auth)
    assert r.status_code == 200
    assert "SEC_IDENTITY" in r.text and '"step": -1' in r.text
