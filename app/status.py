from enum import Enum


class StatusDocumento(str, Enum):
    """Ciclo de vida de um documento: RECEBIDO -> ANALISANDO -> ANALISADO | ERRO."""

    RECEBIDO = "RECEBIDO"
    ANALISANDO = "ANALISANDO"
    ANALISADO = "ANALISADO"
    ERRO = "ERRO"


# Status gravados pelo fluxo antigo (OCR + análise em duas etapas). Ainda podem
# existir no Firestore; são exibidos como o status atual equivalente.
STATUS_LEGADOS = {
    "PROCESSANDO": StatusDocumento.ANALISANDO,
    "PROCESSADO": StatusDocumento.RECEBIDO,
    "OCR_CONCLUIDO": StatusDocumento.RECEBIDO,
    "CONCLUIDO": StatusDocumento.ANALISADO,
}


def normalizar_status(status: str | None) -> str:
    if status in StatusDocumento._value2member_map_:
        return status
    return STATUS_LEGADOS.get(status or "", StatusDocumento.RECEBIDO).value
