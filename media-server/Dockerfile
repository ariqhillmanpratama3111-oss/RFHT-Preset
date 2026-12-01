FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt ./requirements.txt
RUN pip install --upgrade pip && pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch torchvision && pip install --no-cache-dir -r requirements.txt
COPY api ./api
RUN useradd --create-home --uid 10001 rfht && mkdir -p /data/jobs && chown -R rfht:rfht /app /data
USER rfht
ENV RFHT_MEDIA_DATA=/data
EXPOSE 8088
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8088", "--workers", "1"]
