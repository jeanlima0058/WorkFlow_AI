from typing import Literal

from pydantic import BaseModel, Field


class MensagemAssistente(BaseModel):
    papel: Literal["usuario", "ia"]
    texto: str = Field(min_length=1, max_length=6000)


class PerguntaAssistente(BaseModel):
    pergunta: str = Field(min_length=2, max_length=1000)
    # Conversa anterior, para perguntas de acompanhamento ("e no mês passado?").
    historico: list[MensagemAssistente] = Field(default_factory=list, max_length=12)
