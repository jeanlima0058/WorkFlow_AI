from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from google.cloud.firestore_v1.base_query import FieldFilter

import logging
import os

from app.firebase_config import db
from app.schemas.assistant import PerguntaAssistente
from app.services import admin_assistant
from app.utils import rate_limit
from app.services.auth_service import EmailDeUsuarioExcluido, usuario_ativo
from app.utils.security import esquecer_usuario, get_current_user
from app.schemas.user import UserCreate, UserResponse
from app.status import StatusDocumento, normalizar_status

FUSO = ZoneInfo("America/Sao_Paulo")
logger = logging.getLogger(__name__)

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
    # Lê só o campo `ativo`: contas excluídas não entram no total.
    usuarios = [s.to_dict() or {} for s in db.collection("users").select(["ativo"]).stream()]
    total_users = sum(usuario_ativo(u) for u in usuarios)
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
        "deleted_users": len(usuarios) - total_users,
        "total_docs": len(all_docs),
        "analyzed_docs": status_counts.get(StatusDocumento.ANALISADO.value, 0),
        "total_analyses": total_analyses,
        "doc_types": doc_types,
        "status_counts": status_counts,
        **_resumo_ultimos_dias(dias=7),
    }


def _resumo_ultimos_dias(dias: int) -> dict:
    """Análises por dia (horário de Brasília) e uso da IA nos últimos `dias` dias."""
    hoje = datetime.now(FUSO).date()
    inicio = hoje - timedelta(days=dias - 1)
    inicio_utc = datetime.combine(inicio, time.min, tzinfo=FUSO).astimezone(timezone.utc)

    contagem = {inicio + timedelta(days=i): 0 for i in range(dias)}
    uso = {
        "analises": 0,
        "do_cache": 0,
        "escaladas": 0,
        "tokens_entrada": 0,
        "tokens_saida": 0,
        "custo_estimado_usd": 0.0,
        "custo_completo": True,  # False se alguma análise não tem preço configurado
        "por_modelo": {},
        "por_nivel": {},
    }

    consulta = (
        db.collection("ai_results")
        .where(filter=FieldFilter("data_processamento", ">=", inicio_utc))
        .select(["data_processamento", "modelo", "nivel", "uso"])
        .stream()
    )
    for snapshot in consulta:
        dados = snapshot.to_dict()
        data = dados.get("data_processamento")
        if data:
            dia = data.astimezone(FUSO).date()
            if dia in contagem:
                contagem[dia] += 1

        uso["analises"] += 1
        info = dados.get("uso") or {}
        modelo = dados.get("modelo") or info.get("modelo") or "sem registro (antigas)"
        nivel = dados.get("nivel") or info.get("nivel") or "sem registro (antigas)"
        if info.get("cache"):
            uso["do_cache"] += 1
            modelo = "reaproveitada do cache"
        uso["por_modelo"][modelo] = uso["por_modelo"].get(modelo, 0) + 1
        uso["por_nivel"][nivel] = uso["por_nivel"].get(nivel, 0) + 1
        if info.get("escalou"):
            uso["escaladas"] += 1
        uso["tokens_entrada"] += int(info.get("tokens_entrada") or 0)
        uso["tokens_saida"] += int(info.get("tokens_saida") or 0)
        custo = info.get("custo_estimado_usd")
        if custo is None:
            uso["custo_completo"] = False
        else:
            uso["custo_estimado_usd"] += float(custo)

    uso["custo_estimado_usd"] = round(uso["custo_estimado_usd"], 4)
    return {
        "analyses_per_day": [{"data": dia.isoformat(), "total": total} for dia, total in contagem.items()],
        "ai_usage": uso,
    }

@router.get("/users", response_model=list[UserResponse])
def list_users(admin_id: str = Depends(is_admin)):
    """Lista todos os usuários cadastrados."""
    users = []
    for user in db.collection("users").stream():
        data = user.to_dict()
        # Remove a senha do retorno (segurança)
        data.pop("senha", None)
        data["ativo"] = usuario_ativo(data)
        users.append(data)

    # Troca o id de quem excluiu pelo nome.
    nomes = {u.get("id"): u.get("nome") for u in users}
    for u in users:
        if u.get("excluido_por"):
            u["excluido_por"] = nomes.get(u["excluido_por"], "administrador removido")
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
    except EmailDeUsuarioExcluido as error:
        raise HTTPException(status_code=409, detail=str(error))
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))


