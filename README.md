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
- Processamento de diferentes formatos de arquivos (PDF, imagens, TXT, CSV, YAML e planilhas Excel);
- Análise direta de documentos utilizando Google Gemini;
- Instrução personalizada opcional para orientar a análise;
- Pesquisa por nome do arquivo, palavras-chave, insights, resumo e tipo do documento;
- Limite de tentativas de login contra força bruta;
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

### Formatos aceitos

| Formato | Como é enviado ao Gemini |
| --- | --- |
| PDF, PNG, JPG, JPEG, WEBP | Arquivo original |
| BMP, GIF, TIFF | Convertido em PNG (TIFF com várias páginas vira várias imagens, até 10) |
| XLS, XLSX, XLSM | Convertido em texto CSV, uma seção por aba |
| TXT, CSV, YAML | Texto (até 60 mil caracteres) |

### Status dos documentos

`RECEBIDO` → `ANALISANDO` → `ANALISADO` ou `ERRO`. Status gravados pelo fluxo antigo de OCR são exibidos como o equivalente atual.

### Variáveis de ambiente

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `SECRET_KEY` | Sim | Chave de assinatura dos tokens JWT |
| `GEMINI_API_KEY` | Sim | Chave da API do Gemini |
| `FIREBASE_CREDENTIALS_JSON` ou `FIREBASE_CREDENTIALS_PATH` | Sim | Credenciais do Firebase |
| `GEMINI_MODEL` | Não | Modelo principal (padrão `gemini-3.6-flash`) |
| `GEMINI_FALLBACK_MODEL` | Não | Modelo usado se o principal estiver indisponível |
| `CORS_ORIGINS` | Não | Origens extras permitidas, separadas por vírgula |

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
