# DocFlow AI

## Plataforma Inteligente para Processamento e Análise de Documentos

O **DocFlow AI** é uma aplicação web desenvolvida com **FastAPI** para recepção, processamento e análise inteligente de documentos.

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
- Dashboard para acompanhamento dos documentos e resultados;
- Página de apresentação em `/` para os consultores, com o login em `/entrar`. Quem já está logado vai direto para o seu painel.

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
| `GEMINI_MODEL_SIMPLES` | Não | Modelo para documentos simples (ex.: um Flash-Lite). Sem ela, usa `GEMINI_MODEL` |
| `GEMINI_MODEL_PADRAO` | Não | Modelo para documentos de complexidade média. Sem ela, usa `GEMINI_MODEL` |
| `GEMINI_MODEL_AVANCADO` | Não | Modelo para documentos pesados (ex.: um Pro). Sem ela, usa `GEMINI_MODEL` |
| `GEMINI_CONFIANCA_MINIMA` | Não | Abaixo desta confiança (padrão `0.6`) a análise é refeita no nível acima |
| `GEMINI_PRECOS` | Não | Preços por 1 milhão de tokens, para estimar o custo. Ex.: `{"gemini-3.6-flash": {"entrada": 0.75, "saida": 4.5}}` |
| `CACHE_ANALISES` | Não | `1` (padrão) reaproveita análises de arquivos idênticos; `0` desliga |
| `CACHE_ESCOPO` | Não | `usuario` (padrão): cada um reaproveita só as próprias análises; `global`: entre usuários |
| `CACHE_DIAS` | Não | Validade do cache em dias (padrão `30`) |
| `GEMINI_MODEL_ASSISTENTE` | Não | Modelo do assistente do painel admin (padrão: o do nível padrão) |
| `ASSISTENTE_LIMITE_HORA` | Não | Perguntas por hora por administrador no assistente (padrão `30`) |

### Escolha automática do modelo

Antes de chamar a IA, o app estima a complexidade do documento só olhando o arquivo: tipo, tamanho, número de páginas, se o PDF é escaneado e se a instrução pede uma análise pesada (comparar, apontar riscos, calcular...). Com isso ele escolhe o nível **simples**, **padrão** ou **avançado** e usa o modelo configurado para esse nível.

Se a resposta vier inválida ou com confiança abaixo de `GEMINI_CONFIANCA_MINIMA`, a análise é refeita no nível acima. Cada análise registra o modelo, o nível e os tokens gastos, e o painel admin mostra o resumo dos últimos 7 dias.

### Exclusão de usuários

No painel admin, em **Usuários**, o administrador pode excluir uma conta. A exclusão é lógica (soft delete): o registro fica no Firestore com `ativo: false`, `data_exclusao` e `excluido_por`, e os documentos, análises e logs da pessoa continuam. A conta perde o acesso na hora (inclusive sessões abertas) e pode ser reativada na aba **Excluídos**. Ninguém pode excluir a própria conta nem o último administrador. Contas antigas, sem o campo `ativo`, contam como ativas.

### Assistente de dados do painel

No painel admin, o botão **Pergunte à IA** abre um chat sobre o uso do sistema ("qual a taxa de erro por tipo de arquivo?", "compare este mês com o passado"). A IA não acessa o banco: ela recebe um resumo das métricas dos últimos 30 dias e pode pedir só quatro consultas fixas, com parâmetros validados no backend (métricas de um período, comparação de dois períodos, detalhamento por uma dimensão e atividade dos usuários). Só chegam a ela números agregados e nomes de usuários, nunca e-mails, nomes de arquivos ou conteúdo dos documentos. Cada resposta mostra quais consultas foram usadas.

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
