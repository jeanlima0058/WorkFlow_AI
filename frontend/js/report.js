// Relatório da análise em PDF, gerado no navegador (texto real, selecionável).
// A biblioteca jsPDF só é baixada quando alguém pede o primeiro PDF.
(function () {
    const JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js';
    const JSPDF_SRI = 'sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3';

    const C = {
        blue900: [10, 42, 74],
        blue600: [30, 92, 179],
        blue50: [238, 245, 255],
        gold500: [201, 162, 39],
        gold600: [143, 107, 12],
        ink: [26, 43, 62],
        ink2: [74, 95, 120],
        ink3: [118, 138, 160],
        line: [222, 231, 243],
        warnBg: [253, 246, 225],
        warnLine: [234, 205, 120],
        warnInk: [110, 78, 8],
        ok: [21, 128, 61],
        err: [192, 53, 43],
    };

    let loading = null;
    function loadJsPDF() {
        if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
        if (loading) return loading;
        loading = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = JSPDF_URL;
            s.integrity = JSPDF_SRI;
            s.crossOrigin = 'anonymous';
            s.onload = () => (window.jspdf && window.jspdf.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error('jsPDF indisponível')));
            s.onerror = () => { loading = null; reject(new Error('Não foi possível carregar o gerador de PDF. Verifique sua conexão.')); };
            document.head.appendChild(s);
        });
        return loading;
    }

    // As fontes padrão do PDF só têm caracteres latinos: troca o que não existe nelas.
    const WINANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
    function clean(text) {
        return String(text ?? '')
            .replace(/\r\n?/g, '\n')
            .replace(/[‐‑‒−]/g, '-')
            .replace(/[←-⇿]/g, '->')
            .replace(/[≤]/g, '<=').replace(/[≥]/g, '>=')
            .replace(/[   ]/g, ' ')
            .replace(/[▪-●•⁃]/g, '•')
            .replace(/[^\n\x20-\x7E¡-ÿ]/g, ch => (WINANSI_EXTRA.includes(ch) ? ch : ''));
    }

    const isEmpty = (t) => !t || /^\s*(n[ãa]o identificad[oa]|nenhum|n\/?a)\b/i.test(String(t).trim());

    function splitKeywords(raw) {
        return String(raw || '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean).slice(0, 18);
    }

    function formatDate(iso) {
        const d = iso ? new Date(iso) : new Date();
        return d.toLocaleString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    async function download(data, fileName, preparedBy) {
        const JsPDF = await loadJsPDF();
        const doc = new JsPDF({ unit: 'mm', format: 'a4' });
        const W = 210, H = 297, M = 18, CW = W - M * 2, BOTTOM = H - 20;
        let y = 0;

        const font = (size, style = 'normal', color = C.ink) => {
            doc.setFont('helvetica', style);
            doc.setFontSize(size);
            doc.setTextColor(...color);
        };
        const lineH = (size, factor = 1.45) => size * 0.3528 * factor;

        function newPage() {
            doc.addPage();
            y = M + 6;
        }
        function ensure(h) {
            if (y + h > BOTTOM) newPage();
        }

        // Texto com quebra de linha, quebrando página quando precisa.
        function paragraph(text, { size = 10.5, style = 'normal', color = C.ink, x = M, width = CW, gap = 0 } = {}) {
            font(size, style, color);
            const lh = lineH(size);
            clean(text).split('\n').forEach((raw, idx, arr) => {
                const bullet = /^\s*[-•*]\s+/.test(raw);
                const content = bullet ? raw.replace(/^\s*[-•*]\s+/, '') : raw;
                const indent = bullet ? 4.5 : 0;
                const lines = content.trim() ? doc.splitTextToSize(content.trim(), width - indent) : [''];
                lines.forEach((ln, i) => {
                    ensure(lh);
                    if (bullet && i === 0) {
                        doc.setFillColor(...C.gold500);
                        doc.circle(x + 1.3, y - lh * 0.32, 0.75, 'F');
                    }
                    doc.text(ln, x + indent, y);
                    y += lh;
                });
                if (!content.trim() && idx < arr.length - 1) y += lh * 0.15;
            });
            y += gap;
        }

        // ---------- Cabeçalho ----------
        doc.setFillColor(...C.blue600);
        doc.roundedRect(M, 14, 9, 9, 2.2, 2.2, 'F');
        doc.setFillColor(255, 255, 255);
        [[2.2, 3.4], [4.1, 5.6], [6.0, 4.2]].forEach(([dx, h]) => doc.roundedRect(M + dx, 14 + 7.2 - h, 1.3, h, 0.4, 0.4, 'F'));
        doc.setFillColor(...C.gold500);
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(0.6);
        doc.circle(M + 9, 14, 1.7, 'FD');

        font(13, 'bold', C.blue900);
        doc.text('WorkFlow', M + 12.5, 20.6);
        const wf = doc.getTextWidth('WorkFlow ');
        font(13, 'bold', C.gold600);
        doc.text('AI', M + 12.5 + wf, 20.6);

        font(8.5, 'bold', C.ink3);
        doc.text('RELATÓRIO DE ANÁLISE', W - M, 17.6, { align: 'right' });
        font(8.5, 'normal', C.ink3);
        doc.text(clean(formatDate(data.data_processamento)), W - M, 22, { align: 'right' });

        doc.setDrawColor(...C.gold500);
        doc.setLineWidth(0.5);
        doc.line(M, 28, W - M, 28);
        y = 40;

        // ---------- Título ----------
        const titulo = isEmpty(data.tipo_documento) ? 'Documento analisado' : data.tipo_documento;
        font(19, 'bold', C.blue900);
        doc.splitTextToSize(clean(titulo), CW).forEach(ln => { doc.text(ln, M, y); y += lineH(19, 1.2); });
        y += 1;

        if (fileName) {
            font(9.5, 'normal', C.ink3);
            doc.splitTextToSize(clean(`Arquivo: ${fileName}`), CW).forEach(ln => { doc.text(ln, M, y); y += lineH(9.5); });
        }
        y += 4;

        // ---------- Ficha ----------
        const conf = Math.max(0, Math.min(1, Number(data.confianca) || 0));
        const confColor = conf >= 0.8 ? C.ok : conf >= 0.5 ? C.gold600 : C.err;
        const confLabel = conf >= 0.8 ? 'alta' : conf >= 0.5 ? 'média' : 'baixa';
        const fichas = [
            ['CATEGORIA', isEmpty(data.categoria) ? '—' : data.categoria],
            ['PREPARADO POR', preparedBy || '—'],
            ['CONFIANÇA DA IA', `${Math.round(conf * 100)}% (${confLabel})`],
        ];
        const colW = CW / 3;
        doc.setFillColor(...C.blue50);
        doc.roundedRect(M, y, CW, 17, 2.5, 2.5, 'F');
        fichas.forEach(([rotulo, valor], i) => {
            const x = M + 5 + i * colW;
            font(7, 'bold', C.ink3);
            doc.text(rotulo, x, y + 6.2);
            font(10, 'bold', i === 2 ? confColor : C.ink);
            doc.text(doc.splitTextToSize(clean(valor), colW - 8)[0], x, y + 12);
        });
        doc.setFillColor(...C.line);
        doc.roundedRect(M + 5 + 2 * colW, y + 13.6, colW - 12, 1.1, 0.5, 0.5, 'F');
        doc.setFillColor(...confColor);
        doc.roundedRect(M + 5 + 2 * colW, y + 13.6, Math.max(1, (colW - 12) * conf), 1.1, 0.5, 0.5, 'F');
        y += 25;

        // ---------- Seções ----------
        function sectionTitle(text) {
            ensure(16);
            doc.setFillColor(...C.gold500);
            doc.roundedRect(M, y - 3.4, 1.4, 4.4, 0.6, 0.6, 'F');
            font(11.5, 'bold', C.blue900);
            doc.text(text, M + 4, y);
            y += 6.5;
        }

        sectionTitle('Resumo');
        paragraph(data.resumo || 'A IA não gerou um resumo para este documento.', { size: 11, gap: 5 });

        if (!isEmpty(data.alertas)) {
            // Mede o bloco antes de desenhar o fundo amarelo.
            font(10, 'normal');
            const linhas = clean(data.alertas).split('\n').reduce((n, l) => n + Math.max(1, doc.splitTextToSize(l || ' ', CW - 14).length), 0);
            const altura = 11 + linhas * lineH(10) + 3;
            if (altura < BOTTOM - M) ensure(altura);
            const topo = y;
            doc.setFillColor(...C.warnBg);
            doc.setDrawColor(...C.warnLine);
            doc.setLineWidth(0.3);
            doc.roundedRect(M, topo, CW, Math.min(altura, BOTTOM - topo), 2.5, 2.5, 'FD');
            doc.setFillColor(...C.gold500);
            doc.triangle(M + 5, topo + 8, M + 7.2, topo + 4.2, M + 9.4, topo + 8, 'F');
            font(10.5, 'bold', C.warnInk);
            doc.text('Pontos de atenção', M + 12, topo + 7.4);
            y = topo + 13;
            paragraph(data.alertas, { size: 10, color: C.warnInk, x: M + 7, width: CW - 14 });
            y = Math.max(y, topo + altura) + 6;
        }

        [
            ['Informações principais', data.informacoes_principais],
            ['Insights', data.insights],
            ['Recomendações', data.recomendacoes],
        ].forEach(([titulo, texto]) => {
            if (isEmpty(texto)) return;
            sectionTitle(titulo);
            paragraph(texto, { size: 10.5, gap: 5 });
        });

        const palavras = splitKeywords(data.palavras_chave);
        if (palavras.length) {
            sectionTitle('Palavras-chave');
            font(9, 'normal', C.blue600);
            let x = M;
            const h = 6.2;
            ensure(h + 2);
            palavras.forEach(p => {
                const t = clean(p);
                const w = Math.min(doc.getTextWidth(t) + 7, CW);
                if (x + w > W - M) { x = M; y += h + 2.2; ensure(h + 2); }
                doc.setFillColor(...C.blue50);
                doc.setDrawColor(...C.line);
                doc.setLineWidth(0.25);
                doc.roundedRect(x, y - 4.3, w, h, 3, 3, 'FD');
                font(9, 'normal', C.blue600);
                doc.text(doc.splitTextToSize(t, CW - 7)[0], x + 3.5, y);
                x += w + 2.2;
            });
            y += h + 4;
        }

        if (data.instrucao) {
            ensure(14);
            sectionTitle('Instrução usada na análise');
            paragraph(`"${data.instrucao}"`, { size: 10, style: 'italic', color: C.ink2, gap: 3 });
        }

        // ---------- Rodapé em todas as páginas ----------
        const total = doc.getNumberOfPages();
        for (let i = 1; i <= total; i++) {
            doc.setPage(i);
            doc.setDrawColor(...C.line);
            doc.setLineWidth(0.3);
            doc.line(M, H - 13, W - M, H - 13);
            font(7.5, 'normal', C.ink3);
            doc.text('Gerado pelo WorkFlow AI. Análise feita por inteligência artificial: confira as informações importantes no documento original.', M, H - 8.5, { maxWidth: CW - 22 });
            doc.text(`Página ${i} de ${total}`, W - M, H - 8.5, { align: 'right' });
        }

        doc.setProperties({ title: clean(`Relatório de análise - ${titulo}`), creator: 'WorkFlow AI', author: clean(preparedBy || '') });
        const base = (fileName || 'documento').replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '_').slice(0, 60) || 'documento';
        doc.save(`relatorio-${base}.pdf`);
    }

    window.WorkflowReport = { download };
})();
