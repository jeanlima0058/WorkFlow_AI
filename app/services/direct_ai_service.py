import io
import json
import logging
import os
import time
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from google.genai import types
from PIL import Image, ImageSequence

from app.services import model_router
from app.services.spreadsheet_extractor import planilha_para_texto

logger = logging.getLogger(__name__)

load_dotenv()

PROMPT_BASE = """
Você é uma IA especializada em análise de documentos. Leia o arquivo enviado diretamente e produza uma análise fiel ao seu conteúdo.

Regras:
- Use somente informações presentes no documento.
- Não invente nomes, números, datas, valores ou acontecimentos.
- Diferencie fatos de interpretações e recomendações.
- Preserve valores e unidades como aparecem no documento.
- Quando uma informação não existir ou estiver ilegível, informe isso claramente.
- Considere também a instrução personalizada do usuário, sem ignorar as regras acima.

Retorne exclusivamente um JSON válido com esta estrutura e todos estes campos:
{
  "tipo_documento": "",
  "categoria": "",
  "resumo": "",
  "informacoes_principais": "",
  "insights": "",
  "recomendacoes": "",
  "palavras_chave": "",
  "alertas": "",
  "confianca": 0.0
}
O campo confianca deve ser um número entre 0 e 1.
""".strip()


# Enviados ao Gemini como estão.
MIMES_DIRETOS = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}
# Lidos como texto.
EXTENSOES_TEXTO = {".txt", ".csv", ".yaml", ".yml"}
# Convertidos em texto CSV.
EXTENSOES_PLANILHA = {".xls", ".xlsx", ".xlsm"}
# Convertidos em PNG (o Gemini não aceita esses formatos de imagem).
EXTENSOES_IMAGEM_CONVERTIDA = {".bmp", ".gif", ".tif", ".tiff"}

EXTENSOES_SUPORTADAS = (
    set(MIMES_DIRETOS) | EXTENSOES_TEXTO | EXTENSOES_PLANILHA | EXTENSOES_IMAGEM_CONVERTIDA
)

LIMITE_CARACTERES = 60000
LIMITE_PAGINAS_IMAGEM = 10


def _decodificar_texto(conteudo: bytes) -> str:
    try:
        return conteudo.decode("utf-8-sig")
    except UnicodeDecodeError:
        return conteudo.decode("latin-1")


def _imagem_para_png(conteudo: bytes) -> list[bytes]:
    """Converte BMP/GIF/TIFF em PNG. TIFFs com várias páginas viram várias imagens."""
    try:
        imagem = Image.open(io.BytesIO(conteudo))
        paginas = []
        for indice, quadro in enumerate(ImageSequence.Iterator(imagem)):
            if indice >= LIMITE_PAGINAS_IMAGEM:
                break
            # GIF animado: só o primeiro quadro interessa.
            if imagem.format == "GIF" and indice > 0:
                break
            saida = io.BytesIO()
            quadro.convert("RGB").save(saida, format="PNG")
            paginas.append(saida.getvalue())
        return paginas
    except Exception as erro:
        raise ValueError("Não foi possível ler a imagem. Verifique se o arquivo não está corrompido.") from erro


def _conteudo_para_gemini(conteudo: bytes, nome_arquivo: str, extensao: str) -> tuple[list, str | None, int]:
    """Prepara o arquivo no formato que o Gemini aceita.

    Devolve as partes a enviar, o texto (quando o arquivo vira texto) e o número de imagens.
    """
    if extensao in EXTENSOES_TEXTO or extensao in EXTENSOES_PLANILHA:
        if extensao in EXTENSOES_PLANILHA:
            texto = planilha_para_texto(conteudo, nome_arquivo)
        else:
            texto = _decodificar_texto(conteudo)
        if len(texto) > LIMITE_CARACTERES:
            texto = texto[:LIMITE_CARACTERES] + "\n\n[Conteúdo truncado pelo limite de análise.]"
        return [f"CONTEÚDO DO DOCUMENTO ({nome_arquivo}):\n\n{texto}"], texto, 0

    if extensao in EXTENSOES_IMAGEM_CONVERTIDA:
        imagens = _imagem_para_png(conteudo)
        return [types.Part.from_bytes(data=png, mime_type="image/png") for png in imagens], None, len(imagens)

    return [types.Part.from_bytes(data=conteudo, mime_type=MIMES_DIRETOS[extensao])], None, 1


def _codigo_erro(erro: Exception):
    """Obtém o código HTTP do erro, quando disponível."""
    codigo = getattr(erro, "code", None)
    if codigo is None:
        codigo = getattr(erro, "status_code", None)

    try:
        return int(codigo)
    except (TypeError, ValueError):
        return None


def _gerar_com_tentativas(client, modelo, contents):
    """Tenta novamente em erros temporários de disponibilidade."""
    max_tentativas = 4
    ultimo_erro = None

    for tentativa in range(max_tentativas):
        try:
            return client.models.generate_content(
                model=modelo,
                contents=contents,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json"
                ),
            )
        except Exception as erro:
            ultimo_erro = erro
            codigo = _codigo_erro(erro)

            # Só repetir erros temporários.
            if codigo not in (429, 500, 502, 503, 504):
                raise

            if tentativa < max_tentativas - 1:
                espera = 2**tentativa
                time.sleep(espera)

    raise ultimo_erro


CAMPOS_TEXTO = [
    "tipo_documento",
    "categoria",
    "resumo",
    "informacoes_principais",
    "insights",
    "recomendacoes",
    "palavras_chave",
    "alertas",
]
ERROS_TEMPORARIOS = (429, 500, 502, 503, 504)


