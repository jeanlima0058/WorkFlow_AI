import os
import threading
import time

from dotenv import load_dotenv
from passlib.context import CryptContext
from jose import jwt, JWTError
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials


load_dotenv()


SECRET_KEY = os.getenv("SECRET_KEY")

if not SECRET_KEY:
    raise RuntimeError(
        "SECRET_KEY não configurada no ambiente"
    )


ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60


pwd_context = CryptContext(
    schemes=["bcrypt"],
    deprecated="auto"
)

security = HTTPBearer()

# Situação da conta por alguns segundos, para não ler o Firestore a cada requisição.
# Ao excluir ou reativar, o painel chama esquecer_usuario() e a mudança vale na hora.
_SITUACAO_SEGUNDOS = 30
_situacao: dict[str, tuple[bool, float]] = {}
_situacao_lock = threading.Lock()


def esquecer_usuario(user_id: str) -> None:
    with _situacao_lock:
        _situacao.pop(str(user_id), None)


def _conta_ativa(user_id: str) -> bool:
    agora = time.monotonic()
    with _situacao_lock:
        guardado = _situacao.get(user_id)
    if guardado and guardado[1] > agora:
        return guardado[0]

    from app.services.auth_service import get_user_by_id, usuario_ativo

    ativa = usuario_ativo(get_user_by_id(user_id))
    with _situacao_lock:
        _situacao[user_id] = (ativa, agora + _SITUACAO_SEGUNDOS)
    return ativa


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(
    password: str,
    password_hash: str
) -> bool:
    return pwd_context.verify(
        password,
        password_hash
    )


def create_access_token(data: dict) -> str:

    to_encode = data.copy()

    expire = datetime.now(
        timezone.utc
    ) + timedelta(
        minutes=ACCESS_TOKEN_EXPIRE_MINUTES
    )

    to_encode.update({
        "exp": expire
    })

    return jwt.encode(
        to_encode,
        SECRET_KEY,
        algorithm=ALGORITHM
    )


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security)
) -> str:

    token = credentials.credentials

    try:

        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )

        user_id = payload.get("sub")

        if user_id is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token inválido"
            )

    except (JWTError, ValueError):

        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token inválido ou expirado"
        )

    user_id = str(user_id)
    if not _conta_ativa(user_id):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sua conta foi desativada. Fale com um administrador."
        )
    return user_id