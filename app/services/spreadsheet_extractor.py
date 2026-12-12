import io

import pandas as pd


def planilha_para_texto(conteudo: bytes, nome_arquivo: str) -> str:
    """Converte uma planilha Excel (.xls, .xlsx, .xlsm) em texto CSV, uma seção por aba."""
    try:
        planilhas = pd.read_excel(io.BytesIO(conteudo), sheet_name=None)
    except Exception as erro:
        raise ValueError("Não foi possível ler a planilha. Verifique se o arquivo não está corrompido.") from erro

    partes = [f"ARQUIVO EXCEL: {nome_arquivo}", f"TOTAL DE ABAS: {len(planilhas)}"]
    for nome_aba, dataframe in planilhas.items():
        dataframe = dataframe.dropna(how="all").dropna(axis=1, how="all")
        partes.append(f"\n--- ABA: {nome_aba} ({len(dataframe)} linhas) ---")
        partes.append(dataframe.to_csv(index=False))

    return "\n".join(partes)
