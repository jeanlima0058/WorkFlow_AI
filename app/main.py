import logging
import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pathlib import Path

from app.routes.auth import router as auth_router
from app.routes.documents import router as documents_router
from app.routes.ai import router as ai_router
from app.routes.admin import router as admin_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

app = FastAPI(title="DocFlow AI", version="1.0.0")

# Origens extras separadas por vírgula, ex.: CORS_ORIGINS=https://meu-front.com
# O frontend servido pelo próprio FastAPI não precisa de CORS.
ORIGENS_CORS = ["http://localhost:5500", "http://127.0.0.1:5500"] + [
    origem.strip() for origem in os.getenv("CORS_ORIGINS", "").split(",") if origem.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ORIGENS_CORS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# O frontend muda a cada deploy: o navegador sempre confere com o servidor se há
# versão nova (resposta 304 rápida quando nada mudou), em vez de usar uma cópia velha.
@app.middleware("http")
async def sem_cache_do_frontend(request: Request, call_next):
    response = await call_next(request)
    caminho = request.url.path
    if caminho in ("/", "/entrar") or caminho.endswith(".html") or caminho.startswith(("/css/", "/js/")) or caminho.startswith("/favicon"):
        response.headers["Cache-Control"] = "no-cache"
    return response

# Montar arquivos estáticos do frontend
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
app.mount("/css", StaticFiles(directory=FRONTEND_DIR / "css"), name="css")
app.mount("/js", StaticFiles(directory=FRONTEND_DIR / "js"), name="js")

# Rotas da API
app.include_router(auth_router)
app.include_router(documents_router)
app.include_router(ai_router)
app.include_router(admin_router)

# Rotas para servir o frontend
@app.api_route("/", methods=["GET", "HEAD"], include_in_schema=False)
def landing():
    return FileResponse(FRONTEND_DIR / "landing.html")

@app.api_route("/entrar", methods=["GET", "HEAD"], include_in_schema=False)
def login_page():
    return FileResponse(FRONTEND_DIR / "index.html")

@app.get("/dashboard.html", include_in_schema=False)
def dashboard():
    return FileResponse(FRONTEND_DIR / "dashboard.html")

@app.get("/admin.html", include_in_schema=False)
def admin_page():
    return FileResponse(FRONTEND_DIR / "admin.html")

@app.get("/favicon.svg", include_in_schema=False)
@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return FileResponse(FRONTEND_DIR / "favicon.svg", media_type="image/svg+xml")