def _buscar_usuario(user_id: str):
    ref = db.collection("users").document(user_id)
    snapshot = ref.get()
    if not snapshot.exists:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    return ref, snapshot.to_dict()


def _registrar(admin_id: str, acao: str, descricao: str):
    from app.routes.auth import registrar_log
    admin = db.collection("users").document(admin_id).get().to_dict() or {}
    registrar_log(usuario_id=admin_id, usuario_email=admin.get("email", ""), acao=acao, descricao=descricao)


@router.delete("/users/{user_id}", response_model=UserResponse)
def excluir_usuario(user_id: str, admin_id: str = Depends(is_admin)):
    """Exclusão lógica: a conta perde o acesso, mas documentos, análises e logs continuam."""
    if user_id == admin_id:
        raise HTTPException(status_code=400, detail="Você não pode excluir a sua própria conta.")
    ref, usuario = _buscar_usuario(user_id)
    if not usuario_ativo(usuario):
        raise HTTPException(status_code=409, detail="Este usuário já está excluído.")

    if str(usuario.get("tipo_usuario", "")).lower().strip() == "admin":
        admins_ativos = [
            s for s in db.collection("users").where("tipo_usuario", "==", "admin").stream()
            if usuario_ativo(s.to_dict())
        ]
        if len(admins_ativos) <= 1:
            raise HTTPException(status_code=400, detail="Não é possível excluir o último administrador.")

    mudancas = {"ativo": False, "data_exclusao": datetime.now(timezone.utc), "excluido_por": admin_id}
    ref.update(mudancas)
    esquecer_usuario(user_id)
    _registrar(admin_id, "EXCLUSAO_USUARIO", f"Usuário excluído: {usuario.get('nome')} ({usuario.get('email')})")

    usuario.update(mudancas)
    usuario.pop("senha", None)
    usuario["excluido_por"] = (db.collection("users").document(admin_id).get().to_dict() or {}).get("nome")
    return usuario


@router.post("/users/{user_id}/reactivate", response_model=UserResponse)
def reativar_usuario(user_id: str, admin_id: str = Depends(is_admin)):
    ref, usuario = _buscar_usuario(user_id)
    if usuario_ativo(usuario):
        raise HTTPException(status_code=409, detail="Este usuário já está ativo.")

    mudancas = {"ativo": True, "data_exclusao": None, "excluido_por": None}
    ref.update(mudancas)
    esquecer_usuario(user_id)
    _registrar(admin_id, "REATIVACAO_USUARIO", f"Usuário reativado: {usuario.get('nome')} ({usuario.get('email')})")

    usuario.update(mudancas)
    usuario.pop("senha", None)
    return usuario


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


@router.post("/assistant")
def perguntar_ao_assistente(dados: PerguntaAssistente, admin_id: str = Depends(is_admin)):
    """Responde perguntas sobre os dados do painel, usando só métricas agregadas."""
    try:
        limite = max(1, int(os.getenv("ASSISTENTE_LIMITE_HORA", "30")))
    except ValueError:
        limite = 30
    espera = rate_limit.consumir(f"assistente:{admin_id}", limite, 3600)
    if espera:
        minutos = max(1, round(espera / 60))
        raise HTTPException(
            status_code=429,
            detail=f"Você chegou ao limite de {limite} perguntas por hora. Tente de novo em {minutos} min.",
        )
    try:
        return admin_assistant.responder(
            pergunta=dados.pergunta.strip(),
            historico=[m.model_dump() for m in dados.historico],
        )
    except RuntimeError as erro:
        logger.exception("Falha no assistente do painel")
        raise HTTPException(
            status_code=502,
            detail="O assistente não conseguiu responder agora. Tente novamente em alguns instantes.",
        ) from erro
