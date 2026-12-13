from datetime import datetime, timezone
from app.firebase_config import db
from app.schemas.user import UserCreate
from app.utils.security import hash_password, verify_password, create_access_token

class EmailDeUsuarioExcluido(ValueError):
    """O e-mail pertence a uma conta desativada (soft delete), que pode ser reativada."""


def usuario_ativo(user: dict | None) -> bool:
    """Contas sem o campo `ativo` (criadas antes da exclusão existir) contam como ativas."""
    return bool(user) and user.get("ativo", True) is not False


def create_user(user_data: UserCreate) -> dict:
    email = str(user_data.email).lower().strip()

    existing_users = db.collection("users").where("email", "==", email).limit(1).stream()
    existente = next(existing_users, None)
    if existente is not None:
        if not usuario_ativo(existente.to_dict()):
            raise EmailDeUsuarioExcluido(
                "Este e-mail é de um usuário excluído. Reative a conta na lista de usuários, em Excluídos."
            )
        raise ValueError("E-mail já cadastrado")

    user_ref = db.collection("users").document()
    user_data_firestore = {
        "id": user_ref.id,
        "nome": user_data.nome,
        "email": email,
        "senha": hash_password(user_data.senha),
        "tipo_usuario": user_data.tipo_usuario,
        "ativo": True,
        "data_criacao": datetime.now(timezone.utc)
    }
    user_ref.set(user_data_firestore)
    return user_data_firestore

# Hash usado quando o e-mail não existe, para que a resposta leve o mesmo
# tempo de uma senha errada e não revele quais e-mails estão cadastrados.
_HASH_FICTICIO = hash_password("senha-ficticia-para-tempo-constante")


def authenticate_user(email: str, senha: str):
    email = email.lower().strip()
    users = db.collection("users").where("email", "==", email).limit(1).stream()
    user_document = next(users, None)
    if user_document is None:
        verify_password(senha, _HASH_FICTICIO)
        return None
    user = user_document.to_dict()
    if not verify_password(senha, user["senha"]):
        return None
    return user

def login_user(email: str, senha: str) -> str:
    user = authenticate_user(email, senha)
    if not user:
        raise ValueError("E-mail ou senha inválidos")
    token = create_access_token({"sub": str(user["id"]), "email": user["email"]})
    return token

def get_user_by_id(user_id: str):
    user_ref = db.collection("users").document(str(user_id))
    user_document = user_ref.get()
    if not user_document.exists:
        return None
    return user_document.to_dict()