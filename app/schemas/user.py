from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, ConfigDict, Field


class UserRegister(BaseModel):
    """Cadastro público: não permite escolher o tipo de usuário."""

    nome: str = Field(min_length=1, max_length=120)
    email: EmailStr
    senha: str = Field(min_length=8, max_length=128)


class UserCreate(UserRegister):
    """Cadastro feito por um administrador, que pode definir o tipo."""

    tipo_usuario: Literal["usuario", "admin"] = "usuario"


class UserResponse(BaseModel):
    id: str
    nome: str
    email: EmailStr
    tipo_usuario: str
    data_criacao: datetime
    ativo: bool = True
    data_exclusao: datetime | None = None
    excluido_por: str | None = None  # nome de quem excluiu

    model_config = ConfigDict(
        from_attributes=True
    )
