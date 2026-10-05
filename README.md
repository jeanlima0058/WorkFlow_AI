# WorkFlow AI

## Plataforma Inteligente para Processamento e Análise de Documentos

O **WorkFlow AI** é uma aplicação web desenvolvida com **FastAPI** para recepção, processamento e análise inteligente de documentos.

O sistema permite que usuários realizem login, enviem documentos e obtenham uma análise estruturada utilizando Inteligência Artificial. Os registros dos usuários, documentos, resultados das análises e logs são armazenados no **Firebase Firestore**.

A aplicação foi desenvolvida para funcionar em ambiente web e está preparada para implantação no **Render**.

---

# Funcionalidades

Atualmente, o sistema possui:

- Cadastro e autenticação de usuários;
- Login e controle de acesso;
- Upload de documentos;
- Validação dos arquivos enviados;
- Limite de upload de 10 MB;
- Registro dos documentos no Firebase Firestore;
- Listagem de documentos por usuário;
- Consulta de documentos;
- Exclusão de documentos;
- Processamento de diferentes formatos de arquivos;
- Análise direta de documentos utilizando Google Gemini;
- Geração de análise estruturada;
- Armazenamento dos resultados da análise no Firestore;
- Consulta dos resultados das análises;
- Registro de logs das operações;
- Área administrativa;
- Dashboard para acompanhamento dos documentos e resultados.

---

# Inteligência Artificial

O sistema utiliza a **API do Google Gemini** para realizar a análise dos documentos.

O arquivo é enviado diretamente para o serviço de IA durante a requisição, sem a necessidade de armazenar permanentemente o arquivo original.

A análise produz informações estruturadas como:

- Tipo do documento;
- Categoria;
- Resumo;
- Informações principais;
- Insights;
- Recomendações;
- Palavras-chave;
- Alertas;
- Nível de confiança da análise.

O resultado é armazenado no Firebase Firestore para posterior consulta.

### Fluxo da análise

```text
Usuário
   │
   ▼
Upload do documento
   │
   ▼
Validação do arquivo
   │
   ▼
Registro no Firestore
   │
   ▼
Envio direto ao Gemini
   │
   ▼
Análise do conteúdo
   │
   ▼
Resultado estruturado
   │
   ▼
Armazenamento no Firestore
   │
   ▼
Exibição no Dashboard