def _uso_tokens(response) -> dict:
    meta = getattr(response, "usage_metadata", None)
    valor = lambda campo: int(getattr(meta, campo, 0) or 0) if meta is not None else 0
    return {
        "tokens_entrada": valor("prompt_token_count"),
        "tokens_saida": valor("candidates_token_count"),
        "tokens_raciocinio": valor("thoughts_token_count"),
    }


def _interpretar(response) -> dict:
    """Converte a resposta em análise. Lança ValueError se a resposta não serve."""
    resposta = getattr(response, "text", "") or ""
    if not resposta:
        raise ValueError("resposta vazia")
    try:
        analise = json.loads(resposta)
    except json.JSONDecodeError as erro:
        raise ValueError("JSON inválido") from erro
    if not isinstance(analise, dict):
        raise ValueError("JSON fora do formato")

    resultado = {campo: str(analise.get(campo) or "Não identificado no documento.") for campo in CAMPOS_TEXTO}
    try:
        confianca = float(analise.get("confianca", 0))
    except (TypeError, ValueError):
        confianca = 0.0
    resultado["confianca"] = max(0.0, min(1.0, confianca))
    return resultado


def _chamar_com_reserva(client, modelo, contents):
    """Chama o modelo; se ele estiver indisponível, tenta o GEMINI_FALLBACK_MODEL."""
    reserva = os.getenv("GEMINI_FALLBACK_MODEL", "").strip()
    candidatos = [modelo] + ([reserva] if reserva and reserva != modelo else [])
    ultimo_erro = None
    for candidato in candidatos:
        try:
            return candidato, _gerar_com_tentativas(client, candidato, contents)
        except Exception as erro:
            ultimo_erro = erro
            codigo = _codigo_erro(erro)
            logger.warning("[GEMINI] Erro no modelo %s | tipo=%s | codigo=%s | erro=%s",
                           candidato, type(erro).__name__, codigo, erro)
            if codigo not in ERROS_TEMPORARIOS:
                raise RuntimeError(f"Falha na análise com Gemini: {erro}") from erro
    raise RuntimeError(f"Nenhum modelo Gemini conseguiu processar o arquivo. Último erro: {ultimo_erro}") from ultimo_erro


def analisar_arquivo_gemini(
    conteudo: bytes,
    nome_arquivo: str,
    instrucao: str = "",
) -> tuple[dict, dict]:
    """Analisa o documento com o modelo adequado à complexidade dele.

    Devolve (análise, uso). O uso traz o nível escolhido, os modelos chamados e os tokens gastos.
    """
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("A variável GEMINI_API_KEY não está configurada.")

    extensao = Path(nome_arquivo or "").suffix.lower()
    if extensao not in EXTENSOES_SUPORTADAS:
        raise ValueError("Formato de arquivo não suportado para análise.")

    instrucao = (instrucao or "").strip()
    prompt = PROMPT_BASE
    if instrucao:
        prompt += f"\n\nINSTRUÇÃO PERSONALIZADA DO USUÁRIO:\n{instrucao}"
    else:
        prompt += "\n\nFaça uma análise geral e completa do documento."

    partes, texto, paginas_imagem = _conteudo_para_gemini(conteudo, nome_arquivo, extensao)
    contents = [prompt, *partes]

    nivel, motivos = model_router.avaliar_complexidade(
        conteudo, extensao, instrucao, texto=texto, paginas_imagem=paginas_imagem
    )
    modelos = model_router.cascata(nivel)
    minimo = model_router.confianca_minima()
    client = genai.Client(api_key=api_key)

    tentativas = []
    melhor = None  # (análise, modelo) com maior confiança até agora
    ultimo_erro = None

    for indice, modelo in enumerate(modelos):
        ultimo = indice == len(modelos) - 1
        try:
            modelo_usado, response = _chamar_com_reserva(client, modelo, contents)
        except RuntimeError as erro:
            # Modelo indisponível: sobe para o próximo nível, se houver.
            ultimo_erro = erro
            if ultimo:
                break
            continue

        tentativa = {"modelo": modelo_usado, **_uso_tokens(response)}
        tentativas.append(tentativa)

        try:
            analise = _interpretar(response)
        except ValueError as erro:
            tentativa["escalou_por"] = str(erro)
            logger.info("[GEMINI] %s devolveu resposta inválida (%s)%s", modelo_usado, erro,
                        "" if ultimo else "; tentando o nível acima")
            ultimo_erro = erro
            continue

        if melhor is None or analise["confianca"] > melhor[0]["confianca"]:
            melhor = (analise, modelo_usado)

        if analise["confianca"] >= minimo or ultimo:
            break
        tentativa["escalou_por"] = f"confiança {analise['confianca']:.2f} abaixo de {minimo:.2f}"
        logger.info("[GEMINI] %s com confiança %.2f; tentando o nível acima", modelo_usado, analise["confianca"])

    if melhor is None:
        raise RuntimeError(f"O Gemini não devolveu uma análise válida. Último erro: {ultimo_erro}") from (
            ultimo_erro if isinstance(ultimo_erro, Exception) else None
        )

    analise, modelo_final = melhor
    uso = {
        "nivel": nivel,
        "motivos": motivos,
        "modelo": modelo_final,
        "tentativas": tentativas,
        "escalou": len(tentativas) > 1,
        "tokens_entrada": sum(t["tokens_entrada"] for t in tentativas),
        "tokens_saida": sum(t["tokens_saida"] + t["tokens_raciocinio"] for t in tentativas),
        "custo_estimado_usd": model_router.custo_estimado(tentativas),
        "cache": False,
    }
    return analise, uso
