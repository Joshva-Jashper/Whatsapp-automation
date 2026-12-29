FROM node:22-bookworm-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    VIRTUAL_ENV=/opt/venv \
    PLAYWRIGHT_BROWSERS_PATH=/opt/playwright \
    PUPPETEER_CACHE_DIR=/opt/puppeteer \
    WA_DOCKER=1

ENV PATH="${VIRTUAL_ENV}/bin:${PATH}"

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       python3 python3-venv ca-certificates fonts-liberation tzdata libatomic1 \
    && python3 -m venv "${VIRTUAL_ENV}" \
    && rm -rf /var/lib/apt/lists/*

# Install Playwright's browser and the Linux browser dependencies.
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && python -m playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/*

# Install Puppeteer's browser separately for whatsapp-web.js.
COPY package.json package-lock.json ./
RUN npm ci \
    && npx puppeteer browsers install chrome \
    && npm cache clean --force

COPY main.py playwright_website.py website_session.py \
     whatsapp_pipe.py whatsapp_sender.js ./

RUN mkdir -p /app/.wwebjs_auth /app/.wwebjs_cache \
    && chown -R node:node /app /opt/puppeteer \
    && chmod -R a+rX /opt/playwright

USER node

CMD ["python", "main.py"]
