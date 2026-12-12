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


def _conteudo_para_gemini(conteudo: bytes, nome_arquivo: str, extensao: str) -> list:
    """Prepara o arquivo no formato que o Gemini aceita."""
    if extensao in EXTENSOES_TEXTO or extensao in EXTENSOES_PLANILHA:
        if extensao in EXTENSOES_PLANILHA:
            texto = planilha_para_texto(conteudo, nome_arquivo)
        else:
            texto = _decodificar_texto(conteudo)
        if len(texto) > LIMITE_CARACTERES:
            texto = texto[:LIMITE_CARACTERES] + "\n\n[Conteúdo truncado pelo limite de análise.]"
        return [f"CONTEÚDO DO DOCUMENTO ({nome_arquivo}):\n\n{texto}"]

    if extensao in EXTENSOES_IMAGEM_CONVERTIDA:
        return [
            types.Part.from_bytes(data=png, mime_type="image/png")
            for png in _imagem_para_png(conteudo)
        ]

    return [types.Part.from_bytes(data=conteudo, mime_type=MIMES_DIRETOS[extensao])]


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


def analisar_arquivo_gemini(
    conteudo: bytes,
    nome_arquivo: str,
    instrucao: str = "",
) -> dict:
    """Envia o documento diretamente ao Gemini e devolve a análise estruturada."""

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

    contents = [prompt, *_conteudo_para_gemini(conteudo, nome_arquivo, extensao)]

    client = genai.Client(api_key=api_key)

    modelo_principal = os.getenv(
        "GEMINI_MODEL",
        "gemini-3.6-flash",
    ).strip()

    modelo_alternativo = os.getenv(
        "GEMINI_FALLBACK_MODEL",
        "",
    ).strip()

    modelos = [modelo_principal]

    if modelo_alternativo and modelo_alternativo != modelo_principal:
        modelos.append(modelo_alternativo)

    ultimo_erro = None
    response = None

    for modelo in modelos:
        try:
            response = _gerar_com_tentativas(
                client,
                modelo,
                contents,
            )

            if response is not None:
                break

        except Exception as erro:
            ultimo_erro = erro

            print(
                f"[GEMINI] Erro no modelo {modelo} | "
                f"tipo={type(erro).__name__} | "
                f"codigo={_codigo_erro(erro)} | "
                f"erro={erro}",
                flush=True,
            )

            codigo = _codigo_erro(erro)

            if codigo not in (429, 500, 502, 503, 504):
                raise RuntimeError(f"Falha na análise com Gemini: {erro}") from erro

    if response is None:
        detalhes = str(ultimo_erro) if ultimo_erro else "erro desconhecido"
        raise RuntimeError(
            f"Nenhum modelo Gemini conseguiu processar o arquivo. "
            f"Último erro: {detalhes}"
        ) from ultimo_erro

    resposta = getattr(response, "text", "") or ""
    if not resposta:
        raise RuntimeError("O Gemini não retornou conteúdo para análise.")

    try:
        analise = json.loads(resposta)
    except json.JSONDecodeError as erro:
        raise RuntimeError(
            "O Gemini retornou uma resposta que não é um JSON válido."
        ) from erro

    campos_texto = [
        "tipo_documento",
        "categoria",
        "resumo",
        "informacoes_principais",
        "insights",
        "recomendacoes",
        "palavras_chave",
        "alertas",
    ]

    resultado = {
        campo: str(analise.get(campo) or "Não identificado no documento.")
        for campo in campos_texto
    }

    try:
        confianca = float(analise.get("confianca", 0))
    except (TypeError, ValueError):
        confianca = 0.0

    resultado["confianca"] = max(
        0.0,
        min(1.0, confianca),
    )

    return resultado
