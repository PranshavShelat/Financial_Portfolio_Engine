import asyncio
import json
import os
import tempfile
import threading
import uuid
from typing import List, Optional

from fastapi import UploadFile
from llama_index.core import VectorStoreIndex, SimpleDirectoryReader, Document, StorageContext, Settings, PromptTemplate
from llama_index.core.node_parser import SentenceSplitter
from llama_index.core.vector_stores import ExactMatchFilter, MetadataFilters
from llama_index.llms.google_genai import GoogleGenAI
from llama_index.embeddings.huggingface import HuggingFaceEmbedding
from llama_index.vector_stores.chroma import ChromaVectorStore
from llama_index.readers.file import PyMuPDFReader
import chromadb
import yfinance as yf

from . import article

class RagError(Exception):
    """A problem the client can act on: `status` is the HTTP status, the message is shown as the error detail."""
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


EMBED_MODEL = "BAAI/bge-small-en-v1.5"
CHROMA_PATH = os.getenv("CHROMA_PATH", "./chroma_db")
NO_GEMINI = "Document Q&A needs a GEMINI_API key on the server."

# Everything heavy (the HuggingFace embedding model, ChromaDB) is set up on first use, not at import, so a model
# download failure only disables the document routes (503) instead of stopping the whole API.
_lock = threading.Lock()
_ready = False
chroma_collection = None
vector_store = None
storage_context = None


def ensure_ready():
    """Load the embedding model and open the vector store once. Raises RagError(503) when that fails; the next call
    tries again."""
    global _ready, chroma_collection, vector_store, storage_context
    if _ready:
        return
    with _lock:
        if _ready:
            return
        try:
            Settings.embed_model = HuggingFaceEmbedding(model_name=EMBED_MODEL)
        except Exception as e:
            print(f"RAG unavailable: embedding model {EMBED_MODEL} could not be loaded: {type(e).__name__}: {e}")
            raise RagError(503, "Document Q&A is unavailable right now: the text embedding model couldn't be "
                                "loaded. Try again later.") from e
        try:
            client = chromadb.PersistentClient(path=CHROMA_PATH)
            chroma_collection = client.get_or_create_collection("financial_documents")
            vector_store = ChromaVectorStore(chroma_collection=chroma_collection)
            storage_context = StorageContext.from_defaults(vector_store=vector_store)
        except Exception as e:
            print(f"RAG unavailable: vector store at {CHROMA_PATH} could not be opened: {type(e).__name__}: {e}")
            raise RagError(503, "Document Q&A is unavailable right now: the document store couldn't be opened.") from e
        _ready = True
        mark_legacy_shared()


SHARED = "shared"  # owner of imported news and filings, and of documents stored before owners existed


def owner_of(user_id) -> str:
    return f"user:{user_id}" if user_id is not None else SHARED


def mark_legacy_shared():
    """Chunks stored before uploads had an owner get owner=shared, so they stay visible to everyone (and can be
    filtered on, since Chroma can't match a missing key)."""
    try:
        got = chroma_collection.get(include=["metadatas"])
        ids = [i for i, m in zip(got["ids"], got["metadatas"] or []) if not (m or {}).get("owner")]
        if ids:
            metas = [{**(m or {}), "owner": SHARED} for i, m in zip(got["ids"], got["metadatas"]) if i in set(ids)]
            chroma_collection.update(ids=ids, metadatas=metas)
            print(f"Marked {len(ids)} older document chunk(s) as shared.")
    except Exception as e:
        print(f"Could not mark older documents as shared: {type(e).__name__}: {e}")


_write_lock = threading.Lock()


def store_documents(documents, source: str, ticker: Optional[str], owner: str):
    """Replace this owner's earlier copy of the same source for the same ticker, then add the new one, so importing
    or uploading again doesn't leave duplicate chunks behind."""
    for doc in documents:
        doc.metadata.update({"source": source, "owner": owner})
        if ticker:
            doc.metadata["ticker"] = ticker
    with _write_lock:
        clauses = [{"source": source}, {"owner": owner}] + ([{"ticker": ticker}] if ticker else [])
        chroma_collection.delete(where={"$and": clauses})
        index = get_index()
        if index is None:
            VectorStoreIndex.from_documents(documents, storage_context=storage_context)
        else:
            for doc in documents:
                index.insert(doc)


