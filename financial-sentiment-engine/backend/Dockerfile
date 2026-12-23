FROM python:3.11-slim

WORKDIR /app

# The embedding model runs on the CPU. Install the CPU-only torch build first, so the requirements below
# (sentence-transformers needs torch) find it already installed and don't pull the multi-GB CUDA wheels.
RUN pip install --default-timeout=1000 --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch

COPY requirements.txt .
RUN pip install --default-timeout=1000 --no-cache-dir -r requirements.txt

COPY ./app ./app

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
