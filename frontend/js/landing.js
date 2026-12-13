// Landing do DocFlow AI: correntes de arquivos, palco da análise e demonstrações.
(function () {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
    const wait = (ms) => new Promise(r => setTimeout(r, ms));

    // ---------- Barra superior ----------
    const nav = $('#topnav');
    const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 24);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // ---------- Correntes (js/flow.js) ----------
    window.DocFlowStreams.create({ layer: $('.hero-flow'), canvas: $('#heroCanvas'), obstacle: $('#heroCard') });
    window.DocFlowStreams.create({ layer: $('.close-flow'), canvas: $('#closeCanvas'), obstacle: $('#closeCard'), density: 0.7 });

    // ---------- Digitação ----------
    // Escreve o texto aos poucos; com movimento reduzido, aparece inteiro.
    async function type(el, text, { speed = 28, token } = {}) {
        if (reduce) { el.textContent = text; return; }
        el.textContent = '';
        for (let i = 1; i <= text.length; i++) {
            if (token && token.cancelled) return;
            el.textContent = text.slice(0, i);
            const ch = text[i - 1];
            await wait(ch === ',' || ch === '.' ? speed * 6 : speed + Math.random() * speed * 0.6);
        }
    }
    async function erase(el, { speed = 14, token } = {}) {
        while (el.textContent.length) {
            if (token && token.cancelled) return;
            el.textContent = el.textContent.slice(0, -1);
            await wait(speed);
        }
    }

    // ---------- Aparecer ao entrar na tela ----------
    const once = (el, fn, threshold = 0.3) => {
        if (!el) return;
        if (!('IntersectionObserver' in window)) { fn(); return; }
        const io = new IntersectionObserver((entries) => {
            if (entries.some(e => e.isIntersecting)) { io.disconnect(); fn(); }
        }, { threshold });
        io.observe(el);
    };
    once($('.pile'), () => $('.pile').classList.add('in'), 0.35);
    once($('#reportVisual'), () => $('#reportVisual').classList.add('in'), 0.35);
    once($('#panelDemo'), () => $('#panelDemo').classList.add('in'), 0.35);

    // ---------- Palco: a análise se monta conforme a rolagem ----------
    const stage = $('#stage');
    const steps = $$('.step');
    const instruction = $('#stInstruction');
    const summary = $('#stSummary');
    const conf = $('#stConf');
    const meter = $('#stMeter');
    let typedInstruction = false, typedSummary = false, countedConf = false;

    function countTo(target) {
        if (reduce) { conf.textContent = `${target}%`; meter.style.width = `${target}%`; return; }
        meter.style.width = `${target}%`;
        const start = performance.now();
        const tick = (now) => {
            const p = Math.min(1, (now - start) / 1200);
            const eased = 1 - Math.pow(1 - p, 4);
            conf.textContent = `${Math.round(target * eased)}%`;
            if (p < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }

    function setStep(n) {
        stage.dataset.step = String(n);
        steps.forEach(s => s.classList.toggle('active', Number(s.dataset.step) === n));
        if (n >= 0 && !typedInstruction) { typedInstruction = true; type(instruction, instruction.dataset.text, { speed: 34 }); }
        if (n >= 2 && !typedSummary) { typedSummary = true; type(summary, summary.dataset.text, { speed: 16 }); }
        if (n >= 2 && !countedConf) { countedConf = true; countTo(81); }
    }

    if (reduce) {
        // Sem animação: a análise aparece pronta e todos os passos ficam legíveis.
        setStep(4);
        steps.forEach(s => s.classList.add('active'));
    } else if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
            entries.forEach(e => { if (e.isIntersecting) setStep(Number(e.target.dataset.step)); });
        }, {
            // No celular o palco fica no topo da tela: o passo ativo é o que está logo abaixo dele.
            rootMargin: window.matchMedia('(max-width: 960px)').matches ? '-68% 0px -12% 0px' : '-45% 0px -45% 0px',
        });
        steps.forEach(s => io.observe(s));
    } else {
        setStep(4);
    }
    // Começa a digitar a instrução assim que o palco aparece.
    once(stage, () => { if (!typedInstruction) setStep(Number(stage.dataset.step)); }, 0.4);

    // ---------- Instruções de exemplo, em ciclo ----------
    const askTyped = $('#askTyped');
    const askItems = $$('#askList span');
    const askDemo = $('.ask-demo');
    let askVisible = false, askRunning = false;
    async function cycleAsk() {
        if (askRunning) return;
        askRunning = true;
        let i = 0;
        while (askVisible) {
            askItems.forEach((s, k) => s.classList.toggle('on', k === i));
            await type(askTyped, askItems[i].textContent, { speed: 32 });
            await wait(reduce ? 3200 : 1900);
            if (!askVisible) break;
            if (!reduce) await erase(askTyped);
            i = (i + 1) % askItems.length;
        }
        askRunning = false;
    }
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(([e]) => { askVisible = e.isIntersecting; if (askVisible) cycleAsk(); }, { threshold: 0.4 }).observe(askDemo);
    } else {
        askTyped.textContent = askItems[0].textContent;
    }

    // ---------- Busca no histórico ----------
    const searchDemo = $('.search-demo');
    once(searchDemo, async () => {
        await type($('#searchTyped'), 'multa', { speed: 120 });
        searchDemo.classList.add('found');
    }, 0.45);
})();