def gemini_llm():
    """The Gemini model for answers. Without a key: RagError(503), never llama-index's OpenAI default."""
    key = (os.getenv("GEMINI_API") or "").strip()
    if not key:
        raise RagError(503, NO_GEMINI)
    return GoogleGenAI(model="gemini-2.5-flash", api_key=key)


def get_index():
    ensure_ready()
    # If the collection has documents, load the index from it
    if chroma_collection.count() > 0:
        return VectorStoreIndex.from_vector_store(
            vector_store,
            storage_context=storage_context,
        )
    return None

MAX_PDF_BYTES = 25 * 1024 * 1024  # 25 MB
PDF_MAGIC = b"%PDF-"


def display_name(filename: Optional[str]) -> str:
    """The upload's name for messages and citations only (never used as a path): last path part, printable, short."""
    name = os.path.basename((filename or "").replace("\\", "/"))
    name = "".join(ch for ch in name if ch.isprintable()).strip()
    return name[:120] or "document.pdf"


async def read_pdf_upload(file: UploadFile) -> bytes:
    """The upload's bytes, if it is a PDF of at most MAX_PDF_BYTES. Raises RagError otherwise."""
    chunks, size = [], 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        size += len(chunk)
        if size > MAX_PDF_BYTES:
            raise RagError(413, f"The PDF is larger than {MAX_PDF_BYTES // (1024 * 1024)} MB.")
        chunks.append(chunk)
    data = b"".join(chunks)
    if not data:
        raise RagError(400, "The file is empty.")
    if not data.startswith(PDF_MAGIC):
        raise RagError(400, "Only PDF files can be added (the file doesn't start with a PDF header).")
    return data


async def ingest_pdf(file: UploadFile, ticker: Optional[str] = None, user_id=None):
    """A user's upload: stored with owner user:<id>, so only that user's questions retrieve it."""
    data = await read_pdf_upload(file)
    name = display_name(file.filename)

    def parse_and_index():
        # The file is saved under a generated name inside a private temp dir: the client's filename is never a path.
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_file_path = os.path.join(temp_dir, f"{uuid.uuid4().hex}.pdf")
            with open(temp_file_path, "wb") as f:
                f.write(data)
            try:
                documents = PyMuPDFReader().load_data(file_path=temp_file_path)
            except Exception as e:
                print(f"PDF parse failed for an upload ({len(data)} bytes): {type(e).__name__}")
                raise RagError(400, "The PDF couldn't be read. It may be damaged or password-protected.") from e
        print(f"Ingesting an uploaded PDF: {len(documents)} pages")

        if documents:
            store_documents(documents, name, (ticker or "").strip().upper() or None, owner_of(user_id))
        return len(documents)

    pages = await asyncio.get_running_loop().run_in_executor(None, parse_and_index)
    return {"status": "success", "message": f"Successfully ingested {name}", "chunks": pages}

