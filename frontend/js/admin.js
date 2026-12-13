(function () {
    // Servido pelo próprio FastAPI: usa a mesma origem (funciona local e no Render).
    // Aberto pelo Live Server (porta 5500): aponta para a API publicada.
    const API_BASE_URL = window.location.port === '5500' ? 'https://workflow-ai-lds3.onrender.com' : '';

    const token = sessionStorage.getItem('access_token');
    if (!token) {
        window.location.href = '/entrar';
        return;
    }

    // =============================================
    // UTILITÁRIOS
    // =============================================
    const $ = (id) => document.getElementById(id);

    function escapeHTML(str) {
        if (str === null || str === undefined) return '';
        return String(str).replace(/[&<>'"]/g,
            tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
        );
    }

    const fmtNum = (n) => Number(n || 0).toLocaleString('pt-BR');
    const fmtPct = (v) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 && v % 1 ? 1 : 0 })}%`;

    function parseDay(iso) {
        // "2026-12-12" -> data local, sem deslocamento de fuso.
        const [y, m, d] = iso.split('-').map(Number);
        return new Date(y, m - 1, d);
    }
    const sameDay = (a, b) => a.toDateString() === b.toDateString();

    function dayLabel(date, { long = false } = {}) {
        const hoje = new Date();
        const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
        if (sameDay(date, hoje)) return 'Hoje';
        if (sameDay(date, ontem)) return 'Ontem';
        if (long) return date.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
        return date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    }

    function relativeTime(iso) {
        if (!iso) return '';
        const date = new Date(iso);
        const diff = (Date.now() - date.getTime()) / 1000;
        if (diff < 60) return 'agora';
        if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
        if (diff < 86400 && sameDay(date, new Date())) return `há ${Math.floor(diff / 3600)} h`;
        return date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    }

    async function apiFetch(endpoint, options = {}) {
        const url = `${API_BASE_URL}${endpoint}`;
        const headers = { ...options.headers };
        headers['Authorization'] = `Bearer ${token}`;
        if (!(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';

        let response;
        try {
            response = await fetch(url, { ...options, headers });
        } catch (error) {
            const connError = new Error('Não foi possível conectar à API.');
            connError.status = 0;
            throw connError;
        }
        if (response.status === 401 || response.status === 403) {
            sessionStorage.removeItem('access_token');
            sessionStorage.removeItem('user_data');
            window.location.href = '/entrar';
            throw new Error('Acesso negado.');
        }
        const contentType = response.headers.get('content-type') || '';
        const data = contentType.includes('application/json') ? await response.json() : await response.text();
        if (!response.ok) {
            const detail = Array.isArray(data.detail) ? data.detail.map(d => d.msg).join(' ') : data.detail;
            const error = new Error(detail || data.message || `Erro ${response.status}`);
            error.status = response.status;
            throw error;
        }
        return data;
    }

    const errorBlock = (msg) => `<div class="notice notice-error"><span class="material-symbols-outlined">error</span><span>${escapeHTML(msg)}</span></div>`;
    const emptyBlock = (icon, msg) => `<div class="empty"><span class="material-symbols-outlined">${icon}</span><p>${escapeHTML(msg)}</p></div>`;
    const loadingBlock = (msg) => `<div class="empty"><span class="spinner"></span><p>${escapeHTML(msg)}</p></div>`;

    // =============================================
    // TOOLTIP (hover e foco do teclado)
    // =============================================
    const tooltip = $('tooltip');
    function showTip(el) {
        tooltip.innerHTML = el.dataset.tip;
        tooltip.hidden = false;
        const r = el.getBoundingClientRect();
        const x = Math.min(Math.max(r.left + r.width / 2, 130), window.innerWidth - 130);
        tooltip.style.left = `${x}px`;
        tooltip.style.top = `${Math.max(r.top, 60)}px`;
    }
    const hideTip = () => { tooltip.hidden = true; };
    document.addEventListener('mouseover', (e) => { const t = e.target.closest('[data-tip]'); if (t) showTip(t); });
    document.addEventListener('mouseout', (e) => { if (e.target.closest('[data-tip]')) hideTip(); });
    document.addEventListener('focusin', (e) => { const t = e.target.closest('[data-tip]'); if (t) showTip(t); else hideTip(); });
    document.addEventListener('focusout', hideTip);
    window.addEventListener('scroll', hideTip, true);

    // =============================================
    // DADOS DO ADMIN E NAVEGAÇÃO
    // =============================================
    try {
        const user = JSON.parse(sessionStorage.getItem('user_data') || '{}');
        const nome = user.nome || 'Administrador';
        $('adminUserName').textContent = nome;
        $('adminUserEmail').textContent = user.email || '';
        $('adminAvatar').textContent = nome.trim().charAt(0).toUpperCase() || 'A';
    } catch (e) { /* ignora */ }

    $('logoutBtn').addEventListener('click', () => {
        sessionStorage.removeItem('access_token');
        sessionStorage.removeItem('user_data');
        window.location.href = '/entrar';
    });

    const VIEWS = {
        'visao-geral': { title: 'Visão geral', sub: 'Como o DocFlow AI está sendo usado' },
        'usuarios': { title: 'Usuários', sub: 'Quem tem acesso ao sistema' },
        'atividade': { title: 'Atividade', sub: 'As 100 ações mais recentes registradas' },
    };
    const shell = $('shell');
    const scrim = $('scrim');

    function setMenu(open) {
        shell.classList.toggle('menu-open', open);
        scrim.hidden = !open;
    }
    $('menuBtn').addEventListener('click', () => setMenu(true));
    $('sideClose').addEventListener('click', () => setMenu(false));
    scrim.addEventListener('click', () => setMenu(false));

    function route() {
        const view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'visao-geral';
        Object.keys(VIEWS).forEach(v => { $(`view-${v}`).hidden = v !== view; });
        document.querySelectorAll('.nav-item[data-view]').forEach(a => {
            const on = a.dataset.view === view;
            a.classList.toggle('active', on);
            if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
        });
        $('pageTitle').textContent = VIEWS[view].title;
        $('pageSub').textContent = VIEWS[view].sub;
        document.title = `DocFlow AI · ${VIEWS[view].title}`;
        setMenu(false);
        hideTip();
        if (view === 'usuarios') loadUsers();
        if (view === 'atividade') loadLogs();
    }
    window.addEventListener('hashchange', route);

    // =============================================
    // VISÃO GERAL
    // =============================================
    const TIPOS = {
        'application/pdf': 'PDF',
        'text/plain': 'Texto', 'text/csv': 'CSV',
        'application/x-yaml': 'YAML', 'text/yaml': 'YAML', 'application/yaml': 'YAML',
        'application/vnd.ms-excel': 'Planilha',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Planilha',
        'application/vnd.ms-excel.sheet.macroEnabled.12': 'Planilha',
    };
    const TIPO_ICONES = { PDF: 'picture_as_pdf', Imagem: 'image', Planilha: 'table_chart', Texto: 'description', CSV: 'csv', YAML: 'data_object', Outros: 'draft' };

    // Cores fixas por status (validadas para daltonismo). Sempre acompanhadas de ícone e nome.
    const STATUS = [
        { key: 'ANALISADO', label: 'Analisado', icon: 'check_circle', color: 'var(--st-analisado)', dark: false },
        { key: 'ANALISANDO', label: 'Analisando', icon: 'progress_activity', color: 'var(--st-analisando)', dark: true },
        { key: 'RECEBIDO', label: 'Recebido', icon: 'inbox', color: 'var(--st-recebido)', dark: false },
        { key: 'ERRO', label: 'Erro', icon: 'error', color: 'var(--st-erro)', dark: false },
    ];

    let stats = null;
    let logsCache = null;
    let usersCache = null;
    const tableMode = { week: false, status: false, types: false, ai: false };

    // Topo do eixo: número redondo e par, para a linha do meio também ser inteira.
    function niceMax(v) {
        if (v <= 4) return 4;
        const pow = Math.pow(10, Math.floor(Math.log10(v)));
        for (const m of [1, 2, 3, 4, 5, 6, 8, 10]) {
            const c = m * pow;
            if (c >= v && c % 2 === 0) return c;
        }
        return 10 * pow;
    }

    function adminsNote(admins, excluidos) {
        const base = `${fmtNum(admins)} ${admins === 1 ? 'administrador' : 'administradores'}`;
        return excluidos ? `${base} · ${fmtNum(excluidos)} ${excluidos === 1 ? 'excluído' : 'excluídos'}` : base;
    }

    function renderKpis() {
        const s = stats;
        const taxa = s.total_docs ? (s.analyzed_docs / s.total_docs) * 100 : 0;
        const semana = (s.analyses_per_day || []).reduce((a, d) => a + d.total, 0);
        const admins = usersCache ? usersCache.filter(u => u.ativo !== false && u.tipo_usuario === 'admin').length : null;
        $('kpis').innerHTML = `
            <div class="kpi">
                <span class="kpi-label"><span class="material-symbols-outlined">group</span>Usuários</span>
                <span class="kpi-value">${fmtNum(s.total_users)}</span>
                <span class="kpi-note" id="kpiAdmins">${admins === null ? '&nbsp;' : adminsNote(admins, s.deleted_users || 0)}</span>
            </div>
            <div class="kpi">
                <span class="kpi-label"><span class="material-symbols-outlined">description</span>Documentos enviados</span>
                <span class="kpi-value">${fmtNum(s.total_docs)}</span>
                <span class="kpi-note">${fmtNum(s.analyzed_docs)} com análise concluída</span>
            </div>
            <div class="kpi">
                <span class="kpi-label"><span class="material-symbols-outlined">task_alt</span>Taxa de sucesso</span>
                <span class="kpi-value">${s.total_docs ? fmtPct(Math.round(taxa)) : '—'}</span>
                <div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(taxa)}" aria-label="Documentos analisados com sucesso"><i style="width:${taxa}%"></i></div>
            </div>
            <div class="kpi">
                <span class="kpi-label"><span class="material-symbols-outlined">auto_awesome</span>Análises de IA</span>
                <span class="kpi-value">${fmtNum(s.total_analyses)}</span>
                <span class="kpi-note">${fmtNum(semana)} nos últimos 7 dias</span>
            </div>`;
    }

    function renderWeek() {
        const dias = (stats.analyses_per_day || []).map(d => ({ date: parseDay(d.data), total: d.total }));
        const total = dias.reduce((a, d) => a + d.total, 0);
        const media = dias.length ? total / dias.length : 0;
        const pico = dias.reduce((a, d) => (d.total > a.total ? d : a), { total: -1 });

        $('weekHero').innerHTML = `<b>${fmtNum(total)}</b><span>${total === 1 ? 'análise' : 'análises'} na semana</span>`;
        $('weekSub').textContent = total
            ? `Média de ${media.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} por dia · pico ${dayLabel(pico.date) === 'Hoje' ? 'hoje' : dayLabel(pico.date) === 'Ontem' ? 'ontem' : `em ${pico.date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`}`
            : 'Nenhuma análise registrada nos últimos 7 dias';

        if (tableMode.week) {
            $('weekChart').innerHTML = `<table class="data-table"><thead><tr><th>Dia</th><th class="n">Análises</th></tr></thead><tbody>${
                dias.map(d => `<tr><td>${escapeHTML(dayLabel(d.date, { long: true }))}</td><td class="n">${fmtNum(d.total)}</td></tr>`).join('')
            }</tbody></table>`;
            return;
        }

        const max = niceMax(Math.max(...dias.map(d => d.total), 0));
        const ticks = [0, 0.5, 1].map(f => Math.round(max * f));
        const hoje = new Date();
        $('weekChart').innerHTML = `
            <div class="columns">
                <div class="columns-grid" aria-hidden="true">
                    ${ticks.map(t => `<div class="gridline" style="bottom:${(t / max) * 100}%"><span>${fmtNum(t)}</span></div>`).join('')}
                </div>
                <div class="columns-axis" aria-hidden="true"></div>
                <div class="columns-plot" role="list" aria-label="Análises por dia">
                    ${dias.map((d, i) => {
                        const isToday = sameDay(d.date, hoje);
                        const showValue = isToday || (d === pico && d.total > 0);
                        const data = d.date.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
                        const tip = `<b>${fmtNum(d.total)} ${d.total === 1 ? 'análise' : 'análises'}</b><br><span>${escapeHTML(data)}</span>`;
                        return `
                        <div class="col${isToday ? ' today' : ''}" role="listitem" tabindex="0"
                             aria-label="${escapeHTML(data)}: ${d.total} análises" data-tip="${escapeHTML(tip)}">
                            ${showValue ? `<span class="col-value">${fmtNum(d.total)}</span>` : ''}
                            <span class="col-bar" style="height:${(d.total / max) * 100}%; animation-delay:${i * 45}ms"></span>
                            <span class="col-label">${escapeHTML(dayLabel(d.date))} <b>${d.date.getDate()}</b></span>
                        </div>`;
                    }).join('')}
                </div>
            </div>`;
    }

    function renderStatus() {
        const counts = stats.status_counts || {};
        const total = Object.values(counts).reduce((a, b) => a + b, 0);
        const conhecidos = STATUS.map(s => s.key);
        const itens = STATUS.map(s => ({ ...s, n: counts[s.key] || 0 }));
        Object.keys(counts).filter(k => !conhecidos.includes(k)).forEach(k =>
            itens.push({ key: k, label: k, icon: 'help', color: '#7b98b3', dark: false, n: counts[k] }));
        const visiveis = itens.filter(i => i.n > 0);

        const erros = counts.ERRO || 0;
        $('statusSub').textContent = total
            ? (erros ? `${fmtNum(erros)} ${erros === 1 ? 'documento falhou' : 'documentos falharam'} na análise` : 'Nenhuma falha de análise')
            : 'Nenhum documento enviado ainda';

        if (!total) { $('statusChart').innerHTML = emptyBlock('inbox', 'Os status aparecem aqui quando houver documentos.'); return; }

        if (tableMode.status) {
            $('statusChart').innerHTML = `<table class="data-table"><thead><tr><th>Status</th><th class="n">Documentos</th><th class="n">Parcela</th></tr></thead><tbody>${
                itens.map(i => `<tr><td>${escapeHTML(i.label)}</td><td class="n">${fmtNum(i.n)}</td><td class="n">${fmtPct((i.n / total) * 100)}</td></tr>`).join('')
            }</tbody></table>`;
            return;
        }

        $('statusChart').innerHTML = `
            <div class="segbar" role="img" aria-label="${escapeHTML(visiveis.map(i => `${i.label}: ${i.n}`).join(', '))}">
                ${visiveis.map((i, idx) => {
                    const pct = (i.n / total) * 100;
                    const tip = `<b>${escapeHTML(i.label)}</b><br><span>${fmtNum(i.n)} ${i.n === 1 ? 'documento' : 'documentos'} · ${fmtPct(pct)}</span>`;
                    return `<span class="seg${i.dark ? ' dark-text' : ''}" tabindex="0" style="flex:${i.n} 1 0; background:${i.color}; animation-delay:${idx * 80}ms"
                        data-tip="${escapeHTML(tip)}" aria-label="${escapeHTML(i.label)}: ${i.n}">${pct >= 14 ? fmtPct(Math.round(pct)) : ''}</span>`;
                }).join('')}
            </div>
            <ul class="legend">
                ${itens.map(i => `
                    <li>
                        <span class="material-symbols-outlined" style="color:${i.color}" aria-hidden="true">${i.icon}</span>
                        <span>${escapeHTML(i.label)}</span>
                        <span class="num">${fmtNum(i.n)}</span>
                        <span class="pct">${fmtPct((i.n / total) * 100)}</span>
                    </li>`).join('')}
            </ul>`;
    }

    function renderTypes() {
        const agrupado = {};
        Object.entries(stats.doc_types || {}).forEach(([mime, n]) => {
            const nome = TIPOS[mime] || (String(mime).startsWith('image/') ? 'Imagem' : 'Outros');
            agrupado[nome] = (agrupado[nome] || 0) + n;
        });
        const linhas = Object.entries(agrupado).sort((a, b) => b[1] - a[1]);
        const total = linhas.reduce((a, [, n]) => a + n, 0);

        if (!total) { $('typesChart').innerHTML = emptyBlock('draft', 'Nenhum documento enviado ainda.'); return; }

        if (tableMode.types) {
            $('typesChart').innerHTML = `<table class="data-table"><thead><tr><th>Formato</th><th class="n">Documentos</th><th class="n">Parcela</th></tr></thead><tbody>${
                linhas.map(([nome, n]) => `<tr><td>${escapeHTML(nome)}</td><td class="n">${fmtNum(n)}</td><td class="n">${fmtPct((n / total) * 100)}</td></tr>`).join('')
            }</tbody></table>`;
            return;
        }

        const max = linhas[0][1];
        $('typesChart').innerHTML = `<div class="hbars" role="list">${
            linhas.map(([nome, n], i) => {
                const pct = (n / total) * 100;
                const tip = `<b>${escapeHTML(nome)}</b><br><span>${fmtNum(n)} ${n === 1 ? 'documento' : 'documentos'} · ${fmtPct(pct)} do total</span>`;
                return `
                <div class="hbar" role="listitem" tabindex="0" data-tip="${escapeHTML(tip)}" aria-label="${escapeHTML(nome)}: ${n} documentos">
                    <span class="hbar-name"><span class="material-symbols-outlined" aria-hidden="true">${TIPO_ICONES[nome] || 'draft'}</span>${escapeHTML(nome)}</span>
                    <span class="hbar-track">
                        <span class="hbar-fill" style="width:${(n / max) * 100}%; animation-delay:${i * 60}ms"></span>
                        <span class="hbar-value" style="left:calc(${(n / max) * 100}% + 8px)">${fmtNum(n)}</span>
                    </span>
                </div>`;
            }).join('')
        }</div>`;
    }

    const NIVEIS = {
        simples: { label: 'Simples', icon: 'bolt' },
        padrao: { label: 'Padrão', icon: 'tune' },
        avancado: { label: 'Avançado', icon: 'psychology' },
    };

    function compactNum(n) {
        return Number(n || 0).toLocaleString('pt-BR', { notation: n >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 });
    }

    function barList(linhas, iconFn, unidade) {
        const total = linhas.reduce((a, [, n]) => a + n, 0);
        const max = Math.max(0, ...linhas.map(([, n]) => n));
        return `<div class="hbars" role="list">${linhas.map(([nome, n], i) => {
            const pct = total ? (n / total) * 100 : 0;
            const tip = `<b>${escapeHTML(nome)}</b><br><span>${fmtNum(n)} ${n === 1 ? unidade[0] : unidade[1]} · ${fmtPct(pct)}</span>`;
            return `
                <div class="hbar hbar-wide" role="listitem" tabindex="0" data-tip="${escapeHTML(tip)}" aria-label="${escapeHTML(nome)}: ${n}">
                    <span class="hbar-name"><span class="material-symbols-outlined" aria-hidden="true">${iconFn(nome)}</span><span class="hbar-label">${escapeHTML(nome)}</span></span>
                    <span class="hbar-track">
                        <span class="hbar-fill" style="width:${max ? (n / max) * 100 : 0}%; animation-delay:${i * 60}ms"></span>
                        <span class="hbar-value" style="left:calc(${max ? (n / max) * 100 : 0}% + 8px)">${fmtNum(n)}</span>
                    </span>
                </div>`;
        }).join('')}</div>`;
    }

    function renderAiUsage() {
        const u = stats.ai_usage;
        const card = $('aiUsageCard');
        if (!u) { card.hidden = true; return; }
        card.hidden = false;

        const tokens = u.tokens_entrada + u.tokens_saida;
        const chamadas = u.analises - u.do_cache;
        const pctCache = u.analises ? (u.do_cache / u.analises) * 100 : 0;
        $('aiUsageSub').textContent = u.analises
            ? `${fmtNum(u.analises)} ${u.analises === 1 ? 'análise' : 'análises'} · ${fmtNum(chamadas)} ${chamadas === 1 ? 'chamou' : 'chamaram'} a IA`
            : 'Nenhuma análise nos últimos 7 dias';

        const custo = u.custo_estimado_usd.toLocaleString('pt-BR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: u.custo_estimado_usd < 1 ? 4 : 2 });
        $('aiUsageFigures').innerHTML = `
            <div class="ai-fig">
                <span class="ai-fig-label">Tokens processados</span>
                <span class="ai-fig-value">${compactNum(tokens)}</span>
                <span class="ai-fig-note">${compactNum(u.tokens_entrada)} de entrada · ${compactNum(u.tokens_saida)} de saída</span>
            </div>
            <div class="ai-fig">
                <span class="ai-fig-label">Custo estimado</span>
                <span class="ai-fig-value">${u.custo_completo || u.custo_estimado_usd ? custo : '—'}</span>
                <span class="ai-fig-note">${u.custo_completo ? 'Pelos preços em GEMINI_PRECOS' : 'Configure GEMINI_PRECOS para estimar tudo'}</span>
            </div>
            <div class="ai-fig">
                <span class="ai-fig-label">Reaproveitadas do cache</span>
                <span class="ai-fig-value">${u.analises ? fmtPct(Math.round(pctCache)) : '—'}</span>
                <span class="ai-fig-note">${fmtNum(u.do_cache)} sem custo de IA</span>
            </div>
            <div class="ai-fig">
                <span class="ai-fig-label">Subiram de modelo</span>
                <span class="ai-fig-value">${fmtNum(u.escaladas)}</span>
                <span class="ai-fig-note">Resposta fraca refeita no nível acima</span>
            </div>`;

        const porModelo = Object.entries(u.por_modelo).sort((a, b) => b[1] - a[1]);
        const ordemNivel = ['simples', 'padrao', 'avancado'];
        const porNivel = Object.entries(u.por_nivel)
            .sort((a, b) => (ordemNivel.indexOf(a[0]) + 1 || 9) - (ordemNivel.indexOf(b[0]) + 1 || 9))
            .map(([k, n]) => [NIVEIS[k] ? NIVEIS[k].label : k, n]);

        if (!u.analises) { $('aiUsageCharts').innerHTML = ''; return; }

        if (tableMode.ai) {
            const tabela = (titulo, linhas) => `<table class="data-table"><thead><tr><th>${titulo}</th><th class="n">Análises</th></tr></thead><tbody>${
                linhas.map(([nome, n]) => `<tr><td>${escapeHTML(nome)}</td><td class="n">${fmtNum(n)}</td></tr>`).join('')}</tbody></table>`;
            $('aiUsageCharts').innerHTML = `<div>${tabela('Modelo', porModelo)}</div><div>${tabela('Complexidade', porNivel)}</div>`;
            return;
        }

        const iconeNivel = (label) => (Object.values(NIVEIS).find(n => n.label === label) || { icon: 'help' }).icon;
        const iconeModelo = (nome) => nome.includes('cache') ? 'cached' : 'smart_toy';
        $('aiUsageCharts').innerHTML = `
            <div><h3 class="ai-split-title">Por modelo</h3>${barList(porModelo, iconeModelo, ['análise', 'análises'])}</div>
            <div><h3 class="ai-split-title">Por complexidade do documento</h3>${barList(porNivel, iconeNivel, ['análise', 'análises'])}</div>`;
    }

    // =============================================
    // ATIVIDADE (logs)
    // =============================================
    const ACOES = {
        LOGIN: { label: 'Entrou no sistema', icon: 'login', cls: 'login' },
        AI_ANALYSIS: { label: 'Análise de documento', icon: 'auto_awesome', cls: 'ai' },
        CADASTRO_USUARIO: { label: 'Novo usuário', icon: 'person_add', cls: 'user' },
        EXCLUSAO_USUARIO: { label: 'Usuário excluído', icon: 'person_remove', cls: 'del' },
        REATIVACAO_USUARIO: { label: 'Usuário reativado', icon: 'person_check', cls: 'user' },
        EXCLUSAO_DOCUMENTO: { label: 'Documento excluído', icon: 'delete', cls: 'del' },
        UPLOAD: { label: 'Envio de arquivo', icon: 'upload_file', cls: '' },
    };
    const acaoInfo = (acao) => ACOES[acao] || { label: acao || 'Ação', icon: 'info', cls: '' };

    function activityItem(log) {
        const info = acaoInfo(log.acao);
        const quando = log.data ? new Date(log.data) : null;
        return `
            <li class="act">
                <span class="act-icon ${info.cls}"><span class="material-symbols-outlined" aria-hidden="true">${info.icon}</span></span>
                <div class="act-text">
                    <div class="act-title">${escapeHTML(info.label)}</div>
                    ${log.descricao ? `<div class="act-desc">${escapeHTML(log.descricao)}</div>` : ''}
                    ${log.usuario_email ? `<div class="act-who">${escapeHTML(log.usuario_email)}</div>` : ''}
                </div>
                <time class="act-time" ${quando ? `datetime="${quando.toISOString()}" title="${escapeHTML(quando.toLocaleString('pt-BR'))}"` : ''}>${escapeHTML(relativeTime(log.data))}</time>
            </li>`;
    }

    function renderRecent() {
        const el = $('recentActivity');
        if (!logsCache) { el.innerHTML = loadingBlock('Carregando atividade…'); return; }
        if (!logsCache.length) { el.innerHTML = emptyBlock('history', 'Nenhuma atividade registrada ainda.'); return; }
        el.innerHTML = `<ul class="activity activity-cols">${logsCache.slice(0, 6).map(activityItem).join('')}</ul>`;
    }

    async function fetchLogs(force = false) {
        if (logsCache && !force) return logsCache;
        logsCache = await apiFetch('/admin/logs');
        logsCache.sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));
        // Preenche o filtro de ações com as que aparecem nos registros.
        const select = $('logActionFilter');
        const atual = select.value;
        const acoes = [...new Set(logsCache.map(l => l.acao).filter(Boolean))];
        select.innerHTML = `<option value="">Todas</option>${acoes.map(a => `<option value="${escapeHTML(a)}">${escapeHTML(acaoInfo(a).label)}</option>`).join('')}`;
        select.value = acoes.includes(atual) ? atual : '';
        return logsCache;
    }

    function renderLogs() {
        const container = $('logsListContainer');
        const ini = $('logStartDate').value;
        const fim = $('logEndDate').value;
        const acao = $('logActionFilter').value;

        let logs = logsCache || [];
        if (ini) { const d = parseDay(ini); logs = logs.filter(l => new Date(l.data) >= d); }
        if (fim) { const d = parseDay(fim); d.setHours(23, 59, 59, 999); logs = logs.filter(l => new Date(l.data) <= d); }
        if (acao) logs = logs.filter(l => l.acao === acao);

        if (!logs.length) {
            container.innerHTML = emptyBlock('event_busy', (ini || fim || acao) ? 'Nenhuma ação encontrada com esses filtros.' : 'Nenhuma atividade registrada ainda.');
            return;
        }

        const grupos = [];
        logs.forEach(l => {
            const d = l.data ? new Date(l.data) : null;
            const chave = d ? d.toDateString() : 'sem-data';
            let g = grupos.find(x => x.chave === chave);
            if (!g) { g = { chave, date: d, itens: [] }; grupos.push(g); }
            g.itens.push(l);
        });
        container.innerHTML = grupos.map(g => {
            const titulo = g.date ? (['Hoje', 'Ontem'].includes(dayLabel(g.date)) ? dayLabel(g.date) : g.date.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })) : 'Sem data';
            return `<section class="log-day"><h3>${escapeHTML(titulo)} · ${g.itens.length}</h3><ul class="activity">${g.itens.map(activityItem).join('')}</ul></section>`;
        }).join('') + `<div class="table-foot">${fmtNum(logs.length)} de ${fmtNum(logsCache.length)} registros</div>`;
    }

    async function loadLogs(force = false) {
        if (!logsCache || force) $('logsListContainer').innerHTML = loadingBlock('Carregando atividade…');
        try {
            await fetchLogs(force);
            renderLogs();
        } catch (error) {
            $('logsListContainer').innerHTML = errorBlock(error.message);
        }
    }

    ['logStartDate', 'logEndDate', 'logActionFilter'].forEach(id => $(id).addEventListener('change', renderLogs));
    $('clearLogsFilterBtn').addEventListener('click', () => {
        $('logStartDate').value = '';
        $('logEndDate').value = '';
        $('logActionFilter').value = '';
        renderLogs();
    });

    // =============================================
    // USUÁRIOS
    // =============================================
    let userFilter = 'all';
    let meuId = null;
    try { meuId = JSON.parse(sessionStorage.getItem('user_data') || '{}').id || null; } catch (e) { /* ignora */ }

    async function fetchUsers(force = false) {
        if (usersCache && !force) return usersCache;
        if (!meuId) {
            // Entrou sem passar pelo login desta aba: descobre quem é para esconder o "excluir" da própria conta.
            try { meuId = (await apiFetch('/auth/me')).id; } catch (e) { /* o servidor também impede */ }
        }
        usersCache = await apiFetch('/admin/users');
        usersCache.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
        const ativos = usersCache.filter(u => u.ativo !== false);
        const excluidos = usersCache.length - ativos.length;
        $('navUsersCount').textContent = fmtNum(ativos.length);
        $('deletedCount').textContent = excluidos ? fmtNum(excluidos) : '';
        const admins = ativos.filter(u => u.tipo_usuario === 'admin').length;
        const note = $('kpiAdmins');
        if (note) note.textContent = adminsNote(admins, excluidos);
        if (stats) { stats.total_users = ativos.length; stats.deleted_users = excluidos; }
        return usersCache;
    }

    function renderUsers() {
        const container = $('usersListContainer');
        const termo = $('userSearchInput').value.trim().toLowerCase();
        let lista = usersCache || [];
        if (userFilter === 'excluidos') lista = lista.filter(u => u.ativo === false);
        else {
            lista = lista.filter(u => u.ativo !== false);
            if (userFilter !== 'all') lista = lista.filter(u => u.tipo_usuario === userFilter);
        }
        if (termo) lista = lista.filter(u => String(u.nome).toLowerCase().includes(termo) || String(u.email).toLowerCase().includes(termo));

        if (!lista.length) {
            const msg = userFilter === 'excluidos' && !termo ? 'Nenhum usuário excluído.'
                : termo || userFilter !== 'all' ? 'Nenhum usuário encontrado.' : 'Nenhum usuário cadastrado.';
            container.innerHTML = emptyBlock(userFilter === 'excluidos' ? 'person_off' : 'person_search', msg);
            return;
        }

        container.innerHTML = `
            <table class="users-table">
                <thead><tr><th>Nome</th><th>Perfil</th><th>${userFilter === 'excluidos' ? 'Excluído em' : 'Cadastrado em'}</th><th><span class="sr-only">Ações</span></th></tr></thead>
                <tbody>${lista.map(u => {
                    const admin = u.tipo_usuario === 'admin';
                    const excluido = u.ativo === false;
                    const quando = excluido ? u.data_exclusao : u.data_criacao;
                    const data = quando ? new Date(quando).toLocaleDateString('pt-BR') : '—';
                    const eu = u.id === meuId;
                    const acao = excluido
                        ? `<button type="button" class="row-action" data-reactivate="${escapeHTML(u.id)}"><span class="material-symbols-outlined" aria-hidden="true">person_check</span>Reativar</button>`
                        : eu ? '<span class="you-tag">Você</span>'
                        : `<button type="button" class="row-action danger" data-delete-user="${escapeHTML(u.id)}" aria-label="Excluir ${escapeHTML(u.nome)}" data-tip="Excluir usuário"><span class="material-symbols-outlined" aria-hidden="true">person_remove</span></button>`;
                    return `
                    <tr${excluido ? ' class="is-deleted"' : ''}>
                        <td><div class="u-cell">
                            <span class="u-avatar${admin ? ' admin' : ''}" aria-hidden="true">${escapeHTML(String(u.nome || '?').trim().charAt(0).toUpperCase())}</span>
                            <div style="min-width:0"><div class="u-name">${escapeHTML(u.nome)}</div><div class="u-email">${escapeHTML(u.email)}</div></div>
                        </div></td>
                        <td><span class="role${admin ? ' admin' : ''}"><span class="material-symbols-outlined" aria-hidden="true">${admin ? 'shield_person' : 'person'}</span>${admin ? 'Administrador' : 'Usuário'}</span></td>
                        <td>${escapeHTML(data)}${excluido && u.excluido_por ? `<div class="u-email">por ${escapeHTML(u.excluido_por)}</div>` : ''}</td>
                        <td class="row-actions">${acao}</td>
                    </tr>`;
                }).join('')}</tbody>
            </table>
            <div class="table-foot">${userFilter === 'excluidos'
                ? `${fmtNum(lista.length)} ${lista.length === 1 ? 'usuário excluído' : 'usuários excluídos'} · os documentos e análises deles continuam no sistema`
                : `${fmtNum(lista.length)} de ${fmtNum(usersCache.filter(u => u.ativo !== false).length)} usuários ativos`}</div>`;
    }

    async function loadUsers(force = false) {
        if (!usersCache || force) $('usersListContainer').innerHTML = loadingBlock('Carregando usuários…');
        try {
            await fetchUsers(force);
            renderUsers();
        } catch (error) {
            $('usersListContainer').innerHTML = errorBlock(error.message);
        }
    }

    $('userSearchInput').addEventListener('input', renderUsers);
    $('userTypeFilter').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-filter]');
        if (!btn) return;
        userFilter = btn.dataset.filter;
        $('userTypeFilter').querySelectorAll('button').forEach(b => {
            b.classList.toggle('active', b === btn);
            b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
        });
        renderUsers();
    });

    // ===== Excluir e reativar =====
    const delOverlay = $('deleteUserOverlay');
    const delError = $('deleteUserError');
    const delBtn = $('confirmDeleteUser');
    let delAlvo = null;
    let delFocus = null;

    function openDelete(user) {
        delAlvo = user;
        delFocus = document.activeElement;
        delError.hidden = true;
        $('deleteUserTitle').textContent = `Excluir ${user.nome}?`;
        $('deleteUserText').innerHTML = `
            <p><b>${escapeHTML(user.email)}</b> perde o acesso na hora, inclusive se estiver com o sistema aberto.</p>
            <ul>
                <li>Os documentos e análises continuam no sistema e nos gráficos.</li>
                <li>Você pode reativar a conta depois, em <b>Excluídos</b>.</li>
            </ul>`;
        delOverlay.hidden = false;
        setTimeout(() => $('cancelDeleteUser').focus(), 30);
    }
    function closeDelete() {
        if (delOverlay.hidden) return;
        delOverlay.hidden = true;
        delAlvo = null;
        if (delFocus && document.contains(delFocus)) delFocus.focus();
    }

    async function afterUserChange() {
        await loadUsers(true);
        if (stats) renderKpis();
        try { await fetchLogs(true); renderRecent(); if (!$('view-atividade').hidden) renderLogs(); } catch (e) { /* atividade mostra o erro */ }
    }

    $('cancelDeleteUser').addEventListener('click', closeDelete);
    delOverlay.addEventListener('click', (e) => { if (e.target === delOverlay) closeDelete(); });
    delBtn.addEventListener('click', async () => {
        if (!delAlvo) return;
        delBtn.disabled = true;
        delBtn.textContent = 'Excluindo…';
        try {
            await apiFetch(`/admin/users/${encodeURIComponent(delAlvo.id)}`, { method: 'DELETE' });
            closeDelete();
            await afterUserChange();
        } catch (error) {
            delError.querySelector('span:last-child').textContent = error.message;
            delError.hidden = false;
        } finally {
            delBtn.disabled = false;
            delBtn.textContent = 'Excluir usuário';
        }
    });

    $('usersListContainer').addEventListener('click', async (e) => {
        const del = e.target.closest('[data-delete-user]');
        if (del) {
            const user = (usersCache || []).find(u => u.id === del.dataset.deleteUser);
            if (user) openDelete(user);
            return;
        }
        const rea = e.target.closest('[data-reactivate]');
        if (!rea) return;
        rea.disabled = true;
        rea.innerHTML = '<span class="spinner"></span>Reativando…';
        try {
            await apiFetch(`/admin/users/${encodeURIComponent(rea.dataset.reactivate)}/reactivate`, { method: 'POST' });
            await afterUserChange();
        } catch (error) {
            rea.disabled = false;
            rea.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">error</span>Tentar de novo';
            rea.title = error.message;
        }
    });

    // ===== Novo usuário =====
    const overlay = $('newUserModalOverlay');
    const form = $('newUserForm');
    const formError = $('newUserError');
    let lastFocus = null;

    function openNewUser() {
        lastFocus = document.activeElement;
        form.reset();
        formError.hidden = true;
        form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
        overlay.hidden = false;
        setTimeout(() => $('newUserName').focus(), 30);
    }
    function closeNewUser() {
        if (overlay.hidden) return;
        overlay.hidden = true;
        if (lastFocus) lastFocus.focus();
    }
    function showFormError(msg, field) {
        formError.querySelector('span:last-child').textContent = msg;
        formError.hidden = false;
        if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
    }

    $('newUserBtn').addEventListener('click', openNewUser);
    $('closeNewUserModal').addEventListener('click', closeNewUser);
    $('cancelNewUser').addEventListener('click', closeNewUser);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeNewUser(); });
    form.addEventListener('input', (e) => { e.target.removeAttribute('aria-invalid'); });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nome = $('newUserName');
        const email = $('newUserEmail');
        const senha = $('newUserPass');
        form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));

        if (!nome.value.trim()) return showFormError('Informe o nome do usuário.', nome);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) return showFormError('Informe um e-mail válido.', email);
        if (senha.value.length < 8) return showFormError('A senha precisa ter pelo menos 8 caracteres.', senha);

        const btn = $('submitNewUser');
        btn.disabled = true;
        btn.textContent = 'Cadastrando…';
        try {
            await apiFetch('/admin/users', {
                method: 'POST',
                body: JSON.stringify({
                    nome: nome.value.trim(),
                    email: email.value.trim(),
                    senha: senha.value,
                    tipo_usuario: form.querySelector('input[name="newUserType"]:checked').value,
                }),
            });
            closeNewUser();
            await loadUsers(true);
            if (stats) renderKpis();
        } catch (error) {
            showFormError(error.message);
        } finally {
            btn.disabled = false;
            btn.textContent = 'Cadastrar';
        }
    });

    // =============================================
    // CARREGAMENTO GERAL
    // =============================================
    function renderOverview() {
        renderKpis();
        renderWeek();
        renderStatus();
        renderTypes();
        renderAiUsage();
    }

    async function loadOverview(force = false) {
        try {
            stats = await apiFetch('/admin/stats');
            renderOverview();
        } catch (error) {
            $('kpis').innerHTML = `<div style="grid-column:1/-1">${errorBlock(error.message)}</div>`;
            ['weekChart', 'statusChart', 'typesChart'].forEach(id => { $(id).innerHTML = ''; });
        }
        renderRecent();
        try { await fetchLogs(force); } catch (error) { $('recentActivity').innerHTML = errorBlock(error.message); return; }
        renderRecent();
        if (!$('view-atividade').hidden) renderLogs();
        try { await fetchUsers(force); if (!$('view-usuarios').hidden) renderUsers(); } catch (e) { /* a tela de usuários mostra o erro */ }
    }

    document.querySelectorAll('.table-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
            const k = btn.dataset.toggle;
            tableMode[k] = !tableMode[k];
            btn.setAttribute('aria-pressed', String(tableMode[k]));
            btn.innerHTML = `<span class="material-symbols-outlined">${tableMode[k] ? 'bar_chart' : 'table'}</span>${tableMode[k] ? 'Gráfico' : 'Tabela'}`;
            if (!stats) return;
            ({ week: renderWeek, status: renderStatus, types: renderTypes, ai: renderAiUsage })[k]();
        });
    });

    const refreshBtn = $('refreshBtn');
    refreshBtn.addEventListener('click', async () => {
        refreshBtn.classList.add('loading');
        refreshBtn.disabled = true;
        await loadOverview(true);
        refreshBtn.classList.remove('loading');
        refreshBtn.disabled = false;
    });

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (!delOverlay.hidden) closeDelete();
        else if (!overlay.hidden) closeNewUser();
        else setMenu(false);
    });

    route();
    loadOverview();
})();
