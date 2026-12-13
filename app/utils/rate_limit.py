"""Limite de tentativas de login falhas, guardado em memória.

Funciona para um único processo (o deploy atual no Render). Com vários
workers ou instâncias, cada um teria seu próprio contador; nesse caso,
mova o estado para um armazenamento compartilhado (Redis, Firestore).
"""

import threading
import time
from collections import defaultdict, deque

JANELA_SEGUNDOS = 15 * 60

_falhas: dict[str, deque] = defaultdict(deque)
_lock = threading.Lock()


def _limpar(chave: str, agora: float) -> deque:
    tentativas = _falhas[chave]
    while tentativas and agora - tentativas[0] > JANELA_SEGUNDOS:
        tentativas.popleft()
    return tentativas


def segundos_bloqueado(limites: dict[str, int]) -> int:
    """Recebe {chave: máximo de falhas} e retorna quantos segundos faltam
    para liberar a chave mais restrita (0 se nenhuma estiver bloqueada)."""
    agora = time.monotonic()
    restante = 0
    with _lock:
        for chave, maximo in limites.items():
            tentativas = _limpar(chave, agora)
            if len(tentativas) >= maximo:
                restante = max(restante, int(JANELA_SEGUNDOS - (agora - tentativas[0])) + 1)
            if not tentativas:
                _falhas.pop(chave, None)
    return restante


def registrar_falha(*chaves: str) -> None:
    agora = time.monotonic()
    with _lock:
        for chave in chaves:
            _limpar(chave, agora).append(agora)


def limpar_falhas(*chaves: str) -> None:
    with _lock:
        for chave in chaves:
            _falhas.pop(chave, None)


# ---------- Limite de uso por janela (ex.: perguntas ao assistente) ----------
_usos: dict[str, deque] = defaultdict(deque)


def consumir(chave: str, maximo: int, janela_segundos: int) -> int:
    """Registra um uso de `chave`. Se o limite da janela já foi atingido, não registra
    e devolve quantos segundos faltam para liberar; senão devolve 0."""
    agora = time.monotonic()
    with _lock:
        usos = _usos[chave]
        while usos and agora - usos[0] > janela_segundos:
            usos.popleft()
        if len(usos) >= maximo:
            return int(janela_segundos - (agora - usos[0])) + 1
        usos.append(agora)
        return 0
