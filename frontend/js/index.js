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

    // Fundo animado: arquivos em correntes curvas contornando o cartão (js/flow.js).
    const flow = window.DocFlowStreams.create({
        layer: document.querySelector('.bg-canvas'),
        canvas: document.getElementById('bgFlow'),
        obstacle: document.getElementById('loginCard'),
        fixed: true,
    });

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