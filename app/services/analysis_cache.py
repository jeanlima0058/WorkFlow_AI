"""Reaproveita análises de arquivos idênticos, sem chamar a IA de novo.

A chave é uma "impressão digital" (SHA-256) do conteúdo do arquivo junto com a
instrução do usuário. Mudar um único byte do arquivo, ou a instrução, gera outra chave.

Variáveis de ambiente:
    CACHE_ANALISES = "1" (padrão) liga, "0" desliga
    CACHE_ESCOPO   = "usuario" (padrão): cada usuário só reaproveita as próprias análises
                     "global": usuários diferentes reaproveitam a análise do mesmo arquivo
    CACHE_DIAS     = validade em dias (padrão 30)
"""
import hashlib
import logging
import os
import re
from datetime import datetime, timedelta, timezone

from app.firebase_config import db

logger = logging.getLogger(__name__)

COLECAO = "analysis_cache"
# Mudou o prompt ou o formato da análise? Aumente a versão para não reaproveitar respostas antigas.
VERSAO = "1"


def ativo() -> bool:
    return os.getenv("CACHE_ANALISES", "1").strip() not in ("0", "false", "False", "")


def _dias() -> int:
    try:
        return max(1, int(os.getenv("CACHE_DIAS", "30")))
    except ValueError:
        return 30


def chave(conteudo: bytes, instrucao: str, usuario_id: str) -> str:
    escopo = os.getenv("CACHE_ESCOPO", "usuario").strip().lower()
    dono = "global" if escopo == "global" else f"u:{usuario_id}"
    instrucao_normalizada = re.sub(r"\s+", " ", (instrucao or "").strip().lower())
    h = hashlib.sha256()
    h.update(f"v{VERSAO}|{dono}|{instrucao_normalizada}|".encode("utf-8"))
    h.update(conteudo)
    return h.hexdigest()


def buscar(chave_cache: str) -> dict | None:
    """Devolve {"analise": ..., "modelo": ..., "nivel": ...} ou None. Falhas nunca quebram a análise."""
    if not ativo():
        return None
    try:
        snapshot = db.collection(COLECAO).document(chave_cache).get()
        if not snapshot.exists:
            return None
        dados = snapshot.to_dict()
        criado = dados.get("criado_em")
        if criado and criado < datetime.now(timezone.utc) - timedelta(days=_dias()):
            return None
        return dados
    except Exception:
        logger.exception("Falha ao consultar o cache de análises")
        return None


def salvar(chave_cache: str, analise: dict, modelo: str, nivel: str) -> None:
    if not ativo():
        return
    try:
        db.collection(COLECAO).document(chave_cache).set({
            "analise": analise,
            "modelo": modelo,
            "nivel": nivel,
            "criado_em": datetime.now(timezone.utc),
        })
    except Exception:
        logger.exception("Falha ao gravar o cache de análises")
