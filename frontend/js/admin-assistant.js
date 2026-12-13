// Assistente de dados do painel: gaveta lateral com perguntas sobre as métricas.
(function () {
    const API_BASE_URL = window.location.port === '5500' ? 'https://workflow-ai-lds3.onrender.com' : '';
    const token = sessionStorage.getItem('access_token');
    if (!token) return;

    const $ = (id) => document.getElementById(id);
    const panel = $('assistant');
    const body = $('assistantBody');
    const form = $('assistantForm');
    const input = $('assistantInput');
    const sendBtn = form.querySelector('.as-send');
    const askBtn = $('askBtn');

    const SUGESTOES = [
        'Resuma a última semana',
        'Qual a taxa de erro por tipo de arquivo?',
        'Compare este mês com o mês passado',
        'Quem não usou o sistema nos últimos 30 dias?',
        'Quanto a IA gastou em tokens por modelo?',
    ];
    const DIMENSOES = {
        tipo_arquivo: 'tipo de arquivo', usuario: 'usuário', status: 'status', modelo: 'modelo',
        nivel: 'complexidade', categoria: 'categoria', dia: 'dia', semana: 'semana', mes: 'mês',
        dia_semana: 'dia da semana', hora: 'hora',
    };

    let historico = [];
    let enviando = false;

    function escapeHTML(str) {
        return String(str ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
    }

    // ---------- Markdown mínimo e seguro (o texto é escapado antes) ----------
    function inline(text) {
        return escapeHTML(text)
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
    }

    function markdown(src) {
        const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
        const out = [];
        let i = 0;
        const isTable = (l) => /^\s*\|.*\|\s*$/.test(l);
        const isUl = (l) => /^\s*[-*•]\s+/.test(l);
        const isOl = (l) => /^\s*\d+[.)]\s+/.test(l);
        while (i < lines.length) {
            const line = lines[i];
            if (!line.trim()) { i++; continue; }
            if (isTable(line)) {
                const rows = [];
                while (i < lines.length && isTable(lines[i])) rows.push(lines[i++]);
                const cells = rows
                    .filter(r => !/^\s*\|[\s:|-]+\|\s*$/.test(r))
                    .map(r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
                if (!cells.length) continue;
                const [head, ...rest] = cells;
                const numeric = (c) => /^[-+]?[\d.,]+\s?(%|kb|mb|usd|\$)?$/i.test(c.replace(/\*\*/g, ''));
                out.push(`<div class="as-table"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
                    rest.map(r => `<tr>${r.map(c => `<td${numeric(c) ? ' class="num"' : ''}>${inline(c)}</td>`).join('')}</tr>`).join('')
                }</tbody></table></div>`);
                continue;
            }
            if (isUl(line) || isOl(line)) {
                const ordered = isOl(line);
                const items = [];
                while (i < lines.length && (ordered ? isOl(lines[i]) : isUl(lines[i]))) {
                    items.push(lines[i++].replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*•]\s+/, ''));
                }
                const tag = ordered ? 'ol' : 'ul';
                out.push(`<${tag}>${items.map(t => `<li>${inline(t)}</li>`).join('')}</${tag}>`);
                continue;
            }
            const para = [];
            while (i < lines.length && lines[i].trim() && !isTable(lines[i]) && !isUl(lines[i]) && !isOl(lines[i])) {
                para.push(lines[i++].replace(/^#+\s*/, ''));
            }
            out.push(`<p>${para.map(inline).join('<br>')}</p>`);
        }
        return out.join('');
    }

    // ---------- Fontes (consultas que a IA fez) ----------
    const dataCurta = (iso) => {
        const [y, m, d] = String(iso || '').split('-');
        return d && m ? `${d}/${m}` : '';
    };
    const periodo = (a, b) => (a && b ? (a === b ? dataCurta(a) : `${dataCurta(a)} a ${dataCurta(b)}`) : '');

    function rotuloConsulta(c) {
        const a = c.argumentos || {};
        switch (c.consulta) {
            case 'consultar_metricas': return `Métricas · ${periodo(a.data_inicio, a.data_fim)}`;
            case 'comparar_periodos': return `Comparação · ${periodo(a.periodo_a_inicio, a.periodo_a_fim)} × ${periodo(a.periodo_b_inicio, a.periodo_b_fim)}`;
            case 'detalhar_por': return `Por ${DIMENSOES[a.dimensao] || a.dimensao} · ${periodo(a.data_inicio, a.data_fim)}`;
            case 'atividade_dos_usuarios': return `Atividade dos usuários · ${periodo(a.data_inicio, a.data_fim)}`;
            default: return c.consulta;
        }
    }

    function fontes(consultas) {
        const ok = (consultas || []).filter(c => c.ok !== false);
        const chips = ok.length
            ? ok.map(c => `<span class="as-src"><span class="material-symbols-outlined">database</span>${escapeHTML(rotuloConsulta(c))}</span>`).join('')
            : '<span class="as-src"><span class="material-symbols-outlined">dashboard</span>Resumo dos últimos 30 dias</span>';
        return `<div class="as-sources" aria-label="Dados consultados">${chips}</div>`;
    }

    // ---------- Renderização ----------
    function renderVazio() {
        body.innerHTML = `
            <div class="as-empty">
                <span class="as-empty-mark"><span class="material-symbols-outlined">insights</span></span>
                <h3>Pergunte sobre o uso do sistema</h3>
                <p>Respostas calculadas com os mesmos dados dos gráficos: documentos, erros, usuários e uso da IA.</p>
                <div class="as-suggestions">
                    ${SUGESTOES.map(s => `<button type="button" class="as-suggestion" data-q="${escapeHTML(s)}">${escapeHTML(s)}</button>`).join('')}
                </div>
            </div>`;
    }

    function rolarParaFim() {
        body.scrollTop = body.scrollHeight;
    }

    function addPergunta(texto) {
        body.querySelector('.as-empty')?.remove();
        const el = document.createElement('div');
        el.className = 'as-msg as-user';
        el.innerHTML = `<p>${escapeHTML(texto)}</p>`;
        body.appendChild(el);
        rolarParaFim();
    }

    function addCarregando() {
        const el = document.createElement('div');
        el.className = 'as-msg as-ai as-loading';
        el.innerHTML = '<span class="as-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>Consultando os dados…</span>';
        body.appendChild(el);
        rolarParaFim();
        return el;
    }

    function preencherResposta(el, dados) {
        el.className = 'as-msg as-ai';
        el.innerHTML = `<div class="as-answer">${markdown(dados.resposta)}</div>${fontes(dados.consultas)}`;
    }

    function preencherErro(el, mensagem, pergunta) {
        el.className = 'as-msg as-ai as-error';
        el.innerHTML = `
            <div class="notice notice-error"><span class="material-symbols-outlined">error</span><span>${escapeHTML(mensagem)}</span></div>
            <button type="button" class="as-retry" data-q="${escapeHTML(pergunta)}"><span class="material-symbols-outlined">refresh</span>Tentar de novo</button>`;
    }

    // ---------- Envio ----------
    async function perguntar(texto) {
        const pergunta = texto.trim();
        if (!pergunta || enviando) return;
        if (pergunta.length < 2) return;
        enviando = true;
        sendBtn.disabled = true;
        input.value = '';
        autoSize();
        addPergunta(pergunta);
        const alvo = addCarregando();

        try {
            const res = await fetch(`${API_BASE_URL}/admin/assistant`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ pergunta: pergunta.slice(0, 1000), historico: historico.slice(-12) }),
            });
            if (res.status === 401 || res.status === 403) {
                sessionStorage.removeItem('access_token');
                window.location.href = '/entrar';
                return;
            }
            const dados = await res.json().catch(() => ({}));
            if (!res.ok) {
                const detalhe = Array.isArray(dados.detail) ? 'A pergunta não pôde ser enviada. Tente encurtá-la.' : dados.detail;
                throw new Error(detalhe || 'O assistente não conseguiu responder agora.');
            }
            preencherResposta(alvo, dados);
            historico.push({ papel: 'usuario', texto: pergunta }, { papel: 'ia', texto: String(dados.resposta || '').slice(0, 6000) });
        } catch (err) {
            const msg = err instanceof TypeError ? 'Não foi possível conectar à API.' : err.message;
            preencherErro(alvo, msg, pergunta);
        } finally {
            enviando = false;
            sendBtn.disabled = !input.value.trim();
            rolarParaFim();
            if (!panel.hidden) input.focus();
        }
    }

    function autoSize() {
        input.style.height = 'auto';
        // Escondido, o campo não tem medida: fica com a altura natural de uma linha.
        if (input.scrollHeight) input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
        sendBtn.disabled = enviando || !input.value.trim();
    }

    // ---------- Abrir e fechar ----------
    function abrir() {
        panel.hidden = false;
        document.body.classList.add('assistant-open');
        askBtn.setAttribute('aria-expanded', 'true');
        autoSize();
        requestAnimationFrame(() => input.focus());
    }
    function fechar() {
        panel.hidden = true;
        document.body.classList.remove('assistant-open');
        askBtn.setAttribute('aria-expanded', 'false');
        askBtn.focus();
    }

    askBtn.addEventListener('click', () => (panel.hidden ? abrir() : fechar()));
    $('assistantClose').addEventListener('click', fechar);
    $('assistantClear').addEventListener('click', () => {
        if (enviando) return;
        historico = [];
        renderVazio();
        input.focus();
    });
    body.addEventListener('click', (e) => {
        const b = e.target.closest('[data-q]');
        if (!b) return;
        if (enviando) return;
        if (b.classList.contains('as-retry')) {
            // Tira a pergunta e o erro; a pergunta é reenviada logo abaixo.
            const msg = b.closest('.as-msg');
            msg.previousElementSibling?.remove();
            msg.remove();
        }
        perguntar(b.dataset.q);
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); perguntar(input.value); });
    input.addEventListener('input', autoSize);
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); perguntar(input.value); }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !panel.hidden && !document.querySelector('.dialog-backdrop:not([hidden])')) fechar();
    });

    renderVazio();
    autoSize();
})();
