(function() {
    // Servido pelo próprio FastAPI: usa a mesma origem (funciona local e no Render).
    // Aberto pelo Live Server (porta 5500): aponta para a API publicada.
    const API_BASE_URL = window.location.port === '5500' ? 'https://workflow-ai-lds3.onrender.com' : '';

    async function apiFetch(endpoint, options = {}) {
        const url = `${API_BASE_URL}${endpoint}`;
        const token = sessionStorage.getItem('access_token');

        const headers = {
            'Content-Type': 'application/json',
            ...options.headers,
        };

        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }

        try {
            const response = await fetch(url, { ...options, headers });

            if (response.status === 401 && endpoint !== '/auth/login') {
                sessionStorage.removeItem('access_token');
                sessionStorage.removeItem('user_data');
                throw new Error('Sessão expirada. Faça login novamente.');
            }

            const contentType = response.headers.get('content-type');
            let data;
            if (contentType && contentType.includes('application/json')) {
                data = await response.json();
            } else {
                data = await response.text();
            }

            if (!response.ok) {
                const detail = Array.isArray(data.detail) ? data.detail.map(d => d.msg).join(" ") : data.detail;
                const message = detail || data.message || `Erro ${response.status}`;
                throw new Error(message);
            }

            return data;
        } catch (error) {
            if (error.name === 'TypeError' && error.message === 'Failed to fetch') {
                throw new Error('Erro de conexão. Verifique sua internet ou a URL da API.');
            }
            throw error;
        }
    }

    // =============================================
    // FUNDO ANIMADO: arquivos em correntes curvas
    // =============================================
    // Os arquivos seguem correntes que ondulam e contornam o cartão de login.
    // Os que passam por trás do cartão saem do outro lado "analisados" (dourados).
    // O mouse empurra os arquivos e um clique no fundo cria uma onda.
    const flow = (() => {
        const layer = document.querySelector('.bg-canvas');
        const canvas = document.getElementById('bgFlow');
        const card = document.getElementById('loginCard');
        if (!layer || !canvas || !card) return { boost() {}, settle() {}, shake() {} };
        const ctx = canvas.getContext('2d');
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

        const RAW_ICONS = ['description', 'picture_as_pdf', 'image', 'table_chart', 'text_snippet', 'receipt_long', 'article', 'dataset'];
        const DONE_ICONS = ['task_alt', 'insights', 'auto_awesome', 'fact_check', 'verified', 'lightbulb'];
        const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
        const rand = (a, b) => a + Math.random() * (b - a);

        let W = 0, H = 0, dpr = 1;
        let box = { cx: 0, cy: 0, hw: 0, hh: 0 };
        let lanes = [];
        let travelers = [];
        let dots = [];
        let ripples = [];
        let mouse = { x: -9999, y: -9999, active: false };
        let speed = 1, speedTarget = 1;
        let t = 0, last = 0, rafId = 0;

        function measure() {
            dpr = Math.min(window.devicePixelRatio || 1, 2);
            W = window.innerWidth;
            H = window.innerHeight;
            canvas.width = W * dpr;
            canvas.height = H * dpr;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const r = card.getBoundingClientRect();
            box = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, hw: r.width / 2, hh: r.height / 2 };
            // Redimensionar o canvas apaga o desenho: no modo estático, desenha de novo.
            if (!rafId && lanes.length) renderStatic();
        }

        function buildLanes() {
            const n = W < 700 ? 7 : 11;
            lanes = Array.from({ length: n }, (_, i) => ({
                f: (i + 0.5) / n,
                a1: rand(18, 42), k1: rand(0.0026, 0.0042), w1: rand(0.18, 0.32), p1: rand(0, 6.28),
                a2: rand(6, 16), k2: rand(0.007, 0.011), w2: rand(0.12, 0.24), p2: rand(0, 6.28),
            }));
        }

        // Altura de uma corrente na posição x, já desviando do cartão.
        function laneY(lane, x, offset = 0) {
            const y0 = lane.f * H + offset;
            let y = y0 + lane.a1 * Math.sin(x * lane.k1 + t * lane.w1 + lane.p1)
                       + lane.a2 * Math.sin(x * lane.k2 - t * lane.w2 + lane.p2);
            const dy = y0 - box.cy;
            const ady = Math.abs(dy);
            const inner = box.hh * 0.55;
            const reach = box.hh + 44;
            const outer = reach + 220;
            if (ady > inner && ady < outer) {
                // Correntes da borda se abrem em volta do cartão, como água em volta de uma pedra,
                // mantendo a distância entre elas (sem se amontoar numa faixa só).
                const span = box.hw + 240;
                const u = (x - box.cx) / span;
                if (u > -1 && u < 1) {
                    const bell = (Math.cos(u * Math.PI) + 1) / 2;
                    const target = reach + (ady - inner) * (outer - reach) / (outer - inner);
                    y += Math.sign(dy) * (target - ady) * bell;
                }
            }
            return y;
        }
        const goesBehind = (lane, offset) => Math.abs(lane.f * H + offset - box.cy) <= box.hh * 0.55;
        // Quanto o arquivo está "dentro" do cartão (0 fora, 1 no meio): ele some ao entrar na IA.
        const insideCard = (x) => {
            const d = Math.abs(x - box.cx) - box.hw;
            return d >= 30 ? 0 : d <= -40 ? 1 : (30 - d) / 70;
        };

        function makeTraveler(startX) {
            const el = document.createElement('div');
            const size = pick(['small', 'medium', 'medium', 'large']);
            el.className = `traveler ${size}`;
            el.innerHTML = `<span class="material-symbols-outlined">${pick(RAW_ICONS)}</span>`;
            layer.appendChild(el);
            const tr = { el, icon: el.firstElementChild, x: 0, lane: null, off: 0, v: 0, done: false, ox: 0, oy: 0, vx: 0, vy: 0, depth: 1 };
            reset(tr, startX);
            return tr;
        }

        function reset(tr, startX) {
            tr.lane = pick(lanes);
            tr.off = rand(-14, 14);
            tr.v = rand(34, 70);
            tr.x = startX ?? rand(-160, -60);
            tr.done = false;
            tr.ox = tr.oy = tr.vx = tr.vy = 0;
            tr.depth = rand(0.75, 1);
            tr.el.classList.remove('gold', 'pop');
            tr.icon.textContent = pick(RAW_ICONS);
            // Arquivos que nasceram já depois do cartão chegam analisados.
            if (goesBehind(tr.lane, tr.off) && tr.x > box.cx + box.hw) markDone(tr, false);
        }

        function markDone(tr, animate = true) {
            tr.done = true;
            tr.icon.textContent = pick(DONE_ICONS);
            tr.el.classList.add('gold');
            if (animate) {
                tr.el.classList.remove('pop');
                void tr.el.offsetWidth;
                tr.el.classList.add('pop');
            }
        }

        function makeDot(startX) {
            return { lane: pick(lanes), off: rand(-22, 22), x: startX ?? rand(-40, -10), v: rand(55, 120), r: rand(1.4, 3.4), gold: Math.random() > 0.7 };
        }

        function populate() {
            travelers.forEach(tr => tr.el.remove());
            const count = Math.max(12, Math.min(34, Math.round(W / 44)));
            travelers = Array.from({ length: count }, () => makeTraveler(rand(-60, W + 60)));
            dots = Array.from({ length: Math.round(W / 22) }, () => makeDot(rand(0, W)));
        }

        function drawStreams() {
            const grad = ctx.createLinearGradient(0, 0, W, 0);
            grad.addColorStop(0, 'rgba(30, 92, 179, 0)');
            grad.addColorStop(0.15, 'rgba(30, 92, 179, 0.13)');
            grad.addColorStop(0.55, 'rgba(30, 92, 179, 0.10)');
            grad.addColorStop(0.85, 'rgba(201, 162, 39, 0.16)');
            grad.addColorStop(1, 'rgba(201, 162, 39, 0)');
            ctx.strokeStyle = grad;
            ctx.lineCap = 'round';
            lanes.forEach((lane, i) => {
                ctx.lineWidth = i % 3 === 1 ? 1.6 : 1;
                ctx.beginPath();
                for (let x = -20; x <= W + 20; x += 14) {
                    const y = laneY(lane, x);
                    if (x === -20) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                }
                ctx.stroke();
            });
        }

        function drawDots(dt) {
            dots.forEach(d => {
                d.x += d.v * speed * dt;
                if (d.x > W + 20) Object.assign(d, makeDot());
                let y = laneY(d.lane, d.x, d.off);
                let x = d.x;
                // Pontos também se afastam do cursor.
                const mx = x - mouse.x, my = y - mouse.y;
                const dist = Math.hypot(mx, my);
                if (mouse.active && dist < 120 && dist > 0.1) {
                    const push = (1 - dist / 120) * 26;
                    x += (mx / dist) * push; y += (my / dist) * push;
                }
                const behindLane = goesBehind(d.lane, d.off);
                const gold = d.gold || (behindLane && d.x > box.cx);
                const fade = Math.min(1, d.x / 80, (W - d.x) / 80) * (behindLane ? 1 - insideCard(d.x) : 1);
                if (fade <= 0) return;
                ctx.fillStyle = gold ? `rgba(201, 162, 39, ${0.55 * fade})` : `rgba(30, 92, 179, ${0.42 * fade})`;
                ctx.beginPath();
                ctx.arc(x, y, d.r, 0, Math.PI * 2);
                ctx.fill();
            });
        }

        function drawRipples(dt) {
            ripples = ripples.filter(r => (r.age += dt) < 1.1);
            ripples.forEach(r => {
                const p = r.age / 1.1;
                ctx.strokeStyle = `rgba(201, 162, 39, ${0.35 * (1 - p)})`;
                ctx.lineWidth = 2 * (1 - p) + 0.5;
                ctx.beginPath();
                ctx.arc(r.x, r.y, 20 + p * 220, 0, Math.PI * 2);
                ctx.stroke();
            });
        }

        function updateTravelers(dt) {
            travelers.forEach(tr => {
                tr.x += tr.v * speed * dt;
                if (tr.x > W + 80) reset(tr);
                if (!tr.done && goesBehind(tr.lane, tr.off) && tr.x > box.cx + box.hw - 30) markDone(tr);

                const y = laneY(tr.lane, tr.x, tr.off);
                // Inclinação acompanha a curva da corrente.
                const slope = (laneY(tr.lane, tr.x + 6, tr.off) - y) / 6;

                // Mola: o cursor empurra, a mola traz de volta.
                let fx = -14 * tr.ox - 5 * tr.vx;
                let fy = -14 * tr.oy - 5 * tr.vy;
                const px = tr.x + tr.ox - mouse.x, py = y + tr.oy - mouse.y;
                const dist = Math.hypot(px, py);
                if (mouse.active && dist < 150 && dist > 0.1) {
                    const f = (1 - dist / 150) * 900;
                    fx += (px / dist) * f; fy += (py / dist) * f;
                }
                tr.vx += fx * dt; tr.vy += fy * dt;
                tr.ox += tr.vx * dt; tr.oy += tr.vy * dt;

                const x = tr.x + tr.ox, yy = y + tr.oy;
                const edge = Math.max(0, Math.min(1, (tr.x + 60) / 120, (W + 60 - tr.x) / 120));
                const angle = Math.atan(slope) * 0.7 + tr.vx * 0.0015;
                tr.el.style.transform = `translate3d(${x}px, ${yy}px, 0) translate(-50%, -50%) rotate(${angle}rad) scale(${tr.depth})`;
                const hide = goesBehind(tr.lane, tr.off) ? insideCard(tr.x) : 0;
                tr.el.style.opacity = (edge * (1 - hide) * (0.55 + 0.45 * tr.depth)).toFixed(3);
            });
        }

        function frame(now) {
            const dt = Math.min(0.05, (now - (last || now)) / 1000);
            last = now;
            speed += (speedTarget - speed) * Math.min(1, dt * 2.5);
            t += dt * (0.6 + 0.4 * speed);
            ctx.clearRect(0, 0, W, H);
            drawStreams();
            drawDots(dt);
            drawRipples(dt);
            updateTravelers(dt);
            rafId = requestAnimationFrame(frame);
        }

        function renderStatic() {
            cancelAnimationFrame(rafId);
            rafId = 0;
            ctx.clearRect(0, 0, W, H);
            drawStreams();
            updateTravelers(0);
        }

        function start() {
            if (reduceMotion.matches) { renderStatic(); return; }
            if (!rafId) { last = 0; rafId = requestAnimationFrame(frame); }
        }

        function setup() {
            measure();
            buildLanes();
            populate();
            start();
        }

        let resizeTimer;
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(measure, 120);
        });
        // O cartão entra com animação; mede de novo quando ela termina.
        card.addEventListener('animationend', measure);

        window.addEventListener('pointermove', (e) => {
            mouse = { x: e.clientX, y: e.clientY, active: e.pointerType === 'mouse' };
            const r = card.getBoundingClientRect();
            card.style.setProperty('--mx', `${e.clientX - r.left}px`);
            card.style.setProperty('--my', `${e.clientY - r.top}px`);
            const near = e.clientX > r.left - 120 && e.clientX < r.right + 120 && e.clientY > r.top - 120 && e.clientY < r.bottom + 120;
            card.style.setProperty('--glow', near ? '1' : '0');
        });
        document.addEventListener('pointerleave', () => { mouse.active = false; card.style.setProperty('--glow', '0'); });

        // Clique no fundo: uma onda que espalha os arquivos.
        window.addEventListener('pointerdown', (e) => {
            if (reduceMotion.matches || card.contains(e.target)) return;
            ripples.push({ x: e.clientX, y: e.clientY, age: 0 });
            travelers.forEach(tr => {
                const y = laneY(tr.lane, tr.x, tr.off);
                const dx = tr.x + tr.ox - e.clientX, dy = y + tr.oy - e.clientY;
                const dist = Math.hypot(dx, dy);
                if (dist < 260 && dist > 0.1) {
                    const k = (1 - dist / 260) * 520;
                    tr.vx += (dx / dist) * k; tr.vy += (dy / dist) * k;
                }
            });
        });

        reduceMotion.addEventListener('change', start);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
        setup();

        return {
            boost() { speedTarget = 4.5; },
            settle() { speedTarget = 1; },
            shake() {
                travelers.forEach(tr => { tr.vx += rand(-120, 120); tr.vy += rand(-160, 160); });
            },
        };
    })();

    // Elementos do DOM
    const screenLogin = document.getElementById('screenLogin');
    const loginForm = document.getElementById('loginForm');
    const loginUser = document.getElementById('loginUser');
    const loginPass = document.getElementById('loginPass');
    const fieldUserContainer = document.getElementById('fieldUserContainer');
    const fieldPassContainer = document.getElementById('fieldPassContainer');
    const loginCard = document.getElementById('loginCard');
    const errorMsg = document.getElementById('errorMsg');
    const errorText = document.getElementById('errorText');
    const togglePass = document.getElementById('togglePass');
    const togglePassIcon = document.getElementById('togglePassIcon');
    const loginBtn = document.getElementById('loginBtn');

    // Toggle visibilidade da senha
    togglePass.addEventListener('click', (e) => {
        e.preventDefault();
        const isPassword = loginPass.type === 'password';
        loginPass.type = isPassword ? 'text' : 'password';
        togglePassIcon.textContent = isPassword ? 'visibility_off' : 'visibility';
        togglePass.setAttribute('aria-label', isPassword ? 'Ocultar senha' : 'Mostrar senha');
        loginPass.focus();
    });

    // Limpar erros ao digitar
    [loginUser, loginPass].forEach(input => {
        input.addEventListener('input', () => {
            fieldUserContainer.classList.remove('invalid');
            fieldPassContainer.classList.remove('invalid');
            loginUser.removeAttribute('aria-invalid');
            loginPass.removeAttribute('aria-invalid');
            errorMsg.classList.remove('show');
        });
    });

    function showError(message, targetInput = null) {
        errorText.textContent = message;
        errorMsg.classList.add('show');
        if (targetInput === loginUser) {
            fieldUserContainer.classList.add('invalid');
            loginUser.setAttribute('aria-invalid', 'true');
        } else if (targetInput === loginPass) {
            fieldPassContainer.classList.add('invalid');
            loginPass.setAttribute('aria-invalid', 'true');
        } else {
            fieldUserContainer.classList.add('invalid');
            fieldPassContainer.classList.add('invalid');
            loginUser.setAttribute('aria-invalid', 'true');
            loginPass.setAttribute('aria-invalid', 'true');
        }
        loginCard.classList.remove('shake');
        void loginCard.offsetWidth;
        loginCard.classList.add('shake');
    }

    // Função para decidir a página de destino com base no tipo_usuario
    function getRedirectPage(userData) {
        const tipoUsuario = String(userData.tipo_usuario || '').toLowerCase().trim();
        if (tipoUsuario === 'admin') {
            return '/admin.html';
        }
        return '/dashboard.html';
    }

    // Submit do formulário de login
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const user = loginUser.value.trim();
        const pass = loginPass.value.trim();

        if (!user) { showError('Informe seu e-mail', loginUser); loginUser.focus(); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user)) { showError('Digite um e-mail válido, como voce@empresa.com.br', loginUser); loginUser.focus(); return; }
        if (!pass) { showError('Informe a senha', loginPass); loginPass.focus(); return; }
        if (pass.length < 4) { showError('A senha deve ter pelo menos 4 caracteres', loginPass); loginPass.focus(); return; }

        loginBtn.disabled = true;
        loginBtn.innerHTML = '<span>Entrando...</span>';
        flow.boost();

        try {
            // 1. Fazer login
            const loginData = await apiFetch('/auth/login', {
                method: 'POST',
                body: JSON.stringify({ email: user, senha: pass }),
            });

            // 2. Salvar token
            sessionStorage.setItem('access_token', loginData.access_token);

            // 3. Buscar dados do usuário
            const userData = await apiFetch('/auth/me');

            // 4. Salvar dados do usuário
            sessionStorage.setItem('user_data', JSON.stringify(userData));

            // 5. Redirecionar com base no tipo_usuario
            window.location.href = getRedirectPage(userData);

        } catch (error) {
            flow.settle();
            flow.shake();
            showError(error.message);
            loginBtn.disabled = false;
            loginBtn.innerHTML = '<span>Entrar</span><span class="material-symbols-outlined">arrow_forward</span>';
        }
    });

    // Verificar se já está logado ao carregar a página
    async function checkExistingSession() {
        const token = sessionStorage.getItem('access_token');
        if (!token) return;

        try {
            // 1. Validar token e obter dados do usuário
            const userData = await apiFetch('/auth/me');
            
            // 2. Atualizar dados locais
            sessionStorage.setItem('user_data', JSON.stringify(userData));

            // 3. Redirecionar com base no tipo_usuario
            window.location.href = getRedirectPage(userData);
        } catch (error) {
            // Token inválido, limpar e continuar na tela de login
            sessionStorage.removeItem('access_token');
            sessionStorage.removeItem('user_data');
        }
    }

    checkExistingSession();

    // Focar no campo de usuário ao carregar
    window.addEventListener('load', () => {
        setTimeout(() => loginUser.focus(), 400);
    });

})();