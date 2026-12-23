# LLM-Powered Stock Insights

A full-stack web application that tracks watchlists and stock portfolios, with live prices and news sentiment graded by a locally hosted Llama 3 model.

## Features
- **Live Market Pulse**: a background worker fetches recent news for every tracked ticker every 5 minutes and has a locally hosted Llama 3 model grade its sentiment.
- **Portfolio Tracker**: add, sell and remove individual purchases, with weighted average cost, live P&L, and an allocation chart per currency coloured by each holding's move today.
- **Watchlists and stock pages**: follow tickers; each stock page shows a price chart, key stats, graded headlines, article summaries, and questions answered from imported company filings or your own PDFs.
- **Separate services**: a background worker, an API and a Next.js frontend, run together with Docker Compose.

## Screenshots

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="financial-sentiment-engine/docs/screenshots/dashboard-dark.png">
  <img alt="Dashboard: summary tiles and the feed of graded headlines" src="financial-sentiment-engine/docs/screenshots/dashboard-light.png" width="800">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="financial-sentiment-engine/docs/screenshots/stock-detail-dark.png">
  <img alt="Stock page: price chart, stats, sentiment and headlines" src="financial-sentiment-engine/docs/screenshots/stock-detail-light.png" width="800">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="financial-sentiment-engine/docs/screenshots/portfolio-dark.png">
  <img alt="Portfolio: summary, allocation donuts per currency and holdings" src="financial-sentiment-engine/docs/screenshots/portfolio-light.png" width="800">
</picture>

## Tech Stack
- **Frontend**: Next.js, React, Tailwind CSS, Recharts, Framer Motion
- **Backend**: FastAPI (Python), SQLAlchemy, yfinance, LlamaIndex with Chroma for document questions
- **Database**: PostgreSQL 15, Redis 7 (short-lived cache for price quotes)
- **AI/NLP**: Llama 3 via Ollama running locally; Google Gemini for document questions (optional)
- **Deployment**: Docker & Docker Compose

## Prerequisites
- Docker with Docker Compose v2 (`docker compose`).
- [Ollama](https://ollama.com) installed on the host, with the model downloaded: `ollama pull llama3`.
  Ollama must be running and listening on port 11434 (its default). The containers reach it at `host.docker.internal:11434`. On Linux, start it with `OLLAMA_HOST=0.0.0.0:11434 ollama serve` so that it accepts connections from containers.

## Getting Started
The app was first called Financial Sentiment Engine. The `financial-sentiment-engine/` folder, the Compose project, container and database names, and environment variables are unchanged, so existing setups keep working.

1. Create your settings file and fill it in (see [Configuration](#configuration)):
   ```bash
   cd financial-sentiment-engine
   cp .env.example .env
   openssl rand -hex 32   # paste the output into JWT_SECRET in .env
   ```
2. Build and start the stack (frontend, API, worker, PostgreSQL and Redis) from the `financial-sentiment-engine/` folder:
   ```bash
   docker compose up -d --build
   ```
   The first build downloads all Python and Node packages and takes several minutes, depending on your connection. Expect images of about 3.5 GB for the API (it includes CPU-only PyTorch for the document embeddings), 750 MB for the frontend and 560 MB for the worker. Later builds reuse the cache.
3. The API answers on `http://localhost:8000/health` about 20–60 seconds after the containers start (it loads its Python libraries and creates the database tables first; the document model loads later, on first use). The worker waits until then. Interactive API docs are at `http://localhost:8000/docs`.
4. Open `http://localhost:3000`, create an account and sign in.

All ports are bound to `127.0.0.1`, so the stack is only reachable from your own machine.

Stop it with `docker compose down`. Your data is kept in the `postgres_data` volume; `docker compose down -v` deletes it.

## Configuration
Settings are read from `financial-sentiment-engine/.env`, next to `docker-compose.yml`. Copy [`.env.example`](financial-sentiment-engine/.env.example) to `.env` and fill it in. `.env` is git-ignored; never commit it.

| Variable | Needed for | Notes |
|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | everything | Database credentials. Postgres creates the user and database the first time it starts. |
| `JWT_SECRET` | sign-in | Key that signs login tokens. It must be a new random value: generate one with `openssl rand -hex 32`. If it is missing, the API makes a random key at startup and logs a warning: it still works, but everyone is signed out whenever the API restarts. |
| `GEMINI_API` | document Q&A | Google Gemini API key. Without it, the document questions answer 503. |
| `SEC_IDENTITY` | SEC filing import | The SEC asks automated clients to identify themselves: use your name and a contact email, e.g. `Jane Doe jane@example.com`. Without it, the US filing import stops with a message that says so. |
| `CORS_ORIGINS` | browser access | Comma-separated origins the API accepts requests from. Default: `http://localhost:3000,http://127.0.0.1:3000`. Add the address you open the frontend at if it is different. |
| `NEXT_PUBLIC_API_URL` | frontend | Where the browser reaches the API. Default: `http://localhost:8000`. It is built into the frontend bundle, so rebuild after changing it: `docker compose up -d --build frontend`. |

Older versions signed tokens with a key that was written in the source code. That key is in the git history and is public, so always set your own `JWT_SECRET`.

## Running without Docker
You need Python 3.11, Node.js 20, PostgreSQL 15, Redis 7 and Ollama. The easiest way to get the databases is to start only them with Compose: `docker compose up -d postgres redis`.

The Python services don't read `.env` themselves. Export it in each terminal first, then set the addresses Compose would normally set:
```bash
cd financial-sentiment-engine
set -a; source .env; set +a
export DATABASE_URL="postgresql://$POSTGRES_USER:$POSTGRES_PASSWORD@localhost:5432/$POSTGRES_DB"
export REDIS_URL=redis://localhost:6379 OLLAMA_HOST=http://localhost:11434
```

- **API** (start it first: it creates the tables):
  ```bash
  cd backend
  python -m venv .venv && source .venv/bin/activate
  pip install --index-url https://download.pytorch.org/whl/cpu torch
  pip install -r requirements.txt
  uvicorn app.main:app --reload --port 8000
  ```
  Uploaded documents are stored in `./chroma_db` (change it with `CHROMA_PATH`).
- **Worker**:
  ```bash
  cd worker
  python -m venv .venv && source .venv/bin/activate
  pip install -r requirements.txt
  python main.py
  ```
- **Frontend** (development server with hot reload):
  ```bash
  cd frontend
  npm ci
  npm run dev
  ```
  For a production build instead: `npm run build && npm start`.

To work on the frontend with hot reload while the rest runs in Docker, stop the frontend container (`docker compose stop frontend`) and run `npm run dev` in `frontend/`; it uses the same port, 3000.

## Running tests
Both suites need a throwaway PostgreSQL database, because they drop and recreate tables. With the Compose database running:
```bash
cd financial-sentiment-engine
docker compose exec postgres sh -c 'createdb -U "$POSTGRES_USER" fse_test'
set -a; source .env; set +a
export TEST_DATABASE_URL="postgresql://$POSTGRES_USER:$POSTGRES_PASSWORD@localhost:5432/fse_test"
```
Yahoo Finance, Ollama and Gemini are never called: the tests replace the code that would reach them.

- **Backend**, in the backend's virtual environment (see above): `pip install pytest`, then `pytest backend/tests`. Set `TEST_REDIS_URL` as well to include Redis.
- **Worker**, in the worker's virtual environment: `pip install -r worker/tests/requirements.txt`, then `pytest worker/tests`. Without `TEST_DATABASE_URL` the database tests are skipped and the rest still run; the database name must end in `test`.
