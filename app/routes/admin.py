from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from google.cloud.firestore_v1.base_query import FieldFilter

from app.firebase_config import db
from app.utils.security import get_current_user
from app.schemas.user import UserCreate, UserResponse
from app.status import StatusDocumento, normalizar_status

FUSO = ZoneInfo("America/Sao_Paulo")

router = APIRouter(
    prefix="/admin",
    tags=["Administração"]
)

def is_admin(user_id: str = Depends(get_current_user)):
    """
    Dependência para verificar se o usuário é ADMIN.
    Normaliza o valor de tipo_usuario para comparação segura.
    Retorna 403 se o usuário não for administrador.
    """
    user_ref = db.collection("users").document(user_id)
    user_doc = user_ref.get()
    
    if not user_doc.exists:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    
    user_data = user_doc.to_dict()
    tipo_usuario = str(user_data.get("tipo_usuario", "")).lower().strip()
    
    if tipo_usuario != "admin":
        raise HTTPException(
            status_code=403, 
            detail="Acesso negado. Permissão de administrador necessária."
        )
    
    return user_id

@router.get("/stats")
def get_admin_stats(admin_id: str = Depends(is_admin)):
    """Retorna estatísticas para o dashboard administrativo."""
    total_users = db.collection("users").count().get()[0][0].value
    total_analyses = db.collection("ai_results").count().get()[0][0].value

    # Lê só os campos necessários, não os documentos inteiros.
    all_docs = [
        doc.to_dict()
        for doc in db.collection("documents").select(["status", "tipo_arquivo"]).stream()
    ]

    doc_types = {}
    status_counts = {}
    for doc in all_docs:
        tipo = doc.get("tipo_arquivo") or "desconhecido"
        doc_types[tipo] = doc_types.get(tipo, 0) + 1
        status = normalizar_status(doc.get("status"))
        status_counts[status] = status_counts.get(status, 0) + 1

    return {
        "total_users": total_users,
        "total_docs": len(all_docs),
        "analyzed_docs": status_counts.get(StatusDocumento.ANALISADO.value, 0),
        "total_analyses": total_analyses,
        "doc_types": doc_types,
        "status_counts": status_counts,
        "analyses_per_day": _analises_por_dia(dias=7),
    }


def _analises_por_dia(dias: int) -> list[dict]:
    """Quantidade de análises por dia (horário de Brasília) nos últimos `dias` dias."""
    hoje = datetime.now(FUSO).date()
    inicio = hoje - timedelta(days=dias - 1)
    inicio_utc = datetime.combine(inicio, time.min, tzinfo=FUSO).astimezone(timezone.utc)

    contagem = {inicio + timedelta(days=i): 0 for i in range(dias)}
    consulta = (
        db.collection("ai_results")
        .where(filter=FieldFilter("data_processamento", ">=", inicio_utc))
        .select(["data_processamento"])
        .stream()
    )
    for snapshot in consulta:
        data = snapshot.to_dict().get("data_processamento")
        if data:
            dia = data.astimezone(FUSO).date()
            if dia in contagem:
                contagem[dia] += 1

    return [{"data": dia.isoformat(), "total": total} for dia, total in contagem.items()]

@router.get("/users", response_model=list[UserResponse])
def list_users(admin_id: str = Depends(is_admin)):
    """Lista todos os usuários cadastrados."""
    users_ref = db.collection("users").stream()
    users = []
    for user in users_ref:
        data = user.to_dict()
        # Remove a senha do retorno (segurança)
        data.pop("senha", None)
        users.append(data)
    return users

@router.post("/users", response_model=UserResponse)
def create_user_admin(user_data: UserCreate, admin_id: str = Depends(is_admin)):
    """Cadastra um novo usuário (apenas ADMIN)."""
    from app.services.auth_service import create_user
    try:
        new_user = create_user(user_data)
        # Remove a senha do retorno (segurança)
        new_user.pop("senha", None)
        return new_user
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

@router.get("/logs")
def get_logs(admin_id: str = Depends(is_admin)):
    """Retorna os logs mais recentes."""
    logs_ref = (
        db.collection("logs")
        .order_by("data", direction="DESCENDING")
        .limit(100)
        .stream()
    )
    logs = [log.to_dict() for log in logs_ref]
    return logs