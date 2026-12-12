from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException, UploadFile

from app.firebase_config import db
from app.status import StatusDocumento, normalizar_status


# ============================================================
# FORMATOS ACEITOS
# ============================================================

MIMES_PERMITIDOS = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".bmp": "image/bmp",
    ".tiff": "image/tiff",
    ".tif": "image/tiff",
    ".webp": "image/webp",
    ".txt": "text/plain",
    ".csv": "text/csv",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".xlsm": "application/vnd.ms-excel.sheet.macroEnabled.12",
    ".yaml": "application/x-yaml",
    ".yml": "application/x-yaml",
}

EXTENSOES_PERMITIDAS = set(MIMES_PERMITIDOS)

TAMANHO_MAXIMO = 10 * 1024 * 1024

# O Firestore aceita no máximo 30 valores em uma consulta "in".
LOTE_CONSULTA_IN = 30


# ============================================================
# VALIDAÇÃO
# ============================================================

def validar_arquivo(arquivo: UploadFile, conteudo: bytes) -> str:
    extensao = Path(arquivo.filename or "").suffix.lower()

    if not extensao:
        raise HTTPException(status_code=400, detail="O arquivo precisa ter uma extensão")

    if extensao not in EXTENSOES_PERMITIDAS:
        raise HTTPException(
            status_code=400,
            detail="Formato não permitido. Envie PDF, imagens, TXT, CSV, XLS, XLSX, XLSM, YAML ou YML.",
        )

    if not conteudo:
        raise HTTPException(status_code=400, detail="O arquivo está vazio")

    if len(conteudo) > TAMANHO_MAXIMO:
        raise HTTPException(status_code=413, detail="O arquivo excede o limite de 10 MB")

    return extensao


def obter_mime_type(extensao: str) -> str:
    return MIMES_PERMITIDOS.get(extensao.lower(), "application/octet-stream")


# ============================================================
# SALVAR DOCUMENTO
# ============================================================

def salvar_documento(arquivo: UploadFile, usuario_id: str, conteudo: bytes | None = None) -> dict:
    """Valida o arquivo e cria o registro do documento no Firestore.

    O arquivo em si não é armazenado: ele só é processado durante a requisição.
    """
    if conteudo is None:
        conteudo = arquivo.file.read(TAMANHO_MAXIMO + 1)

    extensao = validar_arquivo(arquivo, conteudo)

    documento_ref = db.collection("documents").document()
    documento = {
        "id": documento_ref.id,
        "usuario_id": str(usuario_id),
        "nome_arquivo": arquivo.filename or "arquivo_sem_nome",
        "tipo_arquivo": obter_mime_type(extensao),
        "tamanho": len(conteudo),
        "caminho_arquivo": None,
        "status": StatusDocumento.RECEBIDO.value,
        "data_upload": datetime.now(timezone.utc),
    }
    documento_ref.set(documento)
    return documento


# ============================================================
# BUSCA DE DOCUMENTOS
# ============================================================

CAMPOS_BUSCA = [
    # (campo, tipo de correspondência), em ordem de prioridade
    ("palavras_chave", "palavra_chave"),
    ("insights", "insight"),
    ("resumo", "resumo"),
    ("tipo_documento", "tipo"),
    ("categoria", "tipo"),
]


def _trecho(texto: str, termo: str, margem: int = 60) -> str:
    indice = texto.lower().find(termo)
    inicio = max(0, indice - margem)
    fim = min(len(texto), indice + len(termo) + margem)
    return texto[inicio:fim].strip()


def _analises_dos_documentos(ids: list[str]) -> dict[str, dict]:
    """Busca as análises de IA apenas dos documentos informados."""
    analises = {}
    for i in range(0, len(ids), LOTE_CONSULTA_IN):
        lote = ids[i:i + LOTE_CONSULTA_IN]
        for snapshot in db.collection("ai_results").where("documento_id", "in", lote).stream():
            dados = snapshot.to_dict()
            analises[dados.get("documento_id")] = dados
    return analises


def buscar_documentos_por_termo(usuario_id: str, termo: str) -> list[dict]:
    termo = termo.lower()

    documentos = {
        snapshot.id: snapshot.to_dict()
        for snapshot in db.collection("documents").where("usuario_id", "==", str(usuario_id)).stream()
    }
    if not documentos:
        return []

    analises = _analises_dos_documentos(list(documentos))

    resultados = []
    for doc_id, doc in documentos.items():
        analise = analises.get(doc_id, {})
        match_type = None
        trecho = None

        if termo in (doc.get("nome_arquivo") or "").lower():
            match_type = "nome"
        else:
            for campo, tipo in CAMPOS_BUSCA:
                texto = str(analise.get(campo) or "")
                if termo in texto.lower():
                    match_type = tipo
                    if campo != "palavras_chave":
                        trecho = _trecho(texto, termo)
                    break

        if not match_type:
            continue

        resultados.append({
            "id": doc_id,
            "nome_arquivo": doc.get("nome_arquivo"),
            "tipo_arquivo": doc.get("tipo_arquivo"),
            "tamanho": doc.get("tamanho"),
            "data_upload": doc.get("data_upload"),
            "status": normalizar_status(doc.get("status")),
            "match_type": match_type,
            "insight_snippet": trecho,
            "palavras_chave": analise.get("palavras_chave"),
        })

    resultados.sort(key=lambda r: r.get("data_upload") or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    return resultados
