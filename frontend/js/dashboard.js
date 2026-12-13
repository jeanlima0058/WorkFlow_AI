(function () {
    'use strict';

    // =============================================
    // CONFIGURAÇÃO
    // =============================================
    // Servido pelo próprio FastAPI: usa a mesma origem (funciona local e no Render).
    // Aberto pelo Live Server (porta 5500): aponta para a API publicada.
    const API_BASE_URL = window.location.port === '5500' ? 'https://workflow-ai-lds3.onrender.com' : '';
    const MAX_BYTES = 10 * 1024 * 1024;
    const EXTENSOES = ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'bmp', 'tiff', 'tif', 'webp', 'txt', 'csv', 'xls', 'xlsx', 'xlsm', 'yaml', 'yml'];

    const token = sessionStorage.getItem('access_token');
    if (!token) {
        window.location.href = '/entrar';
        return;
    }

    // =============================================
    // UTILITÁRIOS
    // =============================================
    function escapeHTML(str) {
        if (str === null || str === undefined) return '';
        return String(str).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
    }

    function formatSize(bytes) {
        if (!bytes && bytes !== 0) return '';
        if (bytes < 1024) return `${bytes} B`;
        const units = ['KB', 'MB', 'GB'];
        let v = bytes / 1024, i = 0;
        while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
        return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${units[i]}`;
    }

    function extensionOf(name) {
        const m = /\.([a-z0-9]+)$/i.exec(name || '');
        return m ? m[1].toLowerCase() : '';
    }

    function iconFor(name) {
        const ext = extensionOf(name);
        if (ext === 'pdf') return 'picture_as_pdf';
        if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'tiff', 'tif', 'webp'].includes(ext)) return 'image';
        if (['xls', 'xlsx', 'xlsm', 'csv'].includes(ext)) return 'table_chart';
        if (['yaml', 'yml'].includes(ext)) return 'data_object';
        return 'description';
    }

    const STATUS = {
        ANALISADO: { cls: 'analisado', label: 'Analisado', icon: 'check_circle' },
        ANALISANDO: { cls: 'analisando', label: 'Analisando', icon: 'progress_activity' },
        RECEBIDO: { cls: 'recebido', label: 'Recebido', icon: 'schedule' },
        ERRO: { cls: 'erro', label: 'Erro', icon: 'error' },
    };
    const statusOf = s => STATUS[s] || STATUS.RECEBIDO;

    function isEmptyText(text) {
        const t = String(text || '').trim();
        return !t || /^(não identificad|nao identificad|nenhum|nenhuma|não há|não foram|n\/a)/i.test(t);
    }

    function splitKeywords(text) {
        if (isEmptyText(text)) return [];
        return String(text).split(/[,;\n]/).map(s => s.trim()).filter(Boolean).slice(0, 16);
    }

    function formatDateTime(value) {
        if (!value) return '';
        const d = new Date(value);
        return isNaN(d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    function logout() {
        sessionStorage.removeItem('access_token');
        sessionStorage.removeItem('user_data');
        window.location.href = '/entrar';
    }

    async function apiFetch(endpoint, options = {}) {
        const headers = { ...options.headers, Authorization: `Bearer ${token}` };
        if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';

        let response;
        try {
            response = await fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers });
        } catch (e) {
            const err = new Error('Não foi possível conectar ao servidor. Verifique sua internet e tente de novo.');
            err.status = 0;
            throw err;
        }

        if (response.status === 401) {
            logout();
            throw new Error('Sessão expirada. Faça login novamente.');
        }

        const isJson = (response.headers.get('content-type') || '').includes('application/json');
        const data = isJson ? await response.json() : await response.text();

        if (!response.ok) {
            const detail = Array.isArray(data.detail) ? data.detail.map(d => d.msg).join(' ') : data.detail;
            const err = new Error(detail || data.message || `Erro ${response.status}`);
            err.status = response.status;
            throw err;
        }
        return data;
    }

    // Envio com progresso real do upload (fetch não informa o progresso de envio).
    function uploadForAnalysis(file, instrucao, onUploadProgress, onUploaded) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', `${API_BASE_URL}/ai/analyze-upload`);
            xhr.setRequestHeader('Authorization', `Bearer ${token}`);
            xhr.responseType = 'json';

            xhr.upload.onprogress = e => { if (e.lengthComputable) onUploadProgress(e.loaded / e.total); };
            xhr.upload.onload = () => onUploaded();

            xhr.onload = () => {
                if (xhr.status === 401) { logout(); return; }
                const data = xhr.response || {};
                if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
                const detail = Array.isArray(data.detail) ? data.detail.map(d => d.msg).join(' ') : data.detail;
                const err = new Error(detail || `Erro ${xhr.status} ao analisar o documento.`);
                err.status = xhr.status;
                reject(err);
            };
            xhr.onerror = () => {
                const err = new Error('A conexão caiu durante o envio. Verifique sua internet e tente de novo.');
                err.status = 0;
                reject(err);
            };

            const form = new FormData();
            form.append('arquivo', file);
            if (instrucao) form.append('instrucao', instrucao);
            xhr.send(form);
        });
    }

    // =============================================
    // ELEMENTOS
    // =============================================
    const $ = id => document.getElementById(id);
    const app = $('app');
    const conversations = $('conversations');
    const searchInput = $('searchInput');
    const thread = $('thread');
    const welcome = $('welcome');
    const welcomeTitle = $('welcomeTitle');
    const messages = $('messages');
    const composer = $('composer');
    const attachmentsEl = $('attachments');
    const instructionInput = $('instructionInput');
    const sendBtn = $('sendBtn');
    const fileInput = $('fileInput');
    const composerHint = $('composerHint');
    const dropOverlay = $('dropOverlay');
    const chatTitle = $('chatTitle');
    const userBtn = $('userBtn');
    const userMenu = $('userMenu');
    const scrim = $('scrim');

    const DEFAULT_HINT = composerHint.textContent;

    let pending = [];          // arquivos anexados ao compositor
    let documents = [];        // histórico do usuário
    let activeDocId = null;    // conversa aberta
    let busy = false;          // análise em andamento
    let searchTimer = null;
    let searchSeq = 0;

    // =============================================
    // USUÁRIO
    // =============================================
    function renderUser(user) {
        if (!user) return;
        const nome = user.nome || user.email || 'Usuário';
        $('userName').textContent = nome;
        $('userEmail').textContent = user.email || '';
        $('userAvatar').textContent = nome.trim().charAt(0).toUpperCase();
        const primeiroNome = nome.split(' ')[0];
        welcomeTitle.textContent = `Olá, ${primeiroNome}. O que vamos analisar hoje?`;
        const isAdmin = String(user.tipo_usuario || '').toLowerCase() === 'admin';
        $('adminLink').hidden = !isAdmin;
        $('adminMenuLink').hidden = !isAdmin;
        $('userMenuInfo').innerHTML = `
            <b>${escapeHTML(nome)}</b>
            <span>${escapeHTML(user.email || '')}</span>
            <span>${String(user.tipo_usuario || '').toLowerCase() === 'admin' ? 'Administrador' : 'Usuário'}${user.data_criacao ? ' · desde ' + new Date(user.data_criacao).toLocaleDateString('pt-BR') : ''}</span>`;
    }

    async function loadUser() {
        try { renderUser(JSON.parse(sessionStorage.getItem('user_data') || 'null')); } catch (e) { /* ignora */ }
        try {
            const me = await apiFetch('/auth/me');
            sessionStorage.setItem('user_data', JSON.stringify(me));
            renderUser(me);
        } catch (e) { /* mantém dados locais */ }
    }

    function toggleUserMenu(open) {
        const show = open ?? userMenu.hidden;
        userMenu.hidden = !show;
        userBtn.setAttribute('aria-expanded', String(show));
    }

    userBtn.addEventListener('click', e => { e.stopPropagation(); toggleUserMenu(); });
    document.addEventListener('click', e => { if (!userMenu.hidden && !userMenu.contains(e.target)) toggleUserMenu(false); });
    $('logoutBtn').addEventListener('click', logout);

    // =============================================
    // HISTÓRICO (barra lateral)
    // =============================================
    function dateGroup(value) {
        const d = new Date(value);
        if (isNaN(d)) return 'Mais antigos';
        const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
        const diffDays = Math.floor((startOfToday - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
        if (diffDays <= 0) return 'Hoje';
        if (diffDays === 1) return 'Ontem';
        if (diffDays < 7) return 'Últimos 7 dias';
        if (diffDays < 30) return 'Últimos 30 dias';
        return 'Mais antigos';
    }

    function convItemHTML(doc, extra = '') {
        const st = statusOf(doc.status);
        const hora = doc.data_upload ? new Date(doc.data_upload).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
        return `
            <div class="conv-wrap" data-id="${escapeHTML(doc.id)}">
                <button type="button" class="conv${doc.id === activeDocId ? ' active' : ''}" data-open="${escapeHTML(doc.id)}">
                    <span class="material-symbols-outlined conv-icon">${iconFor(doc.nome_arquivo)}</span>
                    <span class="conv-text">
                        <span class="conv-name">${escapeHTML(doc.nome_arquivo || 'Sem nome')}</span>
                        <span class="conv-meta"><span class="conv-dot ${st.cls}" title="${st.label}"></span>${st.label}${hora ? ' · ' + hora : ''}</span>
                        ${extra}
                    </span>
                </button>
                <button type="button" class="icon-btn conv-delete" data-delete="${escapeHTML(doc.id)}" aria-label="Excluir ${escapeHTML(doc.nome_arquivo || 'documento')}">
                    <span class="material-symbols-outlined">delete</span>
                </button>
            </div>`;
    }

    function renderHistory() {
        if (searchInput.value.trim().length >= 2) return; // a busca está na tela
        if (!documents.length) {
            conversations.innerHTML = `<div class="empty"><span class="material-symbols-outlined">forum</span>Suas análises aparecem aqui.</div>`;
            return;
        }
        const groups = new Map();
        documents.forEach(doc => {
            const g = dateGroup(doc.data_upload);
            if (!groups.has(g)) groups.set(g, []);
            groups.get(g).push(doc);
        });
        let html = '';
        groups.forEach((docs, title) => {
            html += `<div class="conv-group"><div class="conv-group-title">${title}</div>${docs.map(d => convItemHTML(d)).join('')}</div>`;
        });
        conversations.innerHTML = html;
    }

    async function loadHistory(showSkeleton = false) {
        if (showSkeleton) conversations.innerHTML = '<div class="conv-skeleton"></div>'.repeat(5);
        try {
            documents = await apiFetch('/documents/');
            renderHistory();
        } catch (error) {
            if (searchInput.value.trim().length < 2) {
                conversations.innerHTML = `<div class="empty"><span class="material-symbols-outlined">cloud_off</span>Não foi possível carregar o histórico.<button class="btn btn-ghost" type="button" id="retryHistory">Tentar de novo</button></div>`;
                $('retryHistory').addEventListener('click', () => loadHistory(true));
            }
        }
    }

    // ---------- Pesquisa ----------
    function highlight(text, term) {
        const safe = escapeHTML(text);
        const pattern = escapeHTML(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return safe.replace(new RegExp(`(${pattern})`, 'gi'), '<mark>$1</mark>');
    }

    const MATCH_LABELS = { nome: 'no nome do arquivo', palavra_chave: 'nas palavras-chave', insight: 'nos insights', resumo: 'no resumo', tipo: 'no tipo do documento' };

    async function runSearch(term) {
        const seq = ++searchSeq;
        conversations.innerHTML = '<div class="conv-skeleton"></div>'.repeat(3);
        try {
            const results = await apiFetch(`/documents/search?q=${encodeURIComponent(term)}`);
            if (seq !== searchSeq) return;
            if (!results.length) {
                conversations.innerHTML = `<div class="empty"><span class="material-symbols-outlined">search_off</span>Nada encontrado para “${escapeHTML(term)}”.</div>`;
                return;
            }
            conversations.innerHTML = `<div class="conv-group"><div class="conv-group-title">${results.length} resultado${results.length > 1 ? 's' : ''}</div>` +
                results.map(doc => {
                    const where = MATCH_LABELS[doc.match_type] || '';
                    const snippet = doc.insight_snippet
                        ? `<span class="conv-snippet">…${highlight(doc.insight_snippet, term)}…</span>`
                        : (where ? `<span class="conv-snippet">Encontrado ${where}</span>` : '');
                    return convItemHTML(doc, snippet);
                }).join('') + '</div>';
        } catch (error) {
            if (seq !== searchSeq) return;
            conversations.innerHTML = `<div class="empty"><span class="material-symbols-outlined">error</span>${escapeHTML(error.message)}</div>`;
        }
    }

    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        const term = searchInput.value.trim();
        if (term.length < 2) { searchSeq++; renderHistory(); return; }
        searchTimer = setTimeout(() => runSearch(term), 300);
    });
    searchInput.addEventListener('keydown', e => {
        if (e.key === 'Escape') { searchInput.value = ''; searchSeq++; renderHistory(); }
    });

    // ---------- Abrir / excluir ----------
    conversations.addEventListener('click', e => {
        const del = e.target.closest('[data-delete]');
        if (del) {
            e.stopPropagation();
            askDelete(del.dataset.delete);
            return;
        }
        const confirmYes = e.target.closest('[data-confirm-yes]');
        if (confirmYes) { deleteDocument(confirmYes.dataset.confirmYes); return; }
        if (e.target.closest('[data-confirm-no]')) { renderHistoryOrSearch(); return; }
        const open = e.target.closest('[data-open]');
        if (open) openConversation(open.dataset.open);
    });

    function renderHistoryOrSearch() {
        const term = searchInput.value.trim();
        if (term.length >= 2) runSearch(term); else renderHistory();
    }

    function askDelete(id) {
        const wrap = conversations.querySelector(`.conv-wrap[data-id="${CSS.escape(id)}"]`);
        if (!wrap) return;
        wrap.innerHTML = `<div class="conv-confirm" role="alertdialog" aria-label="Confirmar exclusão">
            <span>Excluir esta análise?</span>
            <button type="button" class="no" data-confirm-no>Cancelar</button>
            <button type="button" class="yes" data-confirm-yes="${escapeHTML(id)}">Excluir</button>
        </div>`;
        wrap.querySelector('.no').focus();
    }

    async function deleteDocument(id) {
        try {
            await apiFetch(`/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
            documents = documents.filter(d => d.id !== id);
            if (activeDocId === id) newChat();
            renderHistoryOrSearch();
        } catch (error) {
            setHint(`Não foi possível excluir: ${error.message}`, true);
            renderHistoryOrSearch();
        }
    }

    // =============================================
    // CONVERSA
    // =============================================
    function showWelcome(show) {
        welcome.hidden = !show;
    }

    function setTitle(text) {
        chatTitle.textContent = text;
        document.title = `${text} · DocFlow AI`;
    }

    function newChat() {
        activeDocId = null;
        if (location.hash) history.replaceState(null, '', location.pathname);
        messages.innerHTML = '';
        showWelcome(true);
        setTitle('Nova análise');
        renderHistoryOrSearch();
        closeMenu();
        instructionInput.focus();
    }

    function scrollToBottom() {
        requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
    }

    function fileCardHTML(name, size) {
        return `<div class="file-card">
            <span class="ficon"><span class="material-symbols-outlined">${iconFor(name)}</span></span>
            <div><div class="fname">${escapeHTML(name)}</div><div class="fsize">${escapeHTML(formatSize(size))}${extensionOf(name) ? ' · ' + extensionOf(name).toUpperCase() : ''}</div></div>
        </div>`;
    }

    function addUserMessage(fileList, instrucao) {
        const el = document.createElement('div');
        el.className = 'msg-user';
        el.innerHTML = `<div class="msg-files">${fileList.map(f => fileCardHTML(f.name, f.size)).join('')}</div>` +
            (instrucao ? `<div class="bubble">${escapeHTML(instrucao)}</div>` : '');
        messages.appendChild(el);
        return el;
    }

    function addAiMessage(fileName) {
        const el = document.createElement('div');
        el.className = 'msg-ai';
        el.innerHTML = `
            <span class="brand-mark" aria-hidden="true"><span class="material-symbols-outlined">analytics</span></span>
            <div class="ai-body">
                ${fileName ? `<div class="ai-file"><span class="material-symbols-outlined">${iconFor(fileName)}</span>${escapeHTML(fileName)}</div>` : ''}
                <div class="ai-content"></div>
            </div>`;
        messages.appendChild(el);
        return el.querySelector('.ai-content');
    }

    // ---------- Progresso ----------
    function renderProgress(target) {
        target.innerHTML = `
            <div class="progress" role="status" aria-live="polite">
                <div class="step active" data-step="upload"><span class="step-dot"><span class="material-symbols-outlined">check</span></span>Enviando arquivo<span class="step-extra tabular" data-extra></span></div>
                <div class="step" data-step="analyze"><span class="step-dot"><span class="material-symbols-outlined">check</span></span>Lendo e analisando com IA<span class="step-extra tabular" data-extra></span></div>
                <div class="step" data-step="done"><span class="step-dot"><span class="material-symbols-outlined">check</span></span>Organizando o resultado</div>
            </div>`;
        const step = name => target.querySelector(`[data-step="${name}"]`);
        let timer = null;
        return {
            upload(fraction) { step('upload').querySelector('[data-extra]').textContent = `${Math.round(fraction * 100)}%`; },
            analyzing() {
                const up = step('upload'); up.classList.remove('active'); up.classList.add('done');
                up.querySelector('[data-extra]').textContent = '';
                const an = step('analyze'); an.classList.add('active');
                const started = Date.now();
                const extra = an.querySelector('[data-extra]');
                timer = setInterval(() => { extra.textContent = `${Math.floor((Date.now() - started) / 1000)}s`; }, 1000);
            },
            finishing() {
                clearInterval(timer);
                const an = step('analyze'); an.classList.remove('active'); an.classList.add('done');
                step('done').classList.add('active');
            },
            stop() { clearInterval(timer); },
        };
    }

    // ---------- Resultado ----------
    function confidenceLevel(c) {
        if (c >= 0.8) return { cls: 'alta', label: 'Confiança alta' };
        if (c >= 0.5) return { cls: 'media', label: 'Confiança média' };
        return { cls: 'baixa', label: 'Confiança baixa' };
    }

    function analysisAsText(data, fileName) {
        return [
            `Análise: ${fileName || ''}`,
            `Tipo: ${data.tipo_documento || ''}`,
            `Categoria: ${data.categoria || ''}`,
            `Confiança: ${Math.round((data.confianca || 0) * 100)}%`,
            '',
            `Resumo:\n${data.resumo || ''}`,
            `\nAlertas:\n${data.alertas || ''}`,
            `\nInformações principais:\n${data.informacoes_principais || ''}`,
            `\nInsights:\n${data.insights || ''}`,
            `\nRecomendações:\n${data.recomendacoes || ''}`,
            `\nPalavras-chave: ${data.palavras_chave || ''}`,
        ].join('\n');
    }

    function renderAnalysis(target, data, fileName) {
        const conf = Math.max(0, Math.min(1, Number(data.confianca) || 0));
        const level = confidenceLevel(conf);
        const keywords = splitKeywords(data.palavras_chave);
        const details = [
            { key: 'informacoes_principais', title: 'Informações principais', icon: 'info' },
            { key: 'insights', title: 'Insights', icon: 'lightbulb' },
            { key: 'recomendacoes', title: 'Recomendações', icon: 'task_alt' },
        ];

        target.innerHTML = `
            <article class="analysis">
                <header class="an-head">
                    <div>
                        <h2 class="an-type">${escapeHTML(isEmptyText(data.tipo_documento) ? 'Documento analisado' : data.tipo_documento)}</h2>
                        ${isEmptyText(data.categoria) ? '' : `<span class="an-category">${escapeHTML(data.categoria)}</span>`}
                    </div>
                    <div class="confidence ${level.cls}" title="Quanto a IA confia na própria leitura do documento">
                        <b>${Math.round(conf * 100)}%</b><small>${level.label}</small>
                    </div>
                </header>
                <p class="an-summary">${escapeHTML(data.resumo || 'A IA não gerou um resumo para este documento.')}</p>
                ${isEmptyText(data.alertas) ? '' : `
                <div class="an-alert" role="note">
                    <span class="material-symbols-outlined">warning</span>
                    <div><b>Pontos de atenção</b><p>${escapeHTML(data.alertas)}</p></div>
                </div>`}
                ${keywords.length ? `<div class="an-keywords" aria-label="Palavras-chave">${keywords.map(k => `<span class="chip">${escapeHTML(k)}</span>`).join('')}</div>` : ''}
                <div class="an-details">
                    ${details.map((d, i) => `
                        <details${i === 0 ? ' open' : ''}>
                            <summary><span class="material-symbols-outlined lead">${d.icon}</span>${d.title}<span class="material-symbols-outlined chev">expand_more</span></summary>
                            <div class="content">${escapeHTML(data[d.key] || 'Não identificado no documento.')}</div>
                        </details>`).join('')}
                </div>
                ${data.instrucao ? `<div class="an-instruction"><span class="material-symbols-outlined">tune</span><span>Instrução: ${escapeHTML(data.instrucao)}</span></div>` : ''}
                <footer class="an-foot">
                    <span>${escapeHTML(formatDateTime(data.data_processamento))}</span>
                    ${data.cache ? `<span class="an-model" title="Este arquivo já tinha sido analisado com a mesma instrução"><span class="material-symbols-outlined">cached</span>Resposta reaproveitada</span>`
                        : data.modelo ? `<span class="an-model" title="Modelo escolhido pela complexidade do documento"><span class="material-symbols-outlined">smart_toy</span>${escapeHTML(data.modelo)}</span>` : ''}
                    <span class="spacer"></span>
                    <button type="button" class="an-action" data-copy><span class="material-symbols-outlined">content_copy</span>Copiar</button>
                    <button type="button" class="an-action" data-download><span class="material-symbols-outlined">picture_as_pdf</span>Baixar PDF</button>
                </footer>
            </article>`;

        target.querySelector('[data-copy]').addEventListener('click', async e => {
            const btn = e.currentTarget;
            try {
                await navigator.clipboard.writeText(analysisAsText(data, fileName));
                btn.innerHTML = '<span class="material-symbols-outlined">check</span>Copiado';
            } catch (err) {
                btn.innerHTML = '<span class="material-symbols-outlined">error</span>Não foi possível copiar';
            }
            setTimeout(() => { btn.innerHTML = '<span class="material-symbols-outlined">content_copy</span>Copiar'; }, 1800);
        });
        target.querySelector('[data-download]').addEventListener('click', async e => {
            const btn = e.currentTarget;
            const original = btn.innerHTML;
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span>Gerando PDF…';
            let autor = '';
            try { autor = (JSON.parse(sessionStorage.getItem('user_data') || '{}').nome) || ''; } catch (err) { /* ignora */ }
            try {
                await window.DocflowReport.download(data, fileName, autor);
                btn.innerHTML = '<span class="material-symbols-outlined">check</span>PDF baixado';
            } catch (err) {
                btn.innerHTML = '<span class="material-symbols-outlined">error</span>Não foi possível gerar o PDF';
            }
            setTimeout(() => { btn.innerHTML = original; btn.disabled = false; }, 2200);
        });
    }

    function renderError(target, message, retry) {
        target.innerHTML = `
            <div class="ai-error">
                <div class="notice notice-error"><span class="material-symbols-outlined">error</span><span>${escapeHTML(message)}</span></div>
                ${retry ? '<button type="button" class="btn btn-ghost" data-retry><span class="material-symbols-outlined">refresh</span>Tentar de novo</button>' : ''}
            </div>`;
        if (retry) target.querySelector('[data-retry]').addEventListener('click', retry);
    }

    // ---------- Análise de um arquivo ----------
    async function analyzeFile(file, instrucao, target) {
        const progress = renderProgress(target);
        scrollToBottom();
        try {
            const result = await uploadForAnalysis(file, instrucao, f => progress.upload(f), () => progress.analyzing());
            progress.finishing();
            activeDocId = result.documento_id;
            history.replaceState(null, '', `#doc=${encodeURIComponent(result.documento_id)}`);
            renderAnalysis(target, result, file.name);
            return true;
        } catch (error) {
            progress.stop();
            renderError(target, error.message, () => {
                if (busy) return;
                busy = true;
                updateSend();
                analyzeFile(file, instrucao, target).finally(() => { busy = false; updateSend(); loadHistory(); });
            });
            return false;
        } finally {
            scrollToBottom();
        }
    }

    async function send() {
        const valid = pending.filter(p => !p.error).map(p => p.file);
        if (!valid.length || busy) return;

        const instrucao = instructionInput.value.trim();
        busy = true;
        pending = [];
        instructionInput.value = '';
        autosize();
        renderAttachments();
        setHint(DEFAULT_HINT);

        if (activeDocId) messages.innerHTML = ''; // uma conversa aberta do histórico dá lugar à nova
        showWelcome(false);
        setTitle(valid.length === 1 ? valid[0].name : `${valid.length} arquivos`);
        addUserMessage(valid, instrucao);

        for (const file of valid) {
            const target = addAiMessage(valid.length > 1 ? file.name : '');
            await analyzeFile(file, instrucao, target);
        }
        busy = false;
        updateSend();
        await loadHistory();
        renderHistoryOrSearch();
    }

    // ---------- Abrir conversa do histórico ----------
    async function openConversation(id) {
        const doc = documents.find(d => d.id === id) || {};
        activeDocId = id;
        history.replaceState(null, '', `#doc=${encodeURIComponent(id)}`);
        closeMenu();
        renderHistoryOrSearch();
        showWelcome(false);
        messages.innerHTML = '';
        setTitle(doc.nome_arquivo || 'Análise');

        const userMsg = addUserMessage([{ name: doc.nome_arquivo || 'Documento', size: doc.tamanho }], '');
        const target = addAiMessage('');
        target.innerHTML = `<div class="progress"><div class="step active"><span class="step-dot"></span>Carregando análise</div></div>`;

        try {
            const result = await apiFetch(`/ai/result/${encodeURIComponent(id)}`);
            if (activeDocId !== id) return;
            if (result.instrucao) userMsg.insertAdjacentHTML('beforeend', `<div class="bubble">${escapeHTML(result.instrucao)}</div>`);
            renderAnalysis(target, result, doc.nome_arquivo);
        } catch (error) {
            if (activeDocId !== id) return;
            if (error.status === 404) {
                const msg = doc.status === 'ERRO'
                    ? 'A análise deste documento falhou. Envie o arquivo de novo para tentar outra vez.'
                    : 'Este documento ainda não tem uma análise.';
                renderError(target, msg, null);
            } else {
                renderError(target, error.message, () => openConversation(id));
            }
        }
        thread.scrollTop = 0;
    }

    // =============================================
    // COMPOSITOR
    // =============================================
    function validateFile(file) {
        if (!EXTENSOES.includes(extensionOf(file.name))) return 'Formato não suportado';
        if (file.size === 0) return 'Arquivo vazio';
        if (file.size > MAX_BYTES) return 'Maior que 10 MB';
        return null;
    }

    function addFiles(list) {
        let added = 0;
        Array.from(list).forEach(file => {
            if (pending.some(p => p.file.name === file.name && p.file.size === file.size)) return;
            pending.push({ file, error: validateFile(file) });
            added++;
        });
        if (added) renderAttachments();
        const invalid = pending.filter(p => p.error).length;
        setHint(invalid ? `${invalid} arquivo(s) não podem ser analisados e serão ignorados.` : DEFAULT_HINT, invalid > 0);
        instructionInput.focus();
    }

    function renderAttachments() {
        attachmentsEl.hidden = pending.length === 0;
        attachmentsEl.innerHTML = pending.map((p, i) => `
            <div class="attachment${p.error ? ' invalid' : ''}">
                <span class="material-symbols-outlined">${p.error ? 'block' : iconFor(p.file.name)}</span>
                <span class="aname">${escapeHTML(p.file.name)}</span>
                <span class="asize">${escapeHTML(p.error || formatSize(p.file.size))}</span>
                <button type="button" class="icon-btn remove" data-remove="${i}" aria-label="Remover ${escapeHTML(p.file.name)}">
                    <span class="material-symbols-outlined">close</span>
                </button>
            </div>`).join('');
        updateSend();
    }

    function updateSend() {
        sendBtn.disabled = busy || !pending.some(p => !p.error);
        sendBtn.setAttribute('aria-label', busy ? 'Aguarde a análise terminar' : 'Enviar para análise');
    }

    function setHint(text, isError = false) {
        composerHint.textContent = text;
        composerHint.classList.toggle('error', isError);
    }

    function autosize() {
        instructionInput.style.height = 'auto';
        instructionInput.style.height = `${Math.min(instructionInput.scrollHeight, 168)}px`;
    }

    attachmentsEl.addEventListener('click', e => {
        const btn = e.target.closest('[data-remove]');
        if (!btn) return;
        pending.splice(Number(btn.dataset.remove), 1);
        renderAttachments();
        if (!pending.some(p => p.error)) setHint(DEFAULT_HINT);
    });

    $('attachBtn').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });
    instructionInput.addEventListener('input', autosize);
    instructionInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            if (!pending.length) { fileInput.click(); return; }
            send();
        }
    });
    instructionInput.addEventListener('paste', e => {
        const files = e.clipboardData && e.clipboardData.files;
        if (files && files.length) { e.preventDefault(); addFiles(files); }
    });
    composer.addEventListener('submit', e => { e.preventDefault(); send(); });

    $('suggestions').addEventListener('click', e => {
        const btn = e.target.closest('.suggestion');
        if (!btn) return;
        document.querySelectorAll('.suggestion').forEach(s => s.classList.toggle('selected', s === btn));
        instructionInput.value = btn.dataset.text;
        autosize();
        if (!pending.length) fileInput.click(); else instructionInput.focus();
    });

    // ---------- Arrastar e soltar ----------
    let dragDepth = 0;
    const hasFiles = e => Array.from(e.dataTransfer?.types || []).includes('Files');
    document.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; dropOverlay.hidden = false; });
    document.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
    document.addEventListener('dragleave', e => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropOverlay.hidden = true; });
    document.addEventListener('drop', e => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth = 0;
        dropOverlay.hidden = true;
        addFiles(e.dataTransfer.files);
    });

    // =============================================
    // MENU (celular) E ATALHOS
    // =============================================
    function openMenu() { app.classList.add('menu-open'); scrim.hidden = false; searchInput.focus(); }
    function closeMenu() { app.classList.remove('menu-open'); scrim.hidden = true; }

    $('menuBtn').addEventListener('click', openMenu);
    $('sidebarClose').addEventListener('click', closeMenu);
    scrim.addEventListener('click', closeMenu);
    $('newChatBtn').addEventListener('click', newChat);
    $('topNewChatBtn').addEventListener('click', newChat);

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') { closeMenu(); toggleUserMenu(false); }
    });

    // =============================================
    // INÍCIO
    // =============================================
    // Texto de exemplo curto em telas estreitas, para caber em uma linha.
    const narrow = window.matchMedia('(max-width: 560px)');
    const setPlaceholder = () => {
        instructionInput.placeholder = narrow.matches ? 'Instrução opcional…' : 'Anexe um arquivo e, se quiser, escreva uma instrução…';
    };
    narrow.addEventListener('change', setPlaceholder);
    setPlaceholder();

    loadUser();
    loadHistory(true).then(() => {
        const match = /^#doc=(.+)$/.exec(location.hash);
        if (match) openConversation(decodeURIComponent(match[1]));
    });
    updateSend();
    instructionInput.focus();
})();
