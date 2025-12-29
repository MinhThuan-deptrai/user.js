// ==UserScript==
// @name         Discord Auto Register - Enhanced UI v14
// @namespace    http://tampermonkey.net/
// @version      14.0
// @description  Tự động tạo và verify tài khoản Discord với UI cải tiến
// @match        https://discord.com/register*
// @match        https://discord.com/channels/*
// @match        https://discord.com/verify*
// @grant        GM_xmlhttpRequest
// @connect      email.devtai.net
// @connect      localhost
// @connect      127.0.0.1
// @connect      click.discord.com
// ==/UserScript==

(async () => {
    'use strict';

    const CFG = {
        SERVER: 'http://localhost:5000',
        PASS: '1010101',
        API: 'https://email.devtai.net/api',
        DOMAINS: ['epmtyfl.me', 'sptech.io.vn'],
        INTERVAL: 3000,
        MAX_RETRY: 30,
        VERIFY_TIMEOUT: 90000
    };

    const state = {
        email: '',
        user: '',
        count: 0,
        checking: false,
        panelOpen: true,
        verifyTimer: null
    };

    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const $ = s => document.querySelector(s);
    const $$ = s => document.querySelectorAll(s);

    // ==================== TOAST SYSTEM ====================
    const makeToastContainer = () => {
        if ($('#toast-container')) return;

        const div = document.createElement('div');
        div.id = 'toast-container';
        div.style.cssText = `
            position: fixed;
            top: 80px;
            right: 20px;
            z-index: 999999;
            display: flex;
            flex-direction: column;
            gap: 12px;
            align-items: flex-end;
            font-family: 'Inter', 'Segoe UI', sans-serif;
            pointer-events: none;
        `;
        document.body.appendChild(div);
    };

    const toast = (msg, color = 'linear-gradient(135deg,#667eea,#764ba2)', dur = 4000) => {
        makeToastContainer();

        const el = document.createElement('div');
        el.style.cssText = `
            background: ${color};
            color: #fff;
            padding: 12px 20px;
            border-radius: 12px;
            font-weight: 600;
            font-size: 13px;
            box-shadow:
                0 8px 24px rgba(0,0,0,.3),
                0 0 0 1px rgba(255,255,255,.1) inset;
            opacity: 0;
            transform: translateX(400px);
            transition: all .4s cubic-bezier(0.68, -0.55, 0.265, 1.55);
            pointer-events: auto;
            cursor: pointer;
            min-width: 260px;
        `;

        el.innerHTML = `<div style="position: relative; z-index: 1;">${msg}</div>`;

        el.onclick = () => {
            el.style.opacity = '0';
            el.style.transform = 'translateX(400px)';
            setTimeout(() => el.remove(), 300);
        };

        $('#toast-container').appendChild(el);

        requestAnimationFrame(() => {
            el.style.opacity = '1';
            el.style.transform = 'translateX(0)';
        });

        setTimeout(() => {
            el.style.opacity = '0';
            el.style.transform = 'translateX(400px)';
            setTimeout(() => el.remove(), 400);
        }, dur);
    };

    const info = msg => toast(msg, 'linear-gradient(135deg,#3b82f6,#60a5fa)');
    const success = msg => toast(msg, 'linear-gradient(135deg,#10b981,#34d399)');
    const error = msg => toast(msg, 'linear-gradient(135deg,#ef4444,#f87171)');
    const warn = msg => toast(msg, 'linear-gradient(135deg,#f59e0b,#fbbf24)');

    // ==================== API HELPERS ====================
    const api = (method, url, data) => new Promise(resolve => {
        GM_xmlhttpRequest({
            method,
            url,
            headers: { 'Content-Type': 'application/json' },
            data: data ? JSON.stringify(data) : undefined,
            timeout: 15000,
            onload: r => {
                try {
                    resolve({ ok: r.status === 200, data: JSON.parse(r.responseText), status: r.status });
                } catch {
                    resolve({ ok: false, status: r.status });
                }
            },
            onerror: () => resolve({ ok: false }),
            ontimeout: () => resolve({ ok: false })
        });
    });

    // ==================== GENERATORS ====================
    const genUsername = () => `anhhoaidzzvl_${Date.now()}_${Math.floor(Math.random() * 10000)}`;

    const genEmail = () => {
        const d = CFG.DOMAINS[~~(Math.random() * CFG.DOMAINS.length)];
        const s = Array(10).fill().map(() => 'abcdefghijklmnopqrstuvwxyz0123456789'[~~(Math.random() * 36)]).join('');
        const p = ~~(Math.random() * (s.length + 1));
        return `${s.slice(0, p)}hmk${Date.now().toString().slice(-4)}${s.slice(p)}@${d}`;
    };

    // ==================== TOKEN EXTRACTION ====================
    const getToken = () => {
        try {
            const t = (webpackChunkdiscord_app.push([[''], {}, e => { m = []; for (let c in e.c) m.push(e.c[c]); }]), m)
                .find(m => m?.exports?.default?.getToken !== void 0).exports.default.getToken();
            if (t) return t;
        } catch { }

        for (let k in localStorage) {
            if (k.includes('token')) {
                const v = localStorage[k];
                if (typeof v === 'string' && v.length > 50) return v.replace(/"/g, '');
            }
        }
        return null;
    };

    // ==================== EMAIL LINK EXTRACTION ====================
    const extractLink = (txt, html) => {
        // Tìm link trong text
        const patterns = [
            /https:\/\/click\.discord\.com\/ls\/click\?upn=[^\s\n\r]+/g,
            /https:\/\/discord\.com\/verify[^\s\n\r]*/g
        ];

        for (let pattern of patterns) {
            const m = txt.match(pattern);
            if (m && m[0]) return m[0];
        }

        // Tìm link trong HTML
        const htmlPatterns = [
            /href=["'](https:\/\/click\.discord\.com\/ls\/click\?upn=[^"']+)["']/,
            /href=["'](https:\/\/discord\.com\/verify[^"']+)["']/
        ];

        for (let pattern of htmlPatterns) {
            const m = html.match(pattern);
            if (m && m[1]) return m[1].replace(/&amp;/g, '&');
        }

        return null;
    };

    // ==================== EMAIL CHECKING ====================
    const checkEmail = async () => {
        if (state.checking || !state.email) return;
        state.checking = true;
        state.count++;

        updatePanel();
        info(`🔍 Kiểm tra email lần ${state.count}/${CFG.MAX_RETRY}...`);

        try {
            const r = await api('GET', `${CFG.API}/email/${state.email}`);

            if (r.ok && r.data?.length > 0) {
                const msg = r.data.find(m => {
                    const from = (m.fromAddress || '').toLowerCase();
                    const subj = (m.subject || '').toLowerCase();
                    return from.includes('discord') && (subj.includes('verify') || subj.includes('xác'));
                });

                if (msg) {
                    success('📬 Tìm thấy email từ Discord!');
                    const full = await api('GET', `${CFG.API}/inbox/${msg.id}`);

                    if (full.ok) {
                        const link = extractLink(
                            full.data.textContent || '',
                            full.data.htmlContent || ''
                        );

                        if (link) {
                            success('🔗 Tìm thấy link verify!');

                            // Lấy token và lưu thông tin
                            let token = getToken();
                            for (let i = 0; !token && i < 5; i++) {
                                await sleep(300);
                                token = getToken();
                            }

                            if (token) {
                                await api('POST', `${CFG.SERVER}/api/save-token`, {
                                    email: state.email,
                                    username: state.user,
                                    password: CFG.PASS,
                                    token,
                                    verified: false
                                });
                            }

                            // Chuẩn bị verify
                            localStorage.setItem('v_prev', window.location.href);
                            localStorage.setItem('v_progress', 'true');
                            localStorage.setItem('v_email', state.email);
                            localStorage.setItem('v_user', state.user);

                            info('🚀 Đang chuyển đến trang verify...');
                            await sleep(1000);
                            window.location.href = link;
                            return;
                        }
                    }
                }
            }

            // Retry nếu chưa đến giới hạn
            if (state.count < CFG.MAX_RETRY) {
                setTimeout(checkEmail, CFG.INTERVAL);
            } else {
                error('❌ Hết thời gian chờ email verify!');
                warn('💡 Bạn có thể thử lại sau hoặc tạo tài khoản mới');
            }
        } catch (err) {
            console.error('Check email error:', err);
            if (state.count < CFG.MAX_RETRY) {
                setTimeout(checkEmail, CFG.INTERVAL);
            }
        } finally {
            state.checking = false;
            updatePanel();
        }
    };

    // ==================== FORM FILLING ====================
    const setInput = (el, val) => {
        if (!el) return;
        const desc = Object.getOwnPropertyDescriptor(el.__proto__, 'value');
        if (desc?.set) {
            desc.set.call(el, val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }
    };

    const selectDD = async (sel, txt) => {
        const dd = $(sel);
        if (!dd) return false;

        dd.click();
        await sleep(600);

        const opts = Array.from($$('div[role="option"]'));
        const opt = opts.find(o => {
            const t = o.textContent.trim().toLowerCase();
            const target = txt.toLowerCase();
            return t === target || t.includes(target);
        });

        if (opt) {
            opt.click();
            await sleep(200);
            return true;
        }

        // Click lại để đóng dropdown nếu không tìm thấy
        dd.click();
        return false;
    };

    const fillDOB = async () => {
        const day = 1 + ~~(Math.random() * 28);
        const month = 1 + ~~(Math.random() * 12);
        const year = 1990 + ~~(Math.random() * 16);

        info('📅 Đang điền ngày sinh...');

        await selectDD('div[aria-label="Ngày"]', day.toString());
        await sleep(400);
        await selectDD('div[aria-label="Tháng"]', `tháng ${month}`);
        await sleep(400);
        await selectDD('div[aria-label="Năm"]', year.toString());
        await sleep(400);

        success('✅ Đã điền ngày sinh!');
    };

    // ==================== REGISTRATION ====================
    const startReg = async () => {
        try {
            state.email = genEmail();
            state.user = genUsername();
            localStorage.setItem('p_email', state.email);
            localStorage.setItem('p_user', state.user);

            updatePanel();

            info('🎯 Bắt đầu điền form đăng ký...');
            await sleep(500);

            const emailInput = $('input[type="email"]');
            const displayInput = $('input[aria-label="Tên hiển thị"]');
            const usernameInput = $('input[aria-label="Tên đăng nhập"]');
            const passwordInput = $('input[aria-label="Mật khẩu"]');

            if (!emailInput || !displayInput || !usernameInput || !passwordInput) {
                error('❌ Không tìm thấy form đăng ký!');
                return;
            }

            setInput(emailInput, state.email);
            await sleep(300);
            setInput(displayInput, 'Van Hoai');
            await sleep(300);
            setInput(usernameInput, state.user);
            await sleep(300);
            setInput(passwordInput, CFG.PASS);
            await sleep(500);

            await fillDOB();

            success('✅ Form đã được điền! Nhấn "Tiếp tục" để đăng ký');
            warn('⚠️ Sau khi đăng ký, hệ thống sẽ tự động check email verify');
        } catch (err) {
            error('❌ Lỗi khi điền form: ' + err.message);
        }
    };

    // ==================== CLEAR DATA ====================
    const clearData = async () => {
        info('🧹 Đang xóa dữ liệu cũ...');

        localStorage.clear();
        sessionStorage.clear();

        document.cookie.split(';').forEach(c => {
            const n = c.split('=')[0].trim();
            document.cookie = `${n}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=.discord.com`;
            document.cookie = `${n}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
        });

        if (window.indexedDB) {
            try {
                const dbs = await window.indexedDB.databases();
                await Promise.all(dbs.map(db => db.name ? window.indexedDB.deleteDatabase(db.name) : null));
            } catch { }
        }

        success('✨ Đã xóa dữ liệu cũ!');
    };

    const newAcc = async () => {
        await clearData();
        localStorage.removeItem('v_done');
        localStorage.removeItem('v_progress');
        info('🔄 Đang chuyển đến trang đăng ký...');
        await sleep(500);
        window.location.href = 'https://discord.com/register';
    };

    // ==================== VERIFICATION ====================
    const verify = async () => {
        if (localStorage.getItem('v_progress') !== 'true') return;

        const email = localStorage.getItem('v_email');
        const user = localStorage.getItem('v_user');
        if (!email) return;

        info('⏳ Đang chờ xác nhận verify...');

        let checkCount = 0;
        const maxChecks = CFG.VERIFY_TIMEOUT / 1000;

        const check = setInterval(async () => {
            checkCount++;
            const txt = document.body.textContent.toLowerCase();

            // Check phone verification requirement
            if (txt.includes('phone') || txt.includes('điện thoại') || txt.includes('số điện thoại')) {
                clearInterval(check);
                error('📱 Tài khoản yêu cầu xác minh điện thoại. Bỏ qua!');

                localStorage.removeItem('v_progress');
                localStorage.removeItem('v_email');
                localStorage.removeItem('v_user');
                localStorage.removeItem('p_email');
                localStorage.removeItem('p_user');

                setTimeout(() => {
                    window.location.href = 'https://discord.com/channels/@me';
                }, 2000);
                return;
            }

            // Check successful verification
            if (txt.includes('đã được xác nhận') || txt.includes('verified') ||
                txt.includes('tiếp tục') || txt.includes('continue')) {
                clearInterval(check);

                success('🎉 Verify thành công!');

                await api('POST', `${CFG.SERVER}/api/update-verified`, {
                    email,
                    username: user,
                    password: CFG.PASS,
                    verified: true
                });

                localStorage.setItem('v_done', 'true');
                localStorage.removeItem('v_progress');
                localStorage.removeItem('v_email');
                localStorage.removeItem('v_user');

                const prev = localStorage.getItem('v_prev') || 'https://discord.com/channels/@me';
                localStorage.removeItem('v_prev');

                await sleep(1500);
                window.location.href = prev;
            }

            // Timeout
            if (checkCount >= maxChecks) {
                clearInterval(check);
                error('⏱️ Hết thời gian chờ verify!');
            }
        }, 1000);
    };

    // ==================== CHANNELS PAGE ====================
    const channels = async () => {
        if (localStorage.getItem('v_done') === 'true') {
            success('✅ Tài khoản đã được verify!');
            setTimeout(() => {
                localStorage.removeItem('v_done');
            }, 3000);
            return;
        }

        const email = localStorage.getItem('p_email') || localStorage.getItem('v_email');
        const user = localStorage.getItem('p_user') || localStorage.getItem('v_user');

        if (!email) return;

        state.email = email;
        state.user = user;
        state.count = 0;
        state.checking = false;

        info('🔍 Bắt đầu kiểm tra email verify...');
        setTimeout(checkEmail, 2000);
    };

    // ==================== PANEL UI ====================
    const updatePanel = () => {
        const emailEl = $('#em-display');
        const userEl = $('#us-display');
        const statusEl = $('#status-display');

        if (emailEl) emailEl.textContent = state.email || '-';
        if (userEl) userEl.textContent = state.user || '-';
        if (statusEl) {
            if (state.checking) {
                statusEl.textContent = `Đang check... (${state.count}/${CFG.MAX_RETRY})`;
                statusEl.style.color = '#3b82f6';
            } else if (state.count > 0) {
                statusEl.textContent = `Đã check ${state.count} lần`;
                statusEl.style.color = '#6b7280';
            } else {
                statusEl.textContent = 'Chờ kiểm tra email';
                statusEl.style.color = '#6b7280';
            }
        }
    };

    const togglePanel = () => {
        state.panelOpen = !state.panelOpen;
        const content = $('#panel-content');
        const toggle = $('#panel-toggle');

        if (state.panelOpen) {
            content.style.maxHeight = '500px';
            content.style.opacity = '1';
            content.style.padding = '15px';
            toggle.innerHTML = '▼';
        } else {
            content.style.maxHeight = '0';
            content.style.opacity = '0';
            content.style.padding = '0 15px';
            toggle.innerHTML = '▲';
        }
    };

    const panel = () => {
        if ($('#control-panel')) return;

        const p = document.createElement('div');
        const isC = location.pathname.includes('/channels/');

        p.id = 'control-panel';
        p.innerHTML = `
            <div id="panel-header" style="
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 10px 16px;
                background: linear-gradient(135deg, #667eea, #764ba2);
                border-radius: 14px 14px 0 0;
                cursor: pointer;
                user-select: none;
            ">
                <div style="
                    font-size: 14px;
                    font-weight: 700;
                    color: #fff;
                    text-shadow: 0 2px 4px rgba(0,0,0,.3);
                    display: flex;
                    align-items: center;
                    gap: 8px;
                ">
                    <span style="font-size: 18px;">🎄</span>
                    <span>Van Hoai Tool</span>
                </div>
                <button id="panel-toggle" style="
                    background: rgba(255,255,255,.2);
                    border: 1px solid rgba(255,255,255,.3);
                    color: #fff;
                    width: 26px;
                    height: 26px;
                    border-radius: 7px;
                    cursor: pointer;
                    font-size: 13px;
                    font-weight: bold;
                    transition: all .3s;
                    backdrop-filter: blur(10px);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                ">▼</button>
            </div>
            <div id="panel-content" style="
                max-height: 500px;
                opacity: 1;
                overflow: hidden;
                transition: all .4s cubic-bezier(0.68, -0.55, 0.265, 1.55);
                padding: 15px;
                background: rgba(255,255,255,.96);
                border-radius: 0 0 14px 14px;
                backdrop-filter: blur(20px);
            ">
                ${isC ? `
                    <div style="
                        background: linear-gradient(135deg,#10b981,#34d399);
                        padding: 12px 14px;
                        border-radius: 12px;
                        margin-bottom: 12px;
                        color: #fff;
                        box-shadow: 0 4px 16px rgba(16,185,129,.3);
                        font-size: 12px;
                    ">
                        <div style="margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
                            <strong>📧</strong>
                            <span id="em-display" style="opacity: 0.95; word-break: break-all; flex: 1;">-</span>
                        </div>
                        <div style="margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
                            <strong>👤</strong>
                            <span id="us-display" style="opacity: 0.95;">-</span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 6px; font-size: 11px;">
                            <strong>📊</strong>
                            <span id="status-display" style="opacity: 0.9;">Chờ kiểm tra</span>
                        </div>
                    </div>
                    <button id="btn-start" style="
                        width: 100%;
                        padding: 12px;
                        background: linear-gradient(135deg,#3b82f6,#60a5fa);
                        color: #fff;
                        border: none;
                        border-radius: 12px;
                        font-size: 13px;
                        font-weight: 700;
                        cursor: pointer;
                        box-shadow: 0 4px 12px rgba(59,130,246,.4);
                        transition: all .3s;
                        border: 1px solid rgba(255,255,255,.3);
                        margin-bottom: 8px;
                    ">
                        🔄 Tạo Tài Khoản Mới
                    </button>
                    <button id="btn-recheck" style="
                        width: 100%;
                        padding: 10px;
                        background: linear-gradient(135deg,#f59e0b,#fbbf24);
                        color: #fff;
                        border: none;
                        border-radius: 12px;
                        font-size: 12px;
                        font-weight: 700;
                        cursor: pointer;
                        box-shadow: 0 4px 12px rgba(245,158,11,.4);
                        transition: all .3s;
                        border: 1px solid rgba(255,255,255,.3);
                    ">
                        🔍 Kiểm Tra Lại Email
                    </button>
                ` : `
                    <button id="btn-start" style="
                        width: 100%;
                        padding: 12px;
                        background: linear-gradient(135deg,#3b82f6,#60a5fa);
                        color: #fff;
                        border: none;
                        border-radius: 12px;
                        font-size: 13px;
                        font-weight: 700;
                        cursor: pointer;
                        box-shadow: 0 4px 12px rgba(59,130,246,.4);
                        transition: all .3s;
                        border: 1px solid rgba(255,255,255,.3);
                    ">
                        🦖 Bắt Đầu Đăng Ký
                    </button>
                `}
            </div>
        `;

        p.style.cssText = `
            position: fixed;
            top: 15px;
            right: 15px;
            z-index: 999998;
            font-family: 'Inter', 'Segoe UI', sans-serif;
            width: 300px;
            box-shadow:
                0 12px 48px rgba(0,0,0,.25),
                0 0 0 1px rgba(255,255,255,.1) inset;
            border-radius: 14px;
            overflow: hidden;
            transition: all .4s cubic-bezier(0.68, -0.55, 0.265, 1.55);
        `;

        if (!$('#panel-animations')) {
            const style = document.createElement('style');
            style.id = 'panel-animations';
            style.textContent = `
                #panel-toggle:hover {
                    background: rgba(255,255,255,.35);
                    transform: scale(1.15);
                }
                #btn-start:hover, #btn-recheck:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 6px 20px rgba(59,130,246,.6);
                }
                #btn-start:active, #btn-recheck:active {
                    transform: translateY(0);
                }
            `;
            document.head.appendChild(style);
        }

        document.body.appendChild(p);

        $('#panel-header').addEventListener('click', togglePanel);
        $('#panel-toggle').addEventListener('click', (e) => {
            e.stopPropagation();
            togglePanel();
        });

        if (isC) {
            const emailDisplay = localStorage.getItem('p_email') || localStorage.getItem('v_email') || '-';
            const userDisplay = localStorage.getItem('p_user') || localStorage.getItem('v_user') || '-';
            $('#em-display').textContent = emailDisplay;
            $('#us-display').textContent = userDisplay;
            $('#btn-start').addEventListener('click', newAcc);

            const recheckBtn = $('#btn-recheck');
            if (recheckBtn) {
                recheckBtn.addEventListener('click', () => {
                    if (state.checking) {
                        warn('⚠️ Đang kiểm tra, vui lòng đợi...');
                        return;
                    }
                    state.count = 0;
                    state.checking = false;
                    checkEmail();
                });
            }
        } else {
            $('#btn-start').addEventListener('click', startReg);
        }

        updatePanel();
    };

    // ==================== INITIALIZATION ====================
    const init = () => {
        const path = location.pathname;

        if (path.includes('/register')) {
            setTimeout(panel, 1000);
        } else if (path.includes('/verify')) {
            verify();
        } else if (path.includes('/channels')) {
            setTimeout(panel, 1000);
            channels();
        }
    };

    init();
})();