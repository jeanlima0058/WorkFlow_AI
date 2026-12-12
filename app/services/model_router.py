"""Escolhe o modelo do Gemini conforme a complexidade do documento.

A complexidade é estimada só olhando o arquivo (tipo, tamanho, páginas, se o PDF
tem texto) e a instrução do usuário, sem gastar nenhuma chamada de IA.

Níveis e variáveis de ambiente:
    simples  -> GEMINI_MODEL_SIMPLES   (ex.: um Flash-Lite, mais barato)
    padrao   -> GEMINI_MODEL_PADRAO    (ex.: um Flash)
    avancado -> GEMINI_MODEL_AVANCADO  (ex.: um Pro, mais caro)

Qualquer nível sem variável usa GEMINI_MODEL (e, sem ela, o modelo padrão do app).
Ou seja: sem configurar nada, tudo continua usando um único modelo, como antes.

Cascata: se o modelo escolhido devolver uma resposta ruim (JSON inválido ou
confiança abaixo de GEMINI_CONFIANCA_MINIMA), a análise é refeita no nível acima.
"""
import io
import json
import logging
import os
import re

logger = logging.getLogger(__name__)

MODELO_PADRAO_APP = "gemini-3.6-flash"
NIVEIS = ("simples", "padrao", "avancado")

# Palavras que indicam um pedido analítico mais pesado.
PALAVRAS_ANALITICAS = re.compile(
    r"compar|risco|cl[áa]usula|inconsist|discrep|auditor|calcul|projet|projeç|tend[êe]nci|"
    r"conformidade|fraude|irregular|correlaç|cruz|reconcili|concilia",
    re.IGNORECASE,
)


def _modelo_base() -> str:
    return os.getenv("GEMINI_MODEL", "").strip() or MODELO_PADRAO_APP


def modelo_do_nivel(nivel: str) -> str:
    variavel = {"simples": "GEMINI_MODEL_SIMPLES", "padrao": "GEMINI_MODEL_PADRAO", "avancado": "GEMINI_MODEL_AVANCADO"}[nivel]
    return os.getenv(variavel, "").strip() or _modelo_base()


def cascata(nivel: str) -> list[str]:
    """Modelos a tentar, do nível escolhido para cima, sem repetir modelo."""
    modelos = []
    for n in NIVEIS[NIVEIS.index(nivel):]:
        modelo = modelo_do_nivel(n)
        if modelo not in modelos:
            modelos.append(modelo)
    return modelos


def confianca_minima() -> float:
    try:
        return float(os.getenv("GEMINI_CONFIANCA_MINIMA", "0.6"))
    except ValueError:
        return 0.6


def _info_pdf(conteudo: bytes) -> tuple[int | None, bool | None]:
    """Número de páginas e se o PDF tem texto selecionável (ou é só imagem escaneada)."""
    try:
        from pypdf import PdfReader

        leitor = PdfReader(io.BytesIO(conteudo))
        paginas = len(leitor.pages)
        texto = ""
        for pagina in leitor.pages[:3]:
            texto += pagina.extract_text() or ""
            if len(texto.strip()) > 200:
                break
        return paginas, len(texto.strip()) > 200 or (paginas > 0 and len(texto.strip()) > 40 * min(paginas, 3))
    except Exception:
        # PDF protegido ou fora do padrão: sem informação, o roteador fica no nível padrão.
        return None, None


def avaliar_complexidade(conteudo: bytes, extensao: str, instrucao: str = "", texto: str | None = None,
                         paginas_imagem: int = 1) -> tuple[str, list[str]]:
    """Devolve o nível (simples, padrao, avancado) e os motivos da escolha."""
    pontos = 0
    motivos = []

    if texto is not None:
        # TXT, CSV, YAML e planilhas (já convertidas em texto).
        tamanho = len(texto)
        if tamanho <= 8_000:
            motivos.append(f"texto curto ({tamanho:,} caracteres)".replace(",", "."))
        elif tamanho <= 30_000:
            pontos += 1
            motivos.append(f"texto médio ({tamanho:,} caracteres)".replace(",", "."))
        else:
            pontos += 2
            motivos.append(f"texto longo ({tamanho:,} caracteres)".replace(",", "."))
        abas = texto.count("--- ABA:")
        if abas > 2:
            pontos += 1
            motivos.append(f"planilha com {abas} abas")
    elif extensao == ".pdf":
        paginas, tem_texto = _info_pdf(conteudo)
        if paginas is None:
            pontos += 1
            motivos.append("PDF sem leitura prévia")
        else:
            if paginas <= 3:
                motivos.append(f"PDF de {paginas} página(s)")
            elif paginas <= 15:
                pontos += 1
                motivos.append(f"PDF de {paginas} páginas")
            else:
                pontos += 2
                motivos.append(f"PDF longo ({paginas} páginas)")
            if not tem_texto:
                pontos += 1
                motivos.append("PDF escaneado (sem texto selecionável)")
    else:
        # Imagens: a IA precisa ler o conteúdo visual.
        pontos += 1
        motivos.append("imagem")
        if paginas_imagem > 3:
            pontos += 1
            motivos.append(f"imagem com {paginas_imagem} páginas")

    instrucao = (instrucao or "").strip()
    if instrucao and (len(instrucao) > 300 or PALAVRAS_ANALITICAS.search(instrucao)):
        pontos += 1
        motivos.append("instrução analítica")

    nivel = "simples" if pontos == 0 else "padrao" if pontos <= 2 else "avancado"
    return nivel, motivos


# ---------------- Custo estimado ----------------
def _tabela_precos() -> dict:
    """Preços por 1 milhão de tokens, em dólar, vindos de GEMINI_PRECOS.

    Exemplo: {"gemini-3.6-flash": {"entrada": 0.75, "saida": 4.5}}
    Sem a variável, o custo não é estimado (só os tokens são contados).
    """
    bruto = os.getenv("GEMINI_PRECOS", "").strip()
    if not bruto:
        return {}
    try:
        tabela = json.loads(bruto)
        return tabela if isinstance(tabela, dict) else {}
    except json.JSONDecodeError:
        logger.warning("GEMINI_PRECOS não é um JSON válido; custo não será estimado.")
        return {}


def custo_estimado(tentativas: list[dict]) -> float | None:
    """Soma o custo de todas as chamadas. None se faltar o preço de algum modelo usado."""
    precos = _tabela_precos()
    total = 0.0
    for t in tentativas:
        preco = precos.get(t["modelo"])
        if not preco:
            return None
        try:
            total += t["tokens_entrada"] / 1e6 * float(preco["entrada"])
            # Tokens de raciocínio são cobrados como saída.
            total += (t["tokens_saida"] + t["tokens_raciocinio"]) / 1e6 * float(preco["saida"])
        except (KeyError, TypeError, ValueError):
            return None
    return round(total, 6)
