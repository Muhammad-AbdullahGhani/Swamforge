# Swarmforge

Delivery fleets that evolve their own dispatch strategy. A population of fleets plays simulated delivery days; the best
breed and mutate; champions are kept only if they win on days they never trained on. When the champion is weak in a
situation (rain, a stadium rush, missing riders), it splits off a specialist for it, and a coordinator decides who is on
duty from what a real dispatcher can see.

## Deploy on Vercel

The repo deploys as is: `vercel.json` serves `web/` as a static site (Watch, Evolution and Results run from the saved
experiment in `web/data/`) and two small functions in `api/`. Add `ANTHROPIC_API_KEY` in the project's Environment
Variables to let the analyst explain specialists with Claude. Live evolution needs a real machine, so on Vercel the
"Run it live" view explains that; use `run.ps1` or Docker for it. After a new experiment, run `python tools/export_static.py`.

## Run the whole app with Docker

Docker runs everything, live evolution included. On Windows or Mac, install and open Docker Desktop first.

1. Get the code:

       git clone https://github.com/Muhammad-AbdullahGhani/Swamforge.git
       cd Swamforge

2. Optional, for the Claude analyst: create a file called `.env` in that folder containing one line,
   `ANTHROPIC_API_KEY=your-key`. It is listed in `.gitignore`, so it is never committed.
3. Build and start (the first build downloads the Python base image and packages, a few minutes):

       docker compose up --build

4. Open http://localhost:8091 for the landing page, or http://localhost:8091/app.html for the app.
5. Stop it with Ctrl+C, or `docker compose down` from another terminal.

The same image runs on any container host (Render, Railway, Fly.io, Google Cloud Run): point the host at this
repository's Dockerfile and set port 8091.

## Run locally without Docker

    .\run.ps1        then open http://127.0.0.1:8091

Everything runs on this computer's CPU (Python packages: `requirements-server.txt`). With `ANTHROPIC_API_KEY` set, the analyst explains specialists in its own words.

## Results (tools/experiment.py, 20 unseen test days)

| Fleet | On time | Avg delivery | km/order |
|---|---|---|---|
| Nearest rider | 47.5% | 41.9 min | 4.73 |
| Textbook rule (fastest arrival) | 69.0% | 32.2 min | 4.54 |
| Same brain, hand-tuned | 76.1% | 26.7 min | 4.99 |
| Evolved, one brain | 84.3% | 25.0 min | 4.06 |
| Evolved team (4 specialists) | 85.4% | 24.4 min | 3.91 |

Most of the gain comes from evolution itself; specialists add a smaller step, mostly on short-staffed days. Rain stays
hard for every strategy because at peak there are not enough riders.

## Parts

- `evo/sim.py` the city: many delivery days simulated at once with NumPy (orders, cooking, riders, traffic, weather).
- `evo/policy.py` the textbook strategies, the evolved brain (11 readable genes), situations and the coordinator.
- `evo/evolve.py` the genetic algorithm: tournament selection, blend crossover, mutation, validation-based champions, specialist creation.
- `evo/replay.py` one day played by two fleets, for the browser.
- `tools/experiment.py` the full experiment (writes runs/main.json); `tools/live.py` a live run for the page.
- `server/main.py` FastAPI; `web/` Three.js city, SVG charts, no build step.
- `tools/ui_check.mjs` walks through the page in Chrome (desktop and phone).
