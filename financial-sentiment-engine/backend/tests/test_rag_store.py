"""Tester 4: importing or uploading again replaces the earlier copy instead of duplicating chunks, and a user's
uploads are only retrieved for that user (imports and older documents stay shared)."""
import uuid

import chromadb
import pytest
from llama_index.core import Document, MockEmbedding, Settings, StorageContext, VectorStoreIndex
from llama_index.vector_stores.chroma import ChromaVectorStore

from app import rag


@pytest.fixture
def store(monkeypatch):
    """A real in-memory Chroma collection with a fake embedding model."""
    col = chromadb.EphemeralClient().get_or_create_collection(f"t{uuid.uuid4().hex}")
    vs = ChromaVectorStore(chroma_collection=col)
    Settings.embed_model = MockEmbedding(embed_dim=8)
    monkeypatch.setattr(rag, "chroma_collection", col)
    monkeypatch.setattr(rag, "vector_store", vs)
    monkeypatch.setattr(rag, "storage_context", StorageContext.from_defaults(vector_store=vs))
    monkeypatch.setattr(rag, "_ready", True)
    return col


def metas(col):
    return col.get(include=["metadatas"])["metadatas"]


def test_reimport_replaces_instead_of_duplicating(store):
    for text in ["GLD news one", "GLD news two", "GLD news three"]:
        rag.store_documents([Document(text=text)], "Yahoo Finance News & Reports", "GLD", rag.SHARED)
    got = store.get(include=["documents"])
    assert got["documents"] == ["GLD news three"]


def test_reupload_replaces_only_that_users_copy(store):
    for owner in ["user:1", "user:1", "user:2"]:
        rag.store_documents([Document(text="zephyrine " + owner)], "zephyrine.pdf", "GLD", owner)
    assert sorted(m["owner"] for m in metas(store)) == ["user:1", "user:2"]


def test_query_sees_own_uploads_and_shared_only(store, monkeypatch):
    rag.store_documents([Document(text="mine")], "a.pdf", "GLD", "user:1")
    rag.store_documents([Document(text="theirs")], "b.pdf", "GLD", "user:2")
    rag.store_documents([Document(text="news")], "Yahoo Finance News & Reports", "GLD", rag.SHARED)
    rag.store_documents([Document(text="other ticker")], "c.pdf", "MSFT", "user:1")
    filters = {}

    class Engine:
        def query(self, q):
            nodes = rag.get_index().as_retriever(similarity_top_k=10, filters=filters["f"]).retrieve(q)
            return type("R", (), {"source_nodes": nodes, "__str__": lambda self: "ok"})()

    def as_query_engine(self, **kw):
        filters["f"] = kw["filters"]
        return Engine()

    monkeypatch.setattr(VectorStoreIndex, "as_query_engine", as_query_engine)
    monkeypatch.setattr(rag, "gemini_llm", lambda: "llm")
    res = rag.query_documents("gold?", "gld", user_id=1)
    assert sorted(c["text"].rstrip(".") for c in res["citations"]) == ["mine", "news"]


def test_older_chunks_become_shared(store):
    store.add(ids=["old1"], documents=["legacy"], embeddings=[[0.1] * 8], metadatas=[{"ticker": "GLD", "source": "x.pdf"}])
    rag.mark_legacy_shared()
    assert metas(store) == [{"ticker": "GLD", "source": "x.pdf", "owner": "shared"}]
