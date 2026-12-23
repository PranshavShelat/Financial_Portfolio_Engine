# Financial Sentiment Engine: frontend

The Next.js app for the Financial Sentiment Engine: dashboard, watchlist, stock pages and portfolio. It talks to the FastAPI backend in `../backend`. See the [main README](../../README.md) for the whole stack.

## Development
```bash
npm ci
npm run dev        # http://localhost:3000, with hot reload
npm run lint
```
The API must be running (default `http://localhost:8000`). To use another address, set `NEXT_PUBLIC_API_URL` before starting or building; the value is built into the browser bundle. The API only accepts requests from the origins in its `CORS_ORIGINS` setting.

## Production
```bash
npm run build
npm start          # next start, port 3000
```
`docker compose up -d --build` in `financial-sentiment-engine/` builds the same thing as an image (see `Dockerfile`).

## Layout
- `src/app/`: routes (`/`, `/watchlist`, `/stock/[symbol]`, `/portfolio`, `/login`, `/signup`).
- `src/components/`: screens and tiles, one folder per area (`dashboard`, `watchlist`, `stock`, `portfolio`, `shell`, `ui`).
- `src/lib/`: API client (`api.ts`) and market data helpers (`market.ts`).
