from fastapi import APIRouter, Depends, HTTPException, Request
from app.schemas.user import UserCreate, UserRegister, UserResponse
from app.schemas.auth import LoginRequest, TokenResponse
from app.services.auth_service import (
    EmailDeUsuarioExcluido,
    authenticate_user,
    create_user,
    get_user_by_id,
    usuario_ativo,
)
from app.utils.rate_limit import limpar_falhas, registrar_falha, segundos_bloqueado
from app.utils.security import create_access_token, get_current_user
from app.firebase_config import db
from datetime import datetime, timezone

router = APIRouter(prefix="/auth", tags=["Autenticação"])

# Falhas de login permitidas em 15 minutos.
MAX_FALHAS_POR_CONTA_E_IP = 5
MAX_FALHAS_POR_IP = 20
# Independe do IP (o X-Forwarded-For pode ser forjado). É mais alto para que
# um terceiro não consiga bloquear facilmente a conta de outra pessoa.
MAX_FALHAS_POR_CONTA = 10


def registrar_log(usuario_id: str, usuario_email: str, acao: str, descricao: str, documento_id: str = None):
    """Registra um log no Firestore."""
    log_ref = db.collection("logs").document()
    log_ref.set({
        "id": log_ref.id,
        "usuario_id": str(usuario_id),
        "usuario_email": usuario_email,
        "acao": acao,
        "descricao": descricao,
        "documento_id": documento_id,
        "data": datetime.now(timezone.utc)
    })


def _ip_cliente(request: Request) -> str:
    # O Render fica atrás de um proxy: o IP real é o primeiro do X-Forwarded-For.
    encaminhado = request.headers.get("x-forwarded-for", "")
    if encaminhado:
        return encaminhado.split(",")[0].strip()
    return request.client.host if request.client else "desconhecido"


@router.post("/register", response_model=UserResponse)
def register(user_data: UserRegister):
    try:
        # O cadastro público sempre cria um usuário comum.
        new_user = create_user(UserCreate(**user_data.model_dump(), tipo_usuario="usuario"))
        registrar_log(
            usuario_id=new_user["id"],
            usuario_email=new_user["email"],
            acao="CADASTRO_USUARIO",
            descricao=f"Novo usuário cadastrado: {new_user['email']}"
        )
        return new_user
    except EmailDeUsuarioExcluido:
        # No cadastro público, não revela que a conta existe e foi desativada.
        raise HTTPException(status_code=400, detail="E-mail já cadastrado")
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))


@router.post("/login", response_model=TokenResponse)
def login(login_data: LoginRequest, request: Request):
    email = login_data.email.lower().strip()
    ip = _ip_cliente(request)
    chave_conta = f"conta:{ip}:{email}"
    chave_ip = f"ip:{ip}"
    chave_email = f"email:{email}"

    espera = segundos_bloqueado({
        chave_conta: MAX_FALHAS_POR_CONTA_E_IP,
        chave_ip: MAX_FALHAS_POR_IP,
        chave_email: MAX_FALHAS_POR_CONTA,
    })
    if espera:
        minutos = max(1, round(espera / 60))
        raise HTTPException(
            status_code=429,
            detail=f"Muitas tentativas de login. Tente novamente em {minutos} minuto(s).",
            headers={"Retry-After": str(espera)},
        )

    user = authenticate_user(email, login_data.senha)
    if not user:
        registrar_falha(chave_conta, chave_ip, chave_email)
        raise HTTPException(status_code=401, detail="E-mail ou senha inválidos")

    limpar_falhas(chave_conta, chave_email)
    # Só avisa da conta desativada depois de a senha conferir.
    if not usuario_ativo(user):
        raise HTTPException(status_code=403, detail="Sua conta foi desativada. Fale com um administrador.")
    token = create_access_token({"sub": str(user["id"]), "email": user["email"]})
    registrar_log(
        usuario_id=user["id"],
        usuario_email=user["email"],
        acao="LOGIN",
        descricao="Login realizado com sucesso"
    )
    return {"access_token": token, "token_type": "bearer"}


@router.get("/me", response_model=UserResponse)
def get_me(user_id: str = Depends(get_current_user)):
    user = get_user_by_id(user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    # Remove a senha antes de retornar
    user.pop("senha", None)
    return user
