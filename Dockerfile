# Swarmforge in one container: the simulation, evolution, API and web page on one port.
FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 FLEET_DATA=/app/runs PORT=8091
WORKDIR /app
COPY requirements-server.txt .
RUN pip install --no-cache-dir -r requirements-server.txt
COPY evo evo
COPY server server
COPY tools/live.py tools/live.py
COPY web web
COPY runs/main.json runs/main.json
RUN useradd --create-home app && chown -R app /app/runs
USER app
EXPOSE 8091
CMD ["sh", "-c", "uvicorn main:app --app-dir server --host 0.0.0.0 --port ${PORT}"]
