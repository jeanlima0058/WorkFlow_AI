import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.firebase_config import db
from app.routes.auth import registrar_log
from app.routes.documents import buscar_documento_do_usuario
from app.schemas.ai_result import AIResultResponse
from app.services import analysis_cache
from app.services.auth_service import get_user_by_id
from app.services.direct_ai_service import analisar_arquivo_gemini
from app.services.document_service import TAMANHO_MAXIMO, salvar_documento
from app.status import StatusDocumento
from app.utils.security import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ai", tags=["Inteligência Artificial"])

TAMANHO_MAXIMO_INSTRUCAO = 1000


def _email_usuario(usuario_id: str) -> str:
    try:
        return (get_user_by_id(usuario_id) or {}).get("email", "")
    except Exception:
        logger.exception("Não foi possível obter o e-mail do usuário %s para o log", usuario_id)
        return ""


@router.post("/analyze-upload", response_model=AIResultResponse)
def analisar_upload_direto(
    arquivo: UploadFile = File(...),
    instrucao: str = Form(default=""),
    usuario_id: str = Depends(get_current_user),
):
    """Registra o documento, envia o arquivo diretamente ao Gemini e devolve a análise."""
    # Endpoint síncrono de propósito: o FastAPI o executa em uma thread separada,
    # então a chamada ao Gemini (que pode levar vários segundos) não trava o servidor.
    # Lê no máximo 1 byte além do limite; o validador rejeita o excesso.
    conteudo = arquivo.file.read(TAMANHO_MAXIMO + 1)

    instrucao = (instrucao or "").strip()
    if len(instrucao) > TAMANHO_MAXIMO_INSTRUCAO:
        raise HTTPException(
            status_code=400,
            detail=f"A instrução pode ter no máximo {TAMANHO_MAXIMO_INSTRUCAO} caracteres.",
        )

    try:
        documento = salvar_documento(arquivo=arquivo, usuario_id=usuario_id, conteudo=conteudo)
    except HTTPException:
        raise
    except Exception as erro:
        logger.exception("Falha ao registrar documento do usuário %s", usuario_id)
        raise HTTPException(status_code=500, detail="Não foi possível registrar o documento.") from erro

    documento_id = documento["id"]
    documento_ref = db.collection("documents").document(documento_id)
    documento_ref.update({"status": StatusDocumento.ANALISANDO.value})

    # Mesmo arquivo com a mesma instrução já analisado? Reaproveita, sem chamar a IA.
    chave_cache = analysis_cache.chave(conteudo, instrucao, str(usuario_id))
    em_cache = analysis_cache.buscar(chave_cache)

    try:
        if em_cache:
            analise = em_cache["analise"]
            uso = {
                "nivel": em_cache.get("nivel"),
                "modelo": em_cache.get("modelo"),
                "tentativas": [],
                "escalou": False,
                "tokens_entrada": 0,
                "tokens_saida": 0,
                "custo_estimado_usd": 0.0,
                "cache": True,
            }
        else:
            analise, uso = analisar_arquivo_gemini(
                conteudo=conteudo,
                nome_arquivo=documento["nome_arquivo"],
                instrucao=instrucao,
            )
            analysis_cache.salvar(chave_cache, analise, uso["modelo"], uso["nivel"])
    except ValueError as erro:
        # Mensagens de ValueError são nossas (formato não suportado, arquivo corrompido).
        documento_ref.update({"status": StatusDocumento.ERRO.value})
        raise HTTPException(status_code=415, detail=str(erro)) from erro
    except Exception as erro:
        logger.exception("Falha na análise do documento %s", documento_id)
        documento_ref.update({"status": StatusDocumento.ERRO.value})
        raise HTTPException(
            status_code=502,
            detail="Não foi possível analisar o documento agora. Tente novamente em alguns instantes.",
        ) from erro

    resultado_ref = db.collection("ai_results").document()
    resultado = {
        "id": resultado_ref.id,
        "documento_id": documento_id,
        "usuario_id": str(usuario_id),
        **analise,
        "instrucao": instrucao or None,
        "provedor": "gemini",
        "modelo": uso["modelo"],
        "nivel": uso["nivel"],
        "cache": uso["cache"],
        "uso": uso,
        "status": "CONCLUIDO",
        "data_processamento": datetime.now(timezone.utc),
    }
    resultado_ref.set(resultado)
    documento_ref.update({"status": StatusDocumento.ANALISADO.value})

    registrar_log(
        usuario_id=usuario_id,
        usuario_email=_email_usuario(usuario_id),
        acao="AI_ANALYSIS",
        descricao=(
            f"Análise concluída para {documento['nome_arquivo']}"
            + (" (reaproveitada do cache)." if uso["cache"] else f" com {uso['modelo']} (nível {uso['nivel']}).")
        ),
        documento_id=documento_id,
    )
    return resultado


@router.get("/result/{document_id}", response_model=AIResultResponse)
def obter_resultado_ai(document_id: str, usuario_id: str = Depends(get_current_user)):
    buscar_documento_do_usuario(document_id, usuario_id)

    resultados = [
        snapshot.to_dict() | {"id": snapshot.id}
        for snapshot in db.collection("ai_results").where("documento_id", "==", document_id).stream()
    ]
    if not resultados:
        raise HTTPException(status_code=404, detail="Ainda não existe uma análise de IA para este documento")

    # Documentos antigos podem ter mais de uma análise: devolve a mais recente.
    data_minima = datetime.min.replace(tzinfo=timezone.utc)
    return max(resultados, key=lambda r: r.get("data_processamento") or data_minima)
