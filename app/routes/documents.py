import logging
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query

from app.firebase_config import db
from app.routes.auth import registrar_log
from app.schemas.document import DocumentResponse
from app.services.auth_service import get_user_by_id
from app.services.document_service import buscar_documentos_por_termo
from app.status import normalizar_status
from app.utils.security import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/documents", tags=["Documentos"])

DATA_MINIMA = datetime.min.replace(tzinfo=timezone.utc)


def buscar_documento_do_usuario(document_id: str, usuario_id: str):
    """Retorna (referência, dados) do documento, ou 404 se não existir ou for de outro usuário."""
    documento_ref = db.collection("documents").document(document_id)
    snapshot = documento_ref.get()
    if not snapshot.exists:
        raise HTTPException(status_code=404, detail="Documento não encontrado")

    documento = snapshot.to_dict()
    if str(documento.get("usuario_id")) != str(usuario_id):
        raise HTTPException(status_code=404, detail="Documento não encontrado")

    documento["status"] = normalizar_status(documento.get("status"))
    return documento_ref, documento


@router.get("/", response_model=List[DocumentResponse])
def listar_documentos(usuario_id: str = Depends(get_current_user)):
    documentos = []
    for snapshot in db.collection("documents").where("usuario_id", "==", str(usuario_id)).stream():
        documento = snapshot.to_dict()
        documento["status"] = normalizar_status(documento.get("status"))
        documentos.append(documento)

    documentos.sort(key=lambda doc: doc.get("data_upload") or DATA_MINIMA, reverse=True)
    return documentos


@router.get("/search")
def pesquisar_documentos(
    q: str = Query(..., description="Termo de pesquisa", max_length=100),
    usuario_id: str = Depends(get_current_user),
):
    termo = q.strip()
    if len(termo) < 2:
        raise HTTPException(status_code=400, detail="O termo de pesquisa deve ter pelo menos 2 caracteres.")
    return buscar_documentos_por_termo(usuario_id, termo)


@router.get("/{document_id}", response_model=DocumentResponse)
def obter_documento(document_id: str, usuario_id: str = Depends(get_current_user)):
    _, documento = buscar_documento_do_usuario(document_id, usuario_id)
    return documento


@router.delete("/{document_id}")
def excluir_documento(document_id: str, usuario_id: str = Depends(get_current_user)):
    documento_ref, documento = buscar_documento_do_usuario(document_id, usuario_id)

    try:
        # ocr_results só existe em documentos do fluxo antigo.
        for colecao in ("ai_results", "ocr_results"):
            for snapshot in db.collection(colecao).where("documento_id", "==", document_id).stream():
                snapshot.reference.delete()
        documento_ref.delete()
    except Exception as erro:
        logger.exception("Falha ao excluir documento %s", document_id)
        raise HTTPException(status_code=500, detail="Não foi possível excluir o documento.") from erro

    usuario = get_user_by_id(usuario_id) or {}
    registrar_log(
        usuario_id=usuario_id,
        usuario_email=usuario.get("email", ""),
        acao="EXCLUSAO_DOCUMENTO",
        descricao=f"Documento excluído: {documento.get('nome_arquivo')}",
        documento_id=document_id,
    )
    return {"message": "Documento excluído com sucesso"}