async def auto_ingest_us_stream(ticker: str):
    async def event_generator():
        try:
            yield dict(data=json.dumps({"step": 1, "message": f"Requesting metadata for {ticker} from SEC EDGAR..."}))
            await asyncio.sleep(0.1)
            
            identity = (os.getenv("SEC_IDENTITY") or "").strip()
            if not identity:
                raise RagError(503, "SEC filing import isn't set up on this server: set SEC_IDENTITY (your name "
                                    "and contact email, which the SEC requires) and restart the API. You can still upload a PDF.")
            try:
                from edgar import Company, set_identity
            except ImportError as e:
                print(f"edgartools is not installed: {e}")
                raise RagError(503, "SEC filing import isn't installed on this server. You can still upload a PDF.")
            set_identity(identity)

            # Use run_in_executor for synchronous EDGAR calls
            loop = asyncio.get_running_loop()

            def fetch_filing():
                try:
                    c = Company(ticker)
                except Exception as e:
                    print(f"EDGAR lookup failed for {ticker}: {type(e).__name__}: {e}")
                    raise RagError(404, f"SEC EDGAR has no company with the ticker {ticker}.")
                if getattr(c, "not_found", False):
                    raise RagError(404, f"SEC EDGAR has no company with the ticker {ticker}.")
                filings = c.get_filings(form="10-K")
                if not filings:
                    filings = c.get_filings(form="10-Q")
                if not filings:
                    return None
                return filings.latest()
                
            latest_filing = await loop.run_in_executor(None, fetch_filing)
            
            if not latest_filing:
                yield dict(data=json.dumps({"step": -1, "message": f"No recent 10-K or 10-Q found for {ticker}."}))
                return
                
            yield dict(data=json.dumps({"step": 2, "message": f"Downloading {latest_filing.form} filing for {ticker}..."}))
            await asyncio.sleep(0.1)
            
            def fetch_text():
                return latest_filing.text()
                
            text_content = await loop.run_in_executor(None, fetch_text)
            text_content = text_content[:150000] # Limit to avoid massive processing time for huge 10-Ks
            
            yield dict(data=json.dumps({"step": 3, "message": "Parsing document and chunking text..."}))
            await asyncio.sleep(0.1)
            
            doc = Document(
                text=text_content,
                metadata={"source": f"SEC EDGAR {latest_filing.form}", "ticker": ticker.upper()}
            )
            
            yield dict(data=json.dumps({"step": 4, "message": "Generating Vector Embeddings locally..."}))
            await asyncio.sleep(0.1)
            
            def embed_doc():
                store_documents([doc], doc.metadata["source"], ticker.upper(), SHARED)
            
            await loop.run_in_executor(None, embed_doc)
            
            yield dict(data=json.dumps({"step": 5, "message": f"Successfully vectorized {latest_filing.form} for {ticker}!"}))
            
        except RagError as e:
            yield dict(data=json.dumps({"step": -1, "message": e.message}))
        except Exception as e:
            print(f"Import failed for {ticker}: {type(e).__name__}: {e}")
            yield dict(data=json.dumps({"step": -1, "message": "The import failed. Try again later, or upload a PDF."}))
            
    return event_generator

async def auto_ingest_india_stream(ticker: str):
    async def event_generator():
        try:
            from curl_cffi import requests as curl_requests
            
            yield dict(data=json.dumps({"step": 1, "message": f"Fetching latest financial news/reports for {ticker} from Yahoo Finance..."}))
            await asyncio.sleep(0.1)
            
            loop = asyncio.get_event_loop()
            
            def fetch_india_data():
                # For Indian stocks, we fetch the latest news articles from yfinance and parse their text.
                # NSE PDFs are blocked, so news analysis is the most robust free alternative for RAG.
                stock = yf.Ticker(ticker)
                news = stock.news
                if not news:
                    return None
                
                # Fetch text of the top 3 news articles
                combined_text = f"Latest Financial Updates for {ticker}:\n\n"
                added = 0
                for item in news[:3]:
                    content = item.get('content') or {}
                    url = ((content.get('clickThroughUrl') or {}).get('url')
                           or (content.get('canonicalUrl') or {}).get('url')
                           or item.get('link'))
                    title = article.news_title(item) or "Untitled"
                    if url:
                        try:
                            # Use curl_cffi to bypass basic anti-bot protections
                            resp = curl_requests.get(url, impersonate="chrome", timeout=10)
                            article_text = article.extract_article_text(resp.text)
                            if article_text:
                                combined_text += f"Headline: {title}\n{article_text[:3000]}\n\n"
                                added += 1
                        except Exception as e:
                            print(f"Skipping an article for {ticker}: {type(e).__name__}")
                return combined_text if added else None
                
            text_content = await loop.run_in_executor(None, fetch_india_data)
            
            if not text_content or len(text_content) < 50:
                yield dict(data=json.dumps({"step": -1, "message": f"Could not fetch latest reports for {ticker}."}))
                return
                
            yield dict(data=json.dumps({"step": 2, "message": f"Processing financial reports for {ticker}..."}))
            await asyncio.sleep(0.1)
            
            doc = Document(
                text=text_content,
                metadata={"source": "Yahoo Finance News & Reports", "ticker": ticker.upper()}
            )
            
            yield dict(data=json.dumps({"step": 4, "message": "Generating Vector Embeddings locally..."}))
            await asyncio.sleep(0.1)
            
            def embed_doc():
                store_documents([doc], doc.metadata["source"], ticker.upper(), SHARED)
            
            await loop.run_in_executor(None, embed_doc)
            
            yield dict(data=json.dumps({"step": 5, "message": f"Successfully vectorized latest reports for {ticker}!"}))
            
        except RagError as e:
            yield dict(data=json.dumps({"step": -1, "message": e.message}))
        except Exception as e:
            print(f"Import failed for {ticker}: {type(e).__name__}: {e}")
            yield dict(data=json.dumps({"step": -1, "message": "The import failed. Try again later, or upload a PDF."}))
            
    return event_generator

def query_documents(query_str: str, ticker: Optional[str] = None, user_id=None):
    llm = gemini_llm()  # 503 without a key, before any other work
    index = get_index()
    if index is None:
        return {"answer": "No documents have been ingested yet.", "citations": []}
    ticker = (ticker or "").strip().upper() or None

    # Setup custom prompt to allow prior knowledge and constrain length
    qa_prompt_tmpl_str = (
        "Context information is below.\n"
        "---------------------\n"
        "{context_str}\n"
        "---------------------\n"
        "You are an expert financial analyst. Answer the query based on the context, BUT you MUST also use your own prior knowledge to answer it fully.\n"
        "CRITICAL INSTRUCTION: Never refuse to answer. If the context lacks information, simply say so in the context section, but STILL answer the question using your own knowledge.\n\n"
        "FORMATTING RULES:\n"
        "You MUST structure your response EXACTLY in this format, and nothing else:\n\n"
        "From the provided context:\n"
        "1. [Full sentence explaining a point from the text, or stating no relevant info was found]\n"
        "2. [Full sentence explaining another point from the text]\n"
        "3. [Full sentence explaining a third point from the text]\n\n"
        "From my own understanding and research:\n"
        "1. [Full sentence providing your own expert insight/prediction/price target/recommendation]\n"
        "2. [Full sentence providing another expert insight]\n"
        "3. [Full sentence providing a final expert insight]\n\n"
        "Do NOT use markdown bolding (**), italics, or any asterisks. Keep the text easily readable and informative.\n"
        "Query: {query_str}\n"
        "Answer: "
    )
    qa_prompt_tmpl = PromptTemplate(qa_prompt_tmpl_str)

    # Setup query engine with citations
    # Only passages from this ticker's documents (ingestion stores the upper-cased ticker in the metadata).
    # And only the asking user's own uploads plus shared imports, never another user's uploads.
    visible = MetadataFilters(filters=[ExactMatchFilter(key="owner", value=owner_of(user_id)),
                                       ExactMatchFilter(key="owner", value=SHARED)], condition="or")
    filters = (MetadataFilters(filters=[ExactMatchFilter(key="ticker", value=ticker), visible]) if ticker
               else visible)
    query_engine = index.as_query_engine(
        llm=llm,
        filters=filters,
        similarity_top_k=3,
        response_mode="tree_summarize",
        summary_template=qa_prompt_tmpl,
        text_qa_template=qa_prompt_tmpl
    )
    
    response = query_engine.query(query_str)
    if not response.source_nodes:
        where = f" for {ticker}" if ticker else ""
        return {"answer": f"No documents have been ingested yet{where}.", "citations": []}
    
    # Extract citations
    citations = []
    for node in response.source_nodes:
        citations.append({
            "text": node.node.text[:250] + "...", # Snippet
            "source": node.node.metadata.get("source", "Unknown"),
            "score": float(node.score) if node.score else 0.0
        })
        
    return {
        "answer": str(response),
        "citations": citations
    }
