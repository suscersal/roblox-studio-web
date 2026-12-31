// AI assistant: a chat panel styled like the editor (palette #1d1d1f/#2c2c2e/#454547/#0a84ff,
// --fs/--bs scales). A self-contained file: it adds the «🤖 AI» button to the top bar
// and its own styles. Backend — /api/assistant/* in app.py (any OpenAI-compatible provider,
// the key is stored on the server). The language (en/ru) comes from the editor (LANG), otherwise from the browser.
(function () {
    'use strict';

    const DICT = {
        en: {
            title: '🤖 Assistant',
            btn_title: 'AI assistant',
            settings: 'Settings',
            clear: 'Clear chat',
            close: 'Close',
            diag: 'Network diagnostics',
            diag_running: 'Checking DNS, TCP and TLS from this APK…',
            diag_failed: 'Network diagnostics failed: {msg}',
            provider: 'Provider',
            url_aria: 'API address',
            url_ph: 'API address (…/v1)',
            key_ph: 'API key (not needed for Ollama)',
            key_saved_ph: 'Key saved (enter a new one to replace it)',
            model_aria: 'Model',
            model_ph: 'Model',
            list: 'List',
            save: 'Save',
            clrkey: 'Remove key',
            saved: 'Saved',
            key_removed: 'Key removed',
            error: 'Error',
            no_model: 'no model selected',
            loading_models: 'Loading model list…',
            models_n: 'Models: {n}. Start typing the name in the “Model” field.',
            models_fail: 'Failed: {msg}',
            no_server: 'Could not reach the server: {msg}',
            ctx: 'Send the selected object and the open script',
            opts: 'Options',
            shot: 'Send a scene screenshot (needs a vision model)',
            shot_fail: 'Could not capture the scene — sent without a screenshot.',
            input_ph: 'Ask about a script or an object…',
            send: 'Send',
            empty: 'Ask about the open script or the selected object. The assistant sees them while the checkbox below is on.',
            copy: 'copy',
            copied: 'copied',
            err_prefix: 'Error: {msg}',
            empty_reply: '(empty reply — try another model)',
            thinking: '💭 thinking…',
            patch_prep: '⚙ preparing patch…',
            ctx_obj: 'Selected object: ref={ref}, {name} ({cls}), properties: {props}',
            ctx_script: 'Open script {name} ({cls}):',
            ctx_scene: 'Workspace objects (ref: name, class):',
            auto: 'Apply scene changes automatically',
            act_title: 'Scene changes',
            act_prep: '⚙ preparing scene changes…',
            act_apply: 'Apply',
            act_undo: 'Undo',
            act_applied: '✓ Applied: {n}',
            act_reverted: '↩ Reverted',
            act_failed: '✕ Failed: {msg}',
            act_wait: 'Needs your confirmation (it deletes objects).',
            act_bad_json: 'Could not read the actions block: {msg}',
            act_no_ref: 'object ref={ref} not found',
            act_bad: 'invalid action: {what}',
            act_protected: 'cannot delete a service or system object',
            act_set: '{name} [{ref}]: {prop} → {val}',
            act_create: '+ {cls} “{name}”',
            act_delete: '✕ delete {name} [{ref}]',
            custom_addr: 'Custom address',
            ollama: 'Ollama (local)',
            lines: 'lines',
            meter: 'Context',
            meter_tip: 'System {s} · editor {e} · history {h} · input {i}\n{used} of {win} tokens (estimate)',
            meter_assumed: 'Model window is unknown, assuming {win} tokens.',
            meter_trunc: 'Editor context was shortened to fit.',
            meter_drop: 'Old messages left out of the request: {n}.',
            meter_full: 'Almost full — clear the chat (🗑).',
            act_play: '▶ Run the game{sec}',
            act_stop: '⏹ Stop the game',
            act_play_fail: 'The game did not start',
            act_nofn: 'Play/Stop is not available here',
            sec_u: 's',
            run_on: '▶ Game is running…',
            run_done: '■ Game stopped. Errors: {e}, warnings: {w}',
            run_clean: '■ Game stopped, no errors',
            btn_fix: '🛠 Ask AI to fix',
            btn_out: '📋 Send output to AI',
            autofix: 'Auto-fix errors (up to 2 tries)',
            mcp: 'MCP tools (Roblox Assistant only)',
            mcp_ph: 'MCP servers (JSON)',
            mcp_ask: 'Run MCP tool {name}?\n{args}',
            ctx_output: 'Game output ({state}; E = error, W = warning, P = print):',
            st_running: 'running',
            st_stopped: 'stopped',
            fix_json:
                'The rbx-actions block could not be read: {msg}\nResend the complete corrected block. Inside JSON strings newlines must be written as \\n and quotes as \\".',
            fix_run:
                'The patch failed: {msg}\nDone before the error: {done}. Do not repeat what is done; send a corrected block for the rest.',
            fix_out: 'I ran the game. Errors: {e}, warnings: {w}.\n{lines}\nFind the cause and fix it.',
            note_fixed:
                '⚠ The actions block had formatting problems and was repaired automatically — check it before applying.',
            note_cut: '⚠ The reply was cut off: {n} complete actions recovered, the rest is lost.',
            q4: 'Game errors',
            q4p: 'Look at the game output in the context. Find the cause of the errors and fix them.',
            q1: 'Explain the script',
            q1p: 'Explain what the open script does, step by step.',
            q2: 'Find the bug',
            q2p: 'Find bugs in the open script and show the fixed code.',
            q3: 'Simplify the code',
            q3p: 'Simplify and optimize the open script and explain what you changed.',
        },
        ru: {
            title: '🤖 Ассистент',
            btn_title: 'ИИ-ассистент',
            settings: 'Настройки',
            clear: 'Очистить чат',
            close: 'Закрыть',
            diag: 'Диагностика сети',
            diag_running: 'Проверяю DNS, TCP и TLS прямо из APK…',
            diag_failed: 'Ошибка диагностики сети: {msg}',
            provider: 'Провайдер',
            url_aria: 'Адрес API',
            url_ph: 'Адрес API (…/v1)',
            key_ph: 'API-ключ (не нужен для Ollama)',
            key_saved_ph: 'Ключ сохранён (введи новый, чтобы заменить)',
            model_aria: 'Модель',
            model_ph: 'Модель',
            list: 'Список',
            save: 'Сохранить',
            clrkey: 'Удалить ключ',
            saved: 'Сохранено',
            key_removed: 'Ключ удалён',
            error: 'Ошибка',
            no_model: 'модель не выбрана',
            loading_models: 'Загружаю список моделей…',
            models_n: 'Моделей: {n}. Начни вводить название в поле «Модель».',
            models_fail: 'Не получилось: {msg}',
            no_server: 'Не удалось связаться с сервером: {msg}',
            ctx: 'Передавать выбранный объект и открытый скрипт',
            opts: 'Настройки отправки',
            shot: 'Передавать скриншот сцены (нужна модель с картинками)',
            shot_fail: 'Не удалось снять сцену — отправлено без скриншота.',
            input_ph: 'Спроси про скрипт или объект…',
            send: 'Отправить',
            empty: 'Спроси про открытый скрипт или выбранный объект. Ассистент видит их, пока включена галочка внизу.',
            copy: 'копировать',
            copied: 'скопировано',
            err_prefix: 'Ошибка: {msg}',
            empty_reply: '(пустой ответ — попробуй другую модель)',
            thinking: '💭 думаю…',
            patch_prep: '⚙ формирую патч…',
            ctx_obj: 'Выбран объект: ref={ref}, {name} ({cls}), свойства: {props}',
            ctx_script: 'Открыт скрипт {name} ({cls}):',
            ctx_scene: 'Объекты Workspace (ref: имя, класс):',
            auto: 'Применять изменения сцены автоматически',
            act_title: 'Изменения сцены',
            act_prep: '⚙ готовлю изменения сцены…',
            act_apply: 'Применить',
            act_undo: 'Отменить',
            act_applied: '✓ Применено: {n}',
            act_reverted: '↩ Отменено',
            act_failed: '✕ Не получилось: {msg}',
            act_wait: 'Нужно твоё подтверждение (удаляются объекты).',
            act_bad_json: 'Не удалось прочитать блок действий: {msg}',
            act_no_ref: 'объект ref={ref} не найден',
            act_bad: 'некорректное действие: {what}',
            act_protected: 'нельзя удалять сервисы и системные объекты',
            act_set: '{name} [{ref}]: {prop} → {val}',
            act_create: '+ {cls} «{name}»',
            act_delete: '✕ удалить {name} [{ref}]',
            custom_addr: 'Свой адрес',
            ollama: 'Ollama (локально)',
            lines: 'строк',
            meter: 'Контекст',
            meter_tip: 'Система {s} · редактор {e} · история {h} · ввод {i}\n{used} из {win} токенов (оценка)',
            meter_assumed: 'Окно модели неизвестно, принято {win} токенов.',
            meter_trunc: 'Контекст редактора сокращён, чтобы поместиться.',
            meter_drop: 'Старые сообщения не попадают в запрос: {n}.',
            meter_full: 'Почти заполнен — очисти чат (🗑).',
            act_play: '▶ Запустить игру{sec}',
            act_stop: '⏹ Остановить игру',
            act_play_fail: 'Игра не запустилась',
            act_nofn: 'Запуск/остановка здесь недоступны',
            sec_u: 'с',
            run_on: '▶ Игра запущена…',
            run_done: '■ Игра остановлена. Ошибок: {e}, предупреждений: {w}',
            run_clean: '■ Игра остановлена, ошибок нет',
            btn_fix: '🛠 Попросить ИИ исправить',
            btn_out: '📋 Отправить вывод ИИ',
            autofix: 'Авто-исправление ошибок (до 2 раз)',
            mcp: 'MCP-инструменты (только Roblox Assistant)',
            mcp_ph: 'MCP-серверы (JSON)',
            mcp_ask: 'Запустить MCP-инструмент {name}?\n{args}',
            ctx_output: 'Вывод игры ({state}; E — ошибка, W — предупреждение, P — print):',
            st_running: 'идёт',
            st_stopped: 'остановлена',
            fix_json:
                'Блок rbx-actions не удалось прочитать: {msg}\nПришли исправленный блок целиком. Внутри строк JSON переводы строк пиши как \\n, кавычки как \\".',
            fix_run:
                'Патч не применился: {msg}\nДо ошибки выполнено: {done}. Не повторяй сделанное — пришли исправленный блок для остального.',
            fix_out: 'Я запустил игру. Ошибок: {e}, предупреждений: {w}.\n{lines}\nНайди причину и исправь.',
            note_fixed:
                '⚠ В блоке действий были ошибки форматирования, он исправлен автоматически — проверь перед применением.',
            note_cut: '⚠ Ответ оборвался: восстановлено полных действий — {n}, остальное потеряно.',
            q4: 'Ошибки игры',
            q4p: 'Посмотри вывод игры в контексте. Найди причину ошибок и исправь их.',
            q1: 'Объясни скрипт',
            q1p: 'Объясни, что делает открытый скрипт, по шагам.',
            q2: 'Найди ошибку',
            q2p: 'Найди ошибки в открытом скрипте и покажи исправленный код.',
            q3: 'Упрости код',
            q3p: 'Упрости и оптимизируй открытый скрипт, объясни что изменил.',
        },
    };
    const L = (() => {
        try {
            if (typeof LANG !== 'undefined' && DICT[LANG]) return LANG;
        } catch (e) {
            /* LANG is not declared yet */
        }
        return 'en';
    })();
    const T = (k, v) => {
        let s = DICT[L][k] != null ? DICT[L][k] : DICT.en[k] != null ? DICT.en[k] : k;
        if (v) for (const x in v) s = s.split('{' + x + '}').join(v[x]);
        return s;
    };
    const HDR = { 'X-Lang': L };

    const PRESETS = [
        ['Roblox Assistant', 'roblox://studio-assistant'],
        ['OpenRouter', 'https://openrouter.ai/api/v1'],
        ['Groq', 'https://api.groq.com/openai/v1'],
        ['Mistral', 'https://api.mistral.ai/v1'],
        [T('ollama'), 'http://localhost:11434/v1'],
        ['Polza.ai', 'https://polza.ai/api/v1'],
        [T('custom_addr'), ''],
    ];
    const QUICK = [
        [T('q1'), T('q1p')],
        [T('q2'), T('q2p')],
        [T('q3'), T('q3p')],
        [T('q4'), T('q4p')],
    ];

    const css = `
#ai-panel{--f:calc(13px*var(--fs,1));--b:calc(30px*var(--bs,1));position:fixed;right:12px;bottom:calc(12px + var(--ai-kb,0px));width:400px;max-width:calc(100vw - 24px);
 height:62vh;max-height:calc(var(--ai-vh,100vh) - 64px);background:#2c2c2e;color:#fff;border:1px solid #454547;border-radius:8px;display:none;
 flex-direction:column;z-index:9000;box-shadow:0 8px 28px rgba(0,0,0,.55);font:var(--f)/1.45 system-ui,sans-serif;overflow:hidden}
#ai-panel.open{display:flex}
#ai-panel *{box-sizing:border-box}
#ai-panel button,#ai-panel input,#ai-panel select,#ai-panel textarea{font:inherit;color:#fff}
#ai-panel button{background:#454547;border:none;border-radius:4px;padding:0 10px;min-height:var(--b);cursor:pointer}
#ai-panel button:hover{background:#59595b}
#ai-panel :focus-visible{outline:2px solid #0a84ff;outline-offset:1px}
#ai-head{display:flex;align-items:center;gap:6px;padding:6px 8px;border-bottom:1px solid #454547;background:#1d1d1f}
#ai-head strong{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:calc(14px*var(--fs,1))}
#ai-chip{font:calc(11px*var(--fs,1)) ui-monospace,Consolas,monospace;background:#404042;color:#93c5fd;padding:2px 8px;border-radius:99px;flex:0 1 auto;min-width:0;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#ai-head button{padding:0 8px}
#ai-settings{display:none;flex-direction:column;gap:6px;padding:8px;border-bottom:1px solid #454547;background:#1d1d1f}
#ai-settings.open{display:flex}
#ai-settings{flex:none;max-height:42%;overflow-y:auto}
#ai-settings.open~#ai-chips{display:none!important}
#ai-head,#ai-chips,#ai-foot{flex:none}
#ai-settings input,#ai-settings select{width:100%;background:#454547;border:1px solid #59595b;border-radius:4px;padding:6px 8px;outline:none;min-height:var(--b)}
#ai-settings .row{display:flex;gap:6px}#ai-settings .row>input{flex:1}
#ai-save{background:#0a84ff!important}#ai-save:hover{background:#0a84ff!important}
#ai-note{font-size:calc(11px*var(--fs,1));color:#9ca3af;min-height:1.3em}
#ai-msgs{flex:1;min-height:0;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:8px}
.ai-empty{margin:auto;text-align:center;color:#9ca3af;max-width:260px}
.ai-m{padding:7px 10px;border-radius:8px;white-space:pre-wrap;word-break:break-word;user-select:text}
.ai-m.user{background:#404042;align-self:flex-end;max-width:92%;border-bottom-right-radius:3px}
.ai-m.assistant{background:#1d1d1f;border:1px solid #454547;align-self:flex-start;max-width:100%;border-bottom-left-radius:3px}
.ai-m.err{background:#7f1d1d;border-color:#7f1d1d}
.ai-m code{font:calc(12px*var(--fs,1)) 'Fira Code',Consolas,monospace;background:#454547;padding:0 4px;border-radius:3px}
.ai-m pre{position:relative;margin:6px 0 2px;padding:26px 10px 9px;background:#1d1d1f;border:1px solid #454547;border-radius:6px;overflow-x:auto;white-space:pre;font:calc(12px*var(--fs,1))/1.55 'Fira Code',Consolas,monospace}
.ai-shot-img{display:block;max-width:180px;max-height:110px;margin-top:6px;border-radius:4px;border:1px solid #59595b}
.ai-m pre code{background:none;padding:0}\n.ai-modlist{flex:none;min-height:40px;max-height:180px;overflow-y:auto;border:1px solid #454547;border-radius:6px;background:#1d1d1f;margin:4px 0}.ai-modlist[hidden]{display:none}.ai-mod{padding:8px 10px;font-size:13px;border-bottom:1px solid #2c2c2e;word-break:break-all;cursor:pointer}.ai-mod:active{background:#0a84ff}\n.ai-m .ai-h{display:block;margin-top:4px;color:#93c5fd}.ai-m a{color:#0a84ff}.ai-m hr{border:0;border-top:1px solid #454547;margin:6px 0}
.ai-m pre .ai-copy{position:absolute;top:4px;right:4px;font-size:calc(11px*var(--fs,1));min-height:0;padding:1px 7px}
.ai-caret::after{content:"";display:inline-block;width:7px;height:1em;background:#0a84ff;margin-left:2px;vertical-align:-2px;animation:ai-b 1s steps(2) infinite}
@keyframes ai-b{50%{opacity:0}}
.ai-actmark{color:#9ca3af;font-style:italic;margin:4px 0}
.ai-act{margin-top:8px;padding:8px;background:#1d1d1f;border:1px solid #454547;border-radius:6px;white-space:normal}
.ai-act h5{margin:0 0 4px;font-size:calc(12px*var(--fs,1));color:#93c5fd}
.ai-act ul{margin:0 0 6px;padding-left:18px}.ai-act li{margin:1px 0;font:calc(12px*var(--fs,1)) 'Fira Code',Consolas,monospace}
.ai-act .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.ai-act .st{font-size:calc(11px*var(--fs,1));color:#9ca3af}.ai-act .st.ok{color:#6ee7b7}.ai-act .st.bad{color:#fca5a5}.ai-act .st.warn{color:#fcd34d}
.ai-act .rs{font-size:calc(11px*var(--fs,1));color:#93c5fd}.ai-act .rs.ok{color:#6ee7b7}.ai-act .rs.bad{color:#fca5a5}.ai-act .ai-extra{margin-top:6px}
#ai-chips{display:flex;gap:6px;padding:0 10px 8px;overflow-x:auto;scrollbar-width:none}
#ai-chips::-webkit-scrollbar{display:none}
#ai-chips button{background:#1d1d1f;border:1px solid #454547;border-radius:99px;color:#9ca3af;white-space:nowrap;min-height:calc(26px*var(--bs,1))}
#ai-chips button:hover{color:#93c5fd;border-color:#0a84ff;background:#1d1d1f}
#ai-foot{position:relative;display:flex;flex-direction:column;gap:5px;padding:8px;border-top:1px solid #454547;background:#1d1d1f}
#ai-foot .row{display:flex;gap:6px;align-items:stretch}
#ai-menu{position:absolute;left:8px;right:8px;bottom:calc(100% - 4px);display:flex;flex-direction:column;gap:2px;padding:6px;background:#2c2c2e;border:1px solid #59595b;border-radius:8px;box-shadow:0 -6px 20px rgba(0,0,0,.5);z-index:2}
#ai-menu[hidden]{display:none}
#ai-menu label{display:flex;gap:8px;align-items:center;font-size:calc(12px*var(--fs,1));color:#e5e7eb;padding:6px 4px;border-radius:4px;cursor:pointer}
#ai-menu label:hover{background:#454547}
#ai-menu input{flex:none;width:18px;height:18px}
#ai-opts{font-size:calc(18px*var(--fs,1));font-weight:700;padding:0 10px!important}
#ai-opts[aria-expanded="true"]{background:#0a84ff}
#ai-input{flex:1;min-width:0;background:#454547;border:1px solid #59595b;border-radius:6px;padding:6px 8px;resize:none;height:calc(50px*var(--bs,1));outline:none}
#ai-input::placeholder{color:#9ca3af}
#ai-send{background:#0a84ff!important;font-weight:700;padding:0 14px!important}#ai-send:hover{background:#0a84ff!important}
#ai-meter{flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;width:calc(58px*var(--fs,1));font-size:calc(10px*var(--fs,1));color:#9ca3af;cursor:help}
#ai-ring{flex:none;width:calc(34px*var(--fs,1));height:calc(34px*var(--fs,1))}
#ai-ring circle{fill:none;stroke-width:4}
#ai-ring .bg{stroke:#454547}
#ai-meter-fill{stroke:#0a84ff;stroke-linecap:round;transition:stroke-dasharray .3s,stroke .3s}
#ai-meter.warn #ai-meter-fill{stroke:#f59e0b}#ai-meter.crit #ai-meter-fill{stroke:#ef4444}
#ai-meter-pct{fill:#e5e7eb;font:700 9.5px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central}
#ai-meter-nums{color:#e5e7eb;white-space:nowrap;line-height:1.1}
@media (prefers-reduced-motion:reduce){#ai-meter-fill{transition:none}}
@media (max-width:700px) and (min-height:561px){
#ai-panel{left:0;right:0;bottom:var(--ai-kb,0px);width:auto;max-width:none;height:60vh;max-height:calc(var(--ai-vh,100vh) - 8px);border-radius:8px 8px 0 0;border-width:1px 0 0}}
@media (max-height:560px){
#ai-panel{top:44px;bottom:var(--ai-kb,0px);right:0;left:auto;height:auto;max-height:none;width:min(48%,420px);border-radius:0;border-width:0 0 0 1px}
#ai-input{height:calc(36px*var(--bs,1))}#ai-foot{padding:5px 8px}#ai-chips{padding-bottom:5px}#ai-ring{width:calc(28px*var(--fs,1));height:calc(28px*var(--fs,1))}}
@media (max-height:300px){#ai-panel{top:4px}}
@media (prefers-reduced-motion:reduce){.ai-caret::after{animation:none}}
`;
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);

    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const $ = id => document.getElementById(id);
    const history = [];
    function newRbxThreadId() {
        const c = window.crypto;
        try {
            if (c && typeof c.randomUUID === 'function') return c.randomUUID();
        } catch (e) {
            /* use the fallback below */
        }
        const b = new Uint8Array(16);
        try {
            if (c && typeof c.getRandomValues === 'function') c.getRandomValues(b);
            else throw new Error('crypto unavailable');
        } catch (e) {
            for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
        }
        b[6] = (b[6] & 0x0f) | 0x40;
        b[8] = (b[8] & 0x3f) | 0x80;
        const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
        return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
    }
    let rbxThreadId = newRbxThreadId();
    let busy = false;

    const panel = document.createElement('div');
    panel.id = 'ai-panel';
    panel.setAttribute('aria-label', T('title').replace('🤖 ', ''));
    panel.innerHTML = `
<div id="ai-head"><strong>${esc(T('title'))}</strong><span id="ai-chip"></span><button id="ai-diag" title="${esc(T('diag'))}">⌁</button><button id="ai-gear" title="${esc(T('settings'))}" aria-expanded="false">⚙</button><button id="ai-clear" title="${esc(T('clear'))}">🗑</button><button id="ai-close" title="${esc(T('close'))}">✕</button></div>
<div id="ai-settings">
  <select id="ai-preset" aria-label="${esc(T('provider'))}">${PRESETS.map((p, i) => `<option value="${i}">${esc(p[0])}</option>`).join('')}</select>
  <input id="ai-url" aria-label="${esc(T('url_aria'))}" placeholder="${esc(T('url_ph'))}">
  <input id="ai-key" type="password" placeholder="${esc(T('key_ph'))}" autocomplete="off">
  <div class="row"><input id="ai-model" autocomplete="off" aria-label="${esc(T('model_aria'))}" placeholder="${esc(T('model_ph'))}"><button id="ai-load">${esc(T('list'))}</button></div>
  <div id="ai-modlist" class="ai-modlist" hidden></div>
  <div class="row"><textarea id="ai-mcpcfg" rows="4" style="width:100%" spellcheck="false" placeholder="${esc(T('mcp_ph'))}"></textarea></div>
  <div class="row"><button id="ai-save">${esc(T('save'))}</button><button id="ai-clrkey">${esc(T('clrkey'))}</button></div>
  <div id="ai-note"></div>
</div>
<div id="ai-msgs" aria-live="polite"></div>
<div id="ai-chips">${QUICK.map((q, i) => `<button type="button" data-q="${i}">${esc(q[0])}</button>`).join('')}</div>
<div id="ai-foot">
  <div id="ai-menu" hidden>
    <label><input type="checkbox" id="ai-ctx" checked> ${esc(T('ctx'))}</label>
    <label><input type="checkbox" id="ai-auto" checked> ${esc(T('auto'))}</label>
    <label><input type="checkbox" id="ai-autofix"> ${esc(T('autofix'))}</label>
    <label><input type="checkbox" id="ai-mcp"> ${esc(T('mcp'))}</label>
    <label><input type="checkbox" id="ai-shot"> ${esc(T('shot'))}</label>
  </div>
  <div class="row">
    <div id="ai-meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="${esc(T('meter'))}" title="${esc(T('meter'))}"><svg id="ai-ring" viewBox="0 0 40 40" aria-hidden="true"><circle class="bg" cx="20" cy="20" r="16" pathLength="100"/><circle id="ai-meter-fill" cx="20" cy="20" r="16" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 20 20)"/><text id="ai-meter-pct" x="20" y="20.5">0%</text></svg><span id="ai-meter-nums"></span></div>
    <textarea id="ai-input" placeholder="${esc(T('input_ph'))}"></textarea>
    <button id="ai-opts" type="button" title="${esc(T('opts'))}" aria-haspopup="true" aria-expanded="false">⋮</button>
    <button id="ai-send" aria-label="${esc(T('send'))}">▶</button>
  </div>
</div>`;
    document.body.appendChild(panel);

    const setNote = t => {
        $('ai-note').textContent = t || '';
    };
    const setChip = m => {
        $('ai-chip').textContent = m || T('no_model');
    };
    const jget = async url => (await fetch(url, { headers: HDR })).json();
    const jpost = async (url, body) =>
        (
            await fetch(url, {
                method: 'POST',
                headers: Object.assign({ 'Content-Type': 'application/json' }, HDR),
                body: JSON.stringify(body),
            })
        ).json();

    function showEmpty() {
        $('ai-msgs').innerHTML = '<div class="ai-empty">' + esc(T('empty')) + '</div>';
        $('ai-chips').style.display = '';
    }

    async function loadCfg() {
        try {
            const c = await jget('/api/assistant/config');
            if (!c.ok) {
                setNote(c.error || T('error'));
                return;
            }
            $('ai-url').value = c.base_url;
            $('ai-model').value = c.model;
            $('ai-mcpcfg').value = c.mcp && c.mcp !== '{}' ? c.mcp : '';
            setChip(c.model);
            scheduleMeter();
            $('ai-key').value = '';
            $('ai-key').placeholder = c.has_key ? T('key_saved_ph') : T('key_ph');
            const idx = PRESETS.findIndex(p => p[1] === c.base_url);
            $('ai-preset').value = String(idx >= 0 ? idx : PRESETS.length - 1);
            if (!c.model) {
                $('ai-settings').classList.add('open');
                $('ai-gear').setAttribute('aria-expanded', 'true');
            }
        } catch (e) {
            setNote(T('no_server', { msg: e }));
        }
    }

    // Formatting: ``` blocks -> <pre>, `code` -> <code>, **bold**, *italic*, # headings, lists, [text](http…)
    function inline(t) {
        return t
            .split('`')
            .map((x, i) => {
                if (i % 2) return '<code>' + esc(x) + '</code>';
                return esc(x)
                    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
                    .replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=$|[\s).,!?:;])/g, '$1<i>$2</i>')
                    .replace(
                        /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g,
                        '<a href="$2" target="_blank" rel="noopener">$1</a>'
                    );
            })
            .join('');
    }
    function fmtText(p) {
        return p
            .split('\n')
            .filter(l => !/^\s*(User|Response) Safety:\s*\w+\s*$/i.test(l))
            .map(line => {
                let m;
                if ((m = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line))) return '<b class="ai-h">' + inline(m[1]) + '</b>';
                if ((m = /^(\s*)[-*•]\s+(.*)$/.exec(line))) return m[1] + '• ' + inline(m[2]);
                if (/^\s*([-*_])\1{2,}\s*$/.test(line)) return '<hr>';
                return inline(line);
            })
            .join('\n');
    }
    function fmt(text) {
        return String(text)
            .split('```')
            .map((p, i) => {
                if (i % 2 === 0) return fmtText(p);
                if (isActBlock(p)) return '<div class="ai-actmark">' + esc(T('act_prep')) + '</div>';
                const code = p.replace(/^[a-zA-Z0-9_+-]*\n/, '').replace(/\n$/, '');
                return (
                    '<pre><button type="button" class="ai-copy">' + esc(T('copy')) + '</button>' + esc(code) + '</pre>'
                );
            })
            .join('');
    }

    function addMsg(role, text, cls) {
        const e = $('ai-msgs').querySelector('.ai-empty');
        if (e) e.remove();
        const d = document.createElement('div');
        d.className = 'ai-m ' + role + (cls ? ' ' + cls : '');
        if (role === 'assistant' && !cls) d.innerHTML = fmt(text);
        else d.textContent = text;
        $('ai-msgs').appendChild(d);
        $('ai-msgs').scrollTop = $('ai-msgs').scrollHeight;
        return d;
    }

    const CTX_PROPS = [
        'Position',
        'Rotation',
        'Size',
        'Transparency',
        'Reflectance',
        'Anchored',
        'CanCollide',
        'CastShadow',
    ];
    function ctxProps(props) {
        const o = {};
        CTX_PROPS.forEach(k => {
            if (props && props[k] !== undefined) o[k] = props[k];
        });
        const c8 = props && props.Color3uint8,
            c = props && (props.Color || props.Color3);
        if (c8 && typeof c8 === 'object' && 'r' in c8)
            o.Color = { r: Math.round(c8.r), g: Math.round(c8.g), b: Math.round(c8.b) };
        else if (c && typeof c === 'object' && 'r' in c)
            o.Color = { r: Math.round(c.r * 255), g: Math.round(c.g * 255), b: Math.round(c.b * 255) };
        return JSON.stringify(o);
    }
    function sceneSummary() {
        const out = [];
        try {
            const SKIP = ['Terrain', 'Camera'];
            const walk = (nodes, depth) => {
                let shown = 0;
                for (const n of nodes || []) {
                    if (SKIP.includes(n.cls)) continue;
                    if (out.length >= 150) return;
                    if (shown++ >= 25) {
                        out.push('  '.repeat(depth) + '… (+' + (nodes.length - 25) + ')');
                        return;
                    }
                    out.push('  '.repeat(depth) + n.ref + ': ' + n.name + ' (' + n.cls + ')');
                    if (depth < 3) walk(n.children, depth + 1);
                }
            };
            for (const root of typeof treeData !== 'undefined' ? treeData : []) {
                if (!(root.children || []).length && root.cls !== 'Workspace') continue;
                out.push(root.ref + ': ' + root.name + ' (' + root.cls + ')');
                walk(root.children, 1);
            }
        } catch (e) {
            /* the tree is not loaded yet */
        }
        return out.length ? T('ctx_scene') + '\n' + out.join('\n') : '';
    }

    // Context is sent in parts: the server decides how much of each to keep (the scene with refs is trimmed last)
    async function buildContext() {
        if (!$('ai-ctx').checked) return {};
        const out = { selection: '', scene: '', script: '', output: '' };
        try {
            const refs = [],
                sel = [];
            if (typeof selectedRefs !== 'undefined' && selectedRefs && selectedRefs.size)
                refs.push(...Array.from(selectedRefs).slice(0, 5));
            else if (typeof selectedRef !== 'undefined' && selectedRef !== null) refs.push(selectedRef);
            for (const ref of refs) {
                const r = await (await fetch('/api/instance/' + ref)).json();
                if (r.ok)
                    sel.push(
                        T('ctx_obj', {
                            ref: ref,
                            name: (r.props && r.props.Name) || '?',
                            cls: r.cls,
                            props: ctxProps(r.props),
                        })
                    );
            }
            out.selection = sel.join('\n');
            if (typeof currentScriptRef !== 'undefined' && currentScriptRef !== null) {
                const r = await (await fetch('/api/instance/' + currentScriptRef)).json();
                if (r.ok && r.props) {
                    let src = r.props.Source || '';
                    if (typeof cmEditor !== 'undefined' && cmEditor && typeof cmEditor.getValue === 'function')
                        src = cmEditor.getValue();
                    out.script =
                        T('ctx_script', { name: r.props.Name || '?', cls: r.cls }) + '\n' + src.slice(0, 40000);
                }
            }
            out.scene = sceneSummary();
            const od = outputDigest(25, 10),
                playing = isRunning();
            if (od.lines.length || playing)
                out.output =
                    T('ctx_output', { state: T(playing ? 'st_running' : 'st_stopped') }) +
                    '\n' +
                    (od.lines.join('\n') || '(no output)');
        } catch (e) {
            /* context is optional */
        }
        return out;
    }

    // ===== Context fill indicator: the estimate is computed by the server (/api/assistant/usage) =====
    const fmtK = n => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k' : String(n));
    let meterSeq = 0,
        meterTimer = 0;
    async function updateMeter() {
        if (busy || !panel.classList.contains('open') || document.hidden) return;
        const seq = ++meterSeq;
        try {
            const r = await jpost('/api/assistant/usage', {
                messages: history,
                draft: $('ai-input').value,
                ctx: await buildContext(),
                has_image: $('ai-shot').checked,
            });
            if (seq !== meterSeq || !r || !r.ok) return;
            const pct = Math.max(0, r.percent),
                m = $('ai-meter');
            $('ai-meter-fill').setAttribute('stroke-dasharray', Math.min(100, pct).toFixed(1) + ' 100');
            m.classList.toggle('warn', pct >= 70 && pct < 90);
            m.classList.toggle('crit', pct >= 90);
            $('ai-meter-pct').textContent = (r.assumed ? '≈' : '') + Math.round(pct) + '%';
            $('ai-meter-nums').textContent = fmtK(r.used) + ' / ' + fmtK(r.window);
            m.setAttribute('aria-valuenow', String(Math.round(Math.min(100, pct))));
            const p = r.parts || {};
            const tip = [
                T('meter_tip', {
                    s: fmtK(p.system || 0),
                    e: fmtK(p.editor || 0),
                    h: fmtK(p.history || 0),
                    i: fmtK(p.input || 0),
                    used: fmtK(r.used),
                    win: fmtK(r.window),
                }),
            ];
            if (r.assumed) tip.push(T('meter_assumed', { win: fmtK(r.window) }));
            if (r.truncated) tip.push(T('meter_trunc'));
            if (r.dropped) tip.push(T('meter_drop', { n: r.dropped }));
            if (pct >= 70) tip.push(T('meter_full'));
            m.title = tip.join('\n');
        } catch (e) {
            /* the indicator is not critical */
        }
    }
    const scheduleMeter = () => {
        clearTimeout(meterTimer);
        meterTimer = setTimeout(updateMeter, 500);
    };

    // ===== Scene actions: the assistant sends an ```rbx-actions block with a JSON array =====
    const ACT_PROPS = {
        Position: 'v3',
        Rotation: 'v3',
        Size: 'size',
        Color: 'color',
        Transparency: 'unit',
        Reflectance: 'unit',
        Anchored: 'bool',
        CanCollide: 'bool',
        CastShadow: 'bool',
        Name: 'str',
        Source: 'src',
    };
    const SCRIPT_CLASSES = ['Script', 'LocalScript', 'ModuleScript'];
    const ACT_CLASSES = [
        'Part',
        'WedgePart',
        'SpherePart',
        'CornerWedgePart',
        'SpawnLocation',
        'Folder',
        'Model',
    ].concat(SCRIPT_CLASSES);
    const PROTECTED = ['Terrain', 'Camera'];
    const bad = what => new Error(T('act_bad', { what: what }));
    const num = (x, lo, hi, what) => {
        const f = Number(x);
        if (!isFinite(f)) throw bad(what);
        return Math.max(lo, Math.min(hi, f));
    };

    function normVal(kind, v, what) {
        if (kind === 'v3' || kind === 'size') {
            let o = v;
            if (typeof v === 'string') {
                const m = v.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi);
                o = m && m.length >= 3 ? m : null;
            }
            if (Array.isArray(o)) o = { x: o[0], y: o[1], z: o[2] };
            else if (o && typeof o === 'object' && !('x' in o) && 'X' in o) o = { x: o.X, y: o.Y, z: o.Z };
            if (!o || typeof o !== 'object') throw bad(what);
            const lo = kind === 'size' ? 0.05 : -100000,
                hi = kind === 'size' ? 2048 : 100000;
            return { x: num(o.x, lo, hi, what), y: num(o.y, lo, hi, what), z: num(o.z, lo, hi, what) };
        }
        if (kind === 'color') {
            if (typeof v === 'string' && /^#?[0-9a-f]{6}$/i.test(v)) {
                const h = v.replace('#', '');
                return {
                    r: parseInt(h.slice(0, 2), 16),
                    g: parseInt(h.slice(2, 4), 16),
                    b: parseInt(h.slice(4, 6), 16),
                };
            }
            if (!v || typeof v !== 'object') throw bad(what);
            return {
                r: Math.round(num(v.r, 0, 255, what)),
                g: Math.round(num(v.g, 0, 255, what)),
                b: Math.round(num(v.b, 0, 255, what)),
            };
        }
        if (kind === 'unit') return num(v, 0, 1, what);
        if (kind === 'bool') {
            if (typeof v !== 'boolean') throw bad(what);
            return v;
        }
        if (kind === 'src') {
            if (typeof v !== 'string') throw bad(what);
            return v.slice(0, 200000);
        }
        if (kind === 'str') {
            if (typeof v !== 'string' || !v.trim()) throw bad(what);
            return v.slice(0, 100);
        }
        throw bad(what);
    }
    const aapi = (method, url, body) =>
        typeof api === 'function'
            ? api(method, url, body)
            : fetch(url, {
                  method: method,
                  headers: { 'Content-Type': 'application/json' },
                  body: body ? JSON.stringify(body) : undefined,
              }).then(r => r.json());
    const postProp = (ref, prop, value) => aapi('POST', '/api/instance/' + ref, { prop: prop, value: value });
    const nodeName = ref => {
        try {
            const n = treeByRef[ref];
            return (n && n.name) || String(ref);
        } catch (e) {
            return String(ref);
        }
    };
    const isRoot = ref => {
        try {
            return treeData.some(n => n.ref === ref);
        } catch (e) {
            return false;
        }
    };
    const fmtVal = v =>
        typeof v === 'string' && v.length > 40
            ? v.slice(0, 37).replace(/\n/g, ' ') + '…'
            : v && typeof v === 'object'
              ? Object.keys(v)
                    .map(k => +(+v[k]).toFixed(2))
                    .join(', ')
              : String(v);

    // Free models often forget the rbx-actions label (they write ```json, ``` or a bare array) — accept everything
    // that parses into an array of objects with an "op" field.
    function _actList(src) {
        try {
            const j = JSON.parse(src.trim());
            const arr = Array.isArray(j) ? j : [j];
            return arr.length && arr.every(a => a && typeof a === 'object' && typeof a.op === 'string') ? arr : null;
        } catch (e) {
            return null;
        }
    }
    function isActBlock(p) {
        if (/^rbx-actions\b/.test(p)) return true;
        return !!_actList(p.replace(/^[a-zA-Z0-9_+-]*[ \t]*\n/, ''));
    }
    // Models often break JSON: real newlines inside "source", unescaped quotes in code,
    // a comma before ], a reply cut off by the token limit. First try as is, then repair, then show
    // a clear error with the fragment around the position.
    function repairJson(src) {
        let out = '',
            inStr = false,
            esc = false,
            depth = 0,
            lastEnd = -1;
        const n = src.length;
        for (let i = 0; i < n; i++) {
            const ch = src[i];
            if (inStr) {
                if (esc) {
                    esc = false;
                    const ok =
                        '"\\/bfnrt'.indexOf(ch) >= 0 || (ch === 'u' && /^[0-9a-fA-F]{4}$/.test(src.substr(i + 1, 4)));
                    out += ok ? '\\' + ch : '\\\\' + ch; // invalid escape (\d, \$) — this is a literal backslash
                    continue;
                }
                if (ch === '\\') {
                    esc = true;
                    continue;
                }
                if (ch === '"') {
                    let j = i + 1;
                    while (j < n && /\s/.test(src[j])) j++;
                    if (j >= n || ',:}]'.indexOf(src[j]) >= 0) {
                        inStr = false;
                        out += '"';
                    } else out += '\\"'; // a quote inside code without escaping
                    continue;
                }
                if (ch === '\n') out += '\\n';
                else if (ch === '\r') out += '\\r';
                else if (ch === '\t') out += '\\t';
                else if (ch < ' ') out += '\\u' + ('000' + ch.charCodeAt(0).toString(16)).slice(-4);
                else out += ch;
                continue;
            }
            if (ch === '"') {
                inStr = true;
                out += ch;
                continue;
            }
            if (ch === '{' || ch === '[') {
                depth++;
                out += ch;
                continue;
            }
            if (ch === '}' || ch === ']') {
                out = out.replace(/,\s*$/, '');
                out += ch;
                depth--;
                if (ch === '}' && depth === 1) lastEnd = out.length; // a complete action of the top-level array has closed
                continue;
            }
            out += ch;
        }
        const truncated = inStr || depth !== 0;
        if (truncated) {
            if (lastEnd < 0) return { text: out, truncated: true };
            out = out.slice(0, lastEnd) + ']'; // drop the last unfinished action
        }
        return { text: out, truncated: truncated };
    }
    function jsonErrorInfo(body, e) {
        const m = /position (\d+)/.exec((e && e.message) || '');
        if (!m) return (e && e.message) || String(e);
        const p = +m[1],
            fl = x => x.replace(/\r?\n/g, '⏎');
        return e.message + ' — …' + fl(body.slice(Math.max(0, p - 25), p)) + '⟦!⟧' + fl(body.slice(p, p + 25)) + '…';
    }
    function parseBlock(body) {
        try {
            const j = JSON.parse(body);
            return { arr: Array.isArray(j) ? j : [j] };
        } catch (e) {
            const info = jsonErrorInfo(body, e);
            try {
                const r = repairJson(body),
                    j = JSON.parse(r.text),
                    arr = Array.isArray(j) ? j : [j];
                if (arr.length && arr.every(a => a && typeof a === 'object' && typeof a.op === 'string'))
                    return {
                        arr: arr,
                        note: r.truncated ? T('note_cut', { n: arr.length }) : T('note_fixed'),
                        cut: r.truncated,
                    };
            } catch (e2) {
                /* a clear error is shown below */
            }
            return { arr: [], err: info };
        }
    }
    function parseActions(text) {
        const list = [];
        let err = null,
            warn = null;
        const parts = String(text).split('```');
        for (let i = 1; i < parts.length; i += 2) {
            const body = parts[i].replace(/^[a-zA-Z0-9_+-]*[ \t]*\n/, '');
            if (/^rbx-actions\b/.test(parts[i])) {
                const r = parseBlock(body);
                r.arr.forEach(a => list.push(a));
                if (r.err) err = r.err;
                if (r.note) warn = r.note;
            } else {
                const l = _actList(body);
                if (l) l.forEach(a => list.push(a));
            }
        }
        if (!list.length && err === null) {
            // a bare JSON array outside a fence
            const m = /\[\s*\{\s*"op"[\s\S]*\}\s*\]/.exec(parts.filter((x, i) => i % 2 === 0).join('\n'));
            const l = m && _actList(m[0]);
            if (l) l.forEach(a => list.push(a));
        }
        return { list: list.slice(0, 30), err: err, warn: warn, found: list.length > 0 || err !== null };
    }

    const runSecs = a => {
        const n = Math.round(Number(a && a.seconds));
        return n > 0 ? Math.min(60, n) : 0;
    };
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const isRunning = () => typeof isPlaying !== 'undefined' && !!isPlaying;

    // Game output (the editor's Output): errors/warnings matter more than print, take the last lines of each kind
    function outputDigest(maxBad, maxPrint) {
        const L = typeof luaOutputLines !== 'undefined' && Array.isArray(luaOutputLines) ? luaOutputLines : [];
        let e = 0,
            w = 0;
        const bad = [],
            pr = [];
        L.forEach((l, i) => {
            if (l.level === 'error') e += l.count || 1;
            else if (l.level === 'warn') w += l.count || 1;
            (l.level === 'print' ? pr : bad).push(i);
        });
        const pick = bad
            .slice(-maxBad)
            .concat(pr.slice(-maxPrint))
            .sort((x, y) => x - y);
        const lines = pick.map(i => {
            const l = L[i],
                tag = l.level === 'error' ? 'E' : l.level === 'warn' ? 'W' : 'P';
            let t =
                '[' +
                tag +
                ']' +
                (l.source ? ' ' + l.source + ':' : '') +
                ' ' +
                String(l.text).replace(/\s+/g, ' ').slice(0, 300);
            if (l.count > 1) t += ' (x' + l.count + ')';
            if (l.trace && tag !== 'P') t += ' | ' + String(l.trace).split('\n')[0].slice(0, 160);
            return t;
        });
        return { e: e, w: w, lines: lines };
    }

    function describe(a) {
        try {
            if (a.op === 'set')
                return T('act_set', { name: nodeName(+a.ref), ref: a.ref, prop: a.prop, val: fmtVal(a.value) });
            if (a.op === 'create')
                return (
                    T('act_create', { cls: a.class || 'Part', name: a.name || a.class || 'Part' }) +
                    (a.source || (a.props && a.props.Source)
                        ? ' (' + String(a.source || a.props.Source).split('\n').length + ' ' + T('lines') + ')'
                        : '')
                );
            if (a.op === 'move')
                return (
                    '→ ' +
                    nodeName(+a.ref) +
                    ' [' +
                    a.ref +
                    '] ⇒ ' +
                    (a.parent !== undefined ? (isFinite(+a.parent) ? nodeName(+a.parent) : a.parent) : '?')
                );
            if (a.op === 'delete') return T('act_delete', { name: nodeName(+a.ref), ref: a.ref });
            if (a.op === 'play') return T('act_play', { sec: runSecs(a) ? ' · ' + runSecs(a) + T('sec_u') : '' });
            if (a.op === 'stop') return T('act_stop');
        } catch (e) {
            /* a generic variant is below */
        }
        return JSON.stringify(a).slice(0, 80);
    }

    async function exists(ref) {
        const r = await aapi('GET', '/api/instance/' + ref);
        if (!r || !r.ok || r.cls === '?') throw new Error(T('act_no_ref', { ref: ref }));
        return r;
    }

    async function doSet(a, undo, touched) {
        const ref = parseInt(a.ref, 10);
        if (!(a.prop in ACT_PROPS)) throw bad(String(a.prop));
        const info = await exists(ref);
        const val = normVal(ACT_PROPS[a.prop], a.value, a.prop);
        let prop = a.prop,
            send = val;
        if (a.prop === 'Color') {
            if (info.props && info.props.Color3uint8 && typeof info.props.Color3uint8 === 'object')
                prop = 'Color3uint8';
            else send = { r: val.r / 255, g: val.g / 255, b: val.b / 255 };
        }
        const old = info.props ? info.props[prop] : undefined;
        await postProp(ref, prop, send);
        if (old !== undefined) undo.push(() => postProp(ref, prop, old));
        touched.add(ref);
    }

    // names of objects created in the current batch (the browser tree only refreshes after the batch)
    const batch = { names: {}, last: null };
    function resolveParent(x) {
        const n = parseInt(x, 10);
        if (isFinite(n)) return n;
        if (typeof x !== 'string' || !x.trim()) return NaN;
        const want = x.trim().toLowerCase();
        if (batch.names[want] !== undefined) return batch.names[want];
        let hit = null;
        const walk = ns => {
            for (const nd of ns || []) {
                if (!hit && (String(nd.name).toLowerCase() === want || String(nd.cls).toLowerCase() === want)) hit = nd;
                if (!hit) walk(nd.children);
            }
        };
        try {
            walk(treeData);
        } catch (e) {
            /* the tree is unavailable */
        }
        return hit ? hit.ref : NaN;
    }

    async function doMove(a, undo, touched) {
        const ref = resolveParent(a.ref),
            parent = resolveParent(a.parent); // ref/parent: a number or a name
        if (!isFinite(ref)) throw bad('ref');
        if (!isFinite(parent)) throw bad('parent');
        const info = await exists(ref);
        await exists(parent);
        if (isRoot(ref) || PROTECTED.includes(info.cls)) throw new Error(T('act_protected'));
        const r = await aapi('POST', '/api/reparent', { refs: [ref], parent: parent });
        if (!r || !r.ok) throw new Error((r && r.error) || 'reparent failed');
        if (isFinite(info.parent) && info.parent >= 0)
            undo.push(() => aapi('POST', '/api/reparent', { refs: [ref], parent: info.parent }));
        touched.add(ref);
    }

    async function doCreate(a, undo, touched, made) {
        const cls = String(a.class || 'Part');
        if (!ACT_CLASSES.includes(cls)) throw bad(cls);
        const name = typeof a.name === 'string' && a.name.trim() ? a.name.slice(0, 100) : cls;
        const p = a.props || {},
            body = { class: cls, name: name };
        let parent = resolveParent(a.parent);
        if (
            !isFinite(parent) &&
            cls === 'Script' &&
            batch.last &&
            /script\.Parent/.test(String(a.source || p.Source || ''))
        )
            parent = batch.last; // the script controls the object through script.Parent — put it inside
        if (!isFinite(parent)) {
            const roots = typeof treeData !== 'undefined' ? treeData : [];
            const root = c => roots.find(n => n.cls === c);
            let def = root('Workspace');
            if (SCRIPT_CLASSES.includes(cls))
                def = (cls === 'LocalScript' ? root('StarterPlayer') : null) || root('ServerScriptService') || def;
            if (cls === 'LocalScript' && def && def.cls === 'StarterPlayer')
                def = (def.children || []).find(n => n.cls === 'StarterPlayerScripts') || def;
            parent = def ? def.ref : -1;
        } else await exists(parent);
        body.parent = parent;
        const extra = [];
        if (typeof a.source === 'string' && !('Source' in p)) p.Source = a.source;
        for (const k in p) {
            if (k === 'Name' && typeof p[k] === 'string' && p[k].trim()) {
                body.name = p[k].slice(0, 100);
                continue;
            }
            if (!(k in ACT_PROPS) || k === 'Name') continue; // skip an unsupported property (Material etc.) instead of failing the whole batch
            const v = normVal(ACT_PROPS[k], p[k], k);
            if (k === 'Position') {
                body.px = v.x;
                body.py = v.y;
                body.pz = v.z;
            } else if (k === 'Size') {
                body.sx = v.x;
                body.sy = v.y;
                body.sz = v.z;
            } else if (k === 'Color') body.color = { r: v.r / 255, g: v.g / 255, b: v.b / 255 };
            else if (k === 'Anchored') body.anchored = v;
            else if (k === 'CanCollide') body.cancollide = v;
            else if (k === 'Source' && !SCRIPT_CLASSES.includes(cls)) continue;
            else extra.push([k, v]);
        }
        const r = await aapi('PUT', '/api/instance', body);
        if (!r || !r.ok) throw new Error((r && r.error) || 'PUT failed');
        for (const [k, v] of extra) await postProp(r.ref, k, v);
        undo.push(() => aapi('DELETE', '/api/instance/' + r.ref));
        made.push(r.ref);
        batch.names[name.toLowerCase()] = r.ref;
        if (!SCRIPT_CLASSES.includes(cls)) batch.last = r.ref;
    }

    async function doDelete(a, touched) {
        const ref = parseInt(a.ref, 10);
        const info = await exists(ref);
        if (isRoot(ref) || PROTECTED.includes(info.cls)) throw new Error(T('act_protected'));
        await aapi('DELETE', '/api/instance/' + ref);
        touched.add(ref);
    }

    async function refreshEditor(made, touched) {
        try {
            if (typeof loadTree === 'function') await loadTree();
            if (made.length && typeof selectRef === 'function') {
                await selectRef(made[0]);
                if (typeof revealRefs === 'function') revealRefs(made, made[0]);
            } else if (
                typeof selectedRef !== 'undefined' &&
                selectedRef !== null &&
                touched.has(selectedRef) &&
                typeof selectRef === 'function'
            )
                await selectRef(selectedRef);
        } catch (e) {
            /* the UI will refresh on the next action */
        }
    }

    function acc_text_without_block(t) {
        // The Russian alternatives keep markers saved in older chat histories working.
        return String(t)
            .replace(/```[a-zA-Z0-9_+-]*[ \t]*\n\s*\[\s*\{\s*"op"[\s\S]*?```/g, '')
            .replace(/\n?\[(?:Патч (?:применён|отменён)|Patch (?:applied|cancelled))[^\]]*\]/g, '')
            .trim();
    }

    function attachActions(bubble, parsed) {
        const card = document.createElement('div');
        card.className = 'ai-act';
        const acts = parsed.list;
        const hasDelete = acts.some(a => a && a.op === 'delete');
        card.innerHTML =
            '<h5>' +
            esc(T('act_title')) +
            '</h5><ul>' +
            acts.map(a => '<li>' + esc(describe(a || {})) + '</li>').join('') +
            '</ul><div class="row"><button type="button" class="ai-do"></button><button type="button" class="ai-undo" style="display:none"></button><span class="st"></span></div>' +
            '<div class="row ai-extra"><button type="button" class="ai-fix" style="display:none"></button><button type="button" class="ai-sendout" style="display:none"></button><span class="rs"></span></div>';
        const doBtn = card.querySelector('.ai-do'),
            undoBtn = card.querySelector('.ai-undo'),
            st = card.querySelector('.st');
        const fixBtn = card.querySelector('.ai-fix'),
            outBtn = card.querySelector('.ai-sendout'),
            rs = card.querySelector('.rs');
        doBtn.textContent = T('act_apply');
        undoBtn.textContent = T('act_undo');
        let undo = [],
            running = false;

        // The AI sees the error too: a «fix» button (or auto-send with the checkbox) + a note in the history
        function offerFix(msg) {
            if (autoSend(msg)) {
                fixBtn.style.display = 'none';
                return;
            }
            fixBtn.textContent = T('btn_fix');
            fixBtn.style.display = '';
            fixBtn.onclick = () => {
                fixBtn.style.display = 'none';
                send(msg);
            };
        }
        function noteInHistory(text) {
            if (parsed.entry)
                parsed.entry.content =
                    acc_text_without_block(parsed.entry.content) +
                    '\n[Patch error: ' +
                    String(text).slice(0, 600) +
                    ']';
        }

        if (parsed.err) {
            st.textContent = T('act_bad_json', { msg: parsed.err });
            st.className = 'st bad';
            noteInHistory('JSON could not be parsed: ' + parsed.err);
            offerFix(T('fix_json', { msg: parsed.err }));
        } else if (parsed.warn) {
            st.textContent = parsed.warn;
            st.className = 'st warn';
        }

        // ---- starting/stopping the game ----
        function finishRun() {
            const d = outputDigest(25, 10);
            if (!d.e && !d.w) {
                rs.textContent = T('run_clean');
                rs.className = 'rs ok';
                return;
            }
            rs.textContent = T('run_done', { e: d.e, w: d.w });
            rs.className = 'rs bad';
            const msg = T('fix_out', { e: d.e, w: d.w, lines: d.lines.slice(-25).join('\n') });
            if (autoSend(msg)) return;
            outBtn.textContent = T('btn_out');
            outBtn.style.display = '';
            outBtn.onclick = () => {
                outBtn.style.display = 'none';
                send(msg);
            };
        }
        function watchRun(secs) {
            const t0 = Date.now();
            const iv = setInterval(() => {
                if (isRunning() && secs && Date.now() - t0 >= secs * 1000) {
                    try {
                        stopPlay();
                    } catch (e) {
                        /* already stopped */
                    }
                }
                if (!isRunning() || Date.now() - t0 > 600000) {
                    clearInterval(iv);
                    setTimeout(finishRun, 600);
                }
            }, 400);
        }
        async function runGame(a) {
            if (a.op === 'stop') {
                if (isRunning() && typeof stopPlay === 'function') stopPlay();
                setTimeout(finishRun, 600);
                return;
            }
            if (typeof startPlay !== 'function') {
                rs.textContent = T('act_nofn');
                rs.className = 'rs bad';
                return;
            }
            try {
                if (isRunning()) {
                    stopPlay();
                    await sleep(300);
                } // restart: so that the new code runs
                if (typeof clearLuaOutput === 'function') clearLuaOutput();
                await startPlay();
            } catch (e) {
                rs.textContent = T('act_play_fail') + ': ' + e.message;
                rs.className = 'rs bad';
                offerFix(T('fix_run', { msg: T('act_play_fail') + ': ' + e.message, done: '—' }));
                return;
            }
            if (!isRunning()) {
                rs.textContent = T('act_play_fail');
                rs.className = 'rs bad';
                offerFix(T('fix_run', { msg: T('act_play_fail'), done: '—' }));
                return;
            }
            rs.textContent = T('run_on');
            rs.className = 'rs';
            watchRun(runSecs(a));
        }

        async function run() {
            if (running) return;
            running = true;
            doBtn.disabled = true;
            const touched = new Set(),
                made = [],
                post = [];
            let n = 0,
                failMsg = null;
            undo = [];
            batch.names = {};
            batch.last = null;
            try {
                for (const a of acts) {
                    if (!a || typeof a !== 'object') throw bad('?');
                    if (a.op === 'set') await doSet(a, undo, touched);
                    else if (a.op === 'create') await doCreate(a, undo, touched, made);
                    else if (a.op === 'delete') await doDelete(a, touched);
                    else if (a.op === 'move') await doMove(a, undo, touched);
                    else if (a.op === 'play' || a.op === 'stop')
                        post.push(a); // after the tree refresh, when the scene is already saved
                    else throw bad(String(a.op));
                    n++;
                }
                st.textContent = T('act_applied', { n: n });
                st.className = 'st ok';
                if (parsed.entry)
                    parsed.entry.content =
                        acc_text_without_block(parsed.entry.content) + '\n' + patchSummary(acts, made);
            } catch (e) {
                failMsg = e.message;
                st.textContent = T('act_failed', { msg: e.message });
                st.className = 'st bad';
            }
            await refreshEditor(made, touched);
            if (undo.length) undoBtn.style.display = '';
            doBtn.style.display = 'none';
            running = false;
            if (failMsg !== null) {
                const done = summaryParts(acts.slice(0, n), made);
                noteInHistory(failMsg + '. Done ' + n + ' of ' + acts.length + (done ? ': ' + done : ''));
                offerFix(T('fix_run', { msg: failMsg + ' — ' + describe(acts[n] || {}), done: done || '—' }));
            } else {
                for (const a of post) await runGame(a);
            }
            $('ai-msgs').scrollTop = $('ai-msgs').scrollHeight;
        }
        undoBtn.onclick = async () => {
            undoBtn.disabled = true;
            for (const f of undo.reverse()) {
                try {
                    await f();
                } catch (e) {
                    /* skip */
                }
            }
            undo = [];
            st.textContent = T('act_reverted');
            st.className = 'st';
            if (parsed.entry)
                parsed.entry.content =
                    acc_text_without_block(parsed.entry.content).replace(
                        /\n?\[(?:Патч применён|Patch applied):[^\]]*\]/,
                        ''
                    ) + '\n[Patch cancelled by the user]';
            undoBtn.style.display = 'none';
            await refreshEditor([], new Set());
        };
        doBtn.onclick = run;
        bubble.querySelectorAll('.ai-actmark').forEach(e => e.remove());
        bubble.appendChild(card);
        if (!acts.length) {
            doBtn.style.display = 'none';
            return;
        }
        if ($('ai-auto').checked && !hasDelete && !parsed.err && !parsed.warn) run();
        else if (hasDelete) {
            st.textContent = T('act_wait');
            st.className = 'st';
        }
    }

    // Text to show while streaming: strip the pulse \x1f, <think>…</think> and an unfinished/raw rbx-actions block
    function shown(acc) {
        let t = acc.replace(/\x1f/g, '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '');
        t = t.replace(/```rbx-actions[\s\S]*?(```|$)/g, '\n' + T('patch_prep') + '\n');
        return t.trim();
    }
    // Summary of an applied patch for the history: the model sees what was created and with which refs
    function summaryParts(acts, made) {
        let mi = 0;
        return acts
            .map(a => {
                if (!a) return '?';
                if (a.op === 'create') {
                    const r = made[mi++];
                    return (
                        'create ' +
                        (a.class || 'Part') +
                        ' "' +
                        (a.name || a.class || 'Part') +
                        '"' +
                        (r !== undefined ? ' ref=' + r : '')
                    );
                }
                if (a.op === 'set') return 'set ref=' + a.ref + ' ' + a.prop;
                if (a.op === 'move') return 'move ref=' + a.ref + ' → ' + a.parent;
                if (a.op === 'delete') return 'delete ref=' + a.ref;
                return String(a.op);
            })
            .join('; ')
            .slice(0, 900);
    }
    function patchSummary(acts, made) {
        return '[Patch applied: ' + summaryParts(acts, made) + ']';
    }

    // Auto-fix: the error can be sent to the AI with the button, or automatically with the checkbox (at most 2 times in a row)
    let autofixLeft = 2;
    function autoSend(msg) {
        if (!$('ai-autofix').checked || autofixLeft <= 0) return false;
        autofixLeft--;
        let tries = 0;
        const go = () => {
            if (busy && tries++ < 40) return setTimeout(go, 300);
            send(msg, { auto: true });
        };
        setTimeout(go, 300);
        return true;
    }

    // Reads one reply: plain text, or NDJSON events in agentic mode
    async function readReply(resp, onText) {
        const type = resp.headers.get('content-type') || '';
        if (!resp.ok || type.includes('application/json')) {
            const j = await resp.json().catch(() => ({}));
            throw new Error(j.error || 'HTTP ' + resp.status);
        }
        const ndjson = type.includes('ndjson');
        const turn = { id: '', tools: [] };
        const reader = resp.body.getReader();
        const dec = new TextDecoder('utf-8');
        let buf = '';
        const event = line => {
            if (!line.trim()) return;
            const ev = JSON.parse(line);
            if (ev.type === 'turn') turn.id = ev.turn_id;
            else if (ev.type === 'text_delta') onText(ev.text);
            else if (ev.type === 'content_end' && ev.block && ev.block.type === 'tool_use') turn.tools.push(ev.block);
            else if (ev.type === 'error') throw new Error(ev.error);
        };
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            const part = dec.decode(value, { stream: true });
            if (!ndjson) {
                onText(part);
                continue;
            }
            const lines = (buf + part).split('\n');
            buf = lines.pop();
            lines.forEach(event);
        }
        if (ndjson) event(buf);
        return turn;
    }

    // Executes one tool call from the model; only MCP tools can run here, each after confirmation
    async function runTool(t) {
        const out = (text, isError) => ({
            id: t.id,
            name: t.name,
            content: [{ type: 'text', text: text }],
            isError: isError,
            startTime: Date.now(),
        });
        if (!t.name.startsWith('mcp__'))
            return out(
                'This Studio tool is not available in the web editor. Use a ```json actions block instead.',
                true
            );
        const args = t.input || {};
        if (!confirm(T('mcp_ask', { name: t.name, args: JSON.stringify(args).slice(0, 500) })))
            return out('The user rejected this tool call.', true);
        const note = document.createElement('div');
        note.className = 'ai-actmark';
        note.textContent = '🔧 ' + t.name;
        $('ai-msgs').appendChild(note);
        try {
            const r = await jpost('/api/assistant/mcp/call', { name: t.name, arguments: args });
            if (!r.ok) return out(r.error || 'MCP call failed', true);
            const text = (r.result.content || [])
                .map(c => (c.type === 'text' ? c.text : '[' + c.type + ']'))
                .join('\n');
            return out(text || JSON.stringify(r.result), !!r.result.isError);
        } catch (e) {
            return out(String(e), true);
        }
    }

    async function send(textArg, opts) {
        const text = (textArg != null ? textArg : $('ai-input').value).trim();
        if (!text || busy) return;
        if (!(opts && opts.auto)) autofixLeft = 2;
        busy = true;
        if (textArg == null) $('ai-input').value = '';
        $('ai-chips').style.display = 'none';
        let shot = null,
            shotFailed = false;
        if ($('ai-shot').checked) {
            shot = typeof window.rswCaptureScene === 'function' ? window.rswCaptureScene(1024, 0.8) : null;
            shotFailed = !shot;
        }
        const um = addMsg('user', (opts && opts.auto ? '🔁 ' : '') + (shot ? '📷 ' : '') + text);
        if (shot) {
            const im = document.createElement('img');
            im.className = 'ai-shot-img';
            im.src = shot;
            im.alt = '';
            um.appendChild(im);
        }
        history.push({ role: 'user', content: text });
        if (shotFailed) {
            const n = document.createElement('div');
            n.className = 'ai-actmark';
            n.textContent = T('shot_fail');
            $('ai-msgs').appendChild(n);
        }
        const bubble = addMsg('assistant', '');
        bubble.classList.add('ai-caret');
        bubble.textContent = T('thinking');
        let acc = '',
            usedTools = false;
        try {
            for (let attempt = 0; attempt < 2 && !shown(acc) && !usedTools; attempt++) {
                // the free router sometimes returns an empty reply — try again
                const agentic = $('ai-mcp').checked;
                let body = {
                    messages: history,
                    thread_id: rbxThreadId,
                    ctx: await buildContext(),
                    image: shot || undefined,
                    agentic: agentic,
                };
                while (body) {
                    const turn = await readReply(
                        await fetch('/api/assistant/chat', {
                            method: 'POST',
                            headers: Object.assign({ 'Content-Type': 'application/json' }, HDR),
                            body: JSON.stringify(body),
                        }),
                        text => {
                            acc += text;
                            const vis = shown(acc);
                            bubble.innerHTML = vis ? fmt(vis) : esc(T('thinking'));
                            $('ai-msgs').scrollTop = $('ai-msgs').scrollHeight;
                        }
                    );
                    body = null;
                    if (turn.tools.length) {
                        usedTools = true;
                        const results = [];
                        for (const t of turn.tools) results.push(await runTool(t));
                        body = { turn_id: turn.id, tool_results: results };
                        if (acc) acc += '\n\n';
                    }
                }
            }
            acc = acc
                .replace(/\x1f/g, '')
                .replace(/<think>[\s\S]*?(<\/think>|$)/gi, '')
                .trim();
            if (!acc) {
                bubble.textContent = T('empty_reply');
                history.pop();
            } else {
                bubble.innerHTML = fmt(acc);
                const entry = { role: 'assistant', content: acc };
                history.push(entry);
                const parsed = parseActions(acc);
                parsed.entry = entry;
                if (parsed.found) attachActions(bubble, parsed);
            }
        } catch (e) {
            bubble.className = 'ai-m assistant err';
            bubble.textContent = T('err_prefix', { msg: e.message });
            history.pop();
        } finally {
            bubble.classList.remove('ai-caret');
            busy = false;
            updateMeter();
        }
    }

    panel.addEventListener('click', e => {
        if (e.target.classList.contains('ai-copy')) {
            const txt = e.target.parentElement.textContent.slice(e.target.textContent.length);
            if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
            e.target.textContent = T('copied');
        }
        const q = e.target.closest('#ai-chips button');
        if (q) send(QUICK[+q.dataset.q][1]);
    });
    // ===== Dragging the panel by its header (like the debug console); the position is remembered, double-tap on the header resets it =====
    (function () {
        const head = $('ai-head'),
            KEY = 'rsw_ai_panel_pos2'; // pos2: the old saved sizes had been trimmed by dragging
        head.style.touchAction = 'none';
        head.style.cursor = 'move';
        head.title = head.title || '';
        // Visible area: with the on-screen keyboard open it is smaller than window.innerHeight (or the layout viewport)
        const vv = window.visualViewport;
        const visH = () => (vv ? vv.height : window.innerHeight);
        const clamp = (l, t, w, h) => ({
            left: Math.max(0, Math.min(l, window.innerWidth - Math.min(w, window.innerWidth))),
            // the bottom edge is the limit: the panel does not slide down or shrink (previously the height was trimmed and saved that way)
            top: Math.max(0, Math.min(t, visH() - Math.min(h, visH()))),
        });
        // Desired position/size (what the user chose). On resize the panel is recomputed FROM IT,
        // not from the current rectangle: previously the keyboard squeezed the panel and it stayed small.
        let want = null;
        function syncViewport() {
            const kb = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
            panel.style.setProperty('--ai-vh', visH() + 'px');
            panel.style.setProperty('--ai-kb', kb + 'px');
        }
        function place(l, t, w, h) {
            const c = clamp(l, t, w, h);
            panel.style.setProperty('left', c.left + 'px');
            panel.style.setProperty('top', c.top + 'px');
            panel.style.setProperty('right', 'auto');
            panel.style.setProperty('bottom', 'auto');
            panel.style.setProperty('width', Math.min(w, window.innerWidth) + 'px');
            panel.style.setProperty('height', Math.min(h, visH() - c.top) + 'px');
            panel.style.setProperty('max-width', 'none');
            panel.style.setProperty('max-height', 'none');
            return c;
        }
        function reset() {
            want = null;
            ['left', 'top', 'right', 'bottom', 'width', 'height', 'max-width', 'max-height'].forEach(k =>
                panel.style.removeProperty(k)
            );
            try {
                localStorage.removeItem(KEY);
                localStorage.removeItem('rsw_ai_panel_pos');
            } catch (e) {
                /* no storage */
            }
        }
        try {
            const sv = JSON.parse(localStorage.getItem(KEY) || 'null');
            if (sv && [sv.left, sv.top, sv.w, sv.h].every(Number.isFinite)) {
                want = { left: sv.left, top: sv.top, w: sv.w, h: sv.h };
                place(sv.left, sv.top, sv.w, sv.h);
            }
        } catch (e) {
            /* ignore */
        }
        let drag = null,
            lastTap = 0;
        head.addEventListener('pointerdown', e => {
            if (e.target.closest('button, input, select')) return;
            const now = Date.now();
            if (now - lastTap < 350) {
                reset();
                lastTap = 0;
                return;
            }
            lastTap = now;
            const r = panel.getBoundingClientRect();
            drag = { x: e.clientX, y: e.clientY, l: r.left, t: r.top, w: r.width, h: r.height, moved: false };
            try {
                head.setPointerCapture(e.pointerId);
            } catch (err) {
                /* not critical */
            }
        });
        head.addEventListener('pointermove', e => {
            if (!drag) return;
            const dx = e.clientX - drag.x,
                dy = e.clientY - drag.y;
            if (!drag.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
            drag.moved = true;
            place(drag.l + dx, drag.t + dy, drag.w, drag.h);
        });
        const end = () => {
            if (drag && drag.moved) {
                const r = panel.getBoundingClientRect();
                want = { left: r.left, top: r.top, w: drag.w, h: drag.h };
                try {
                    localStorage.setItem(KEY, JSON.stringify({ left: r.left, top: r.top, w: drag.w, h: drag.h }));
                } catch (e) {
                    /* no storage */
                }
            }
            drag = null;
        };
        head.addEventListener('pointerup', end);
        head.addEventListener('pointercancel', end);
        const onViewport = () => {
            syncViewport();
            if (want && panel.style.left) place(want.left, want.top, want.w, want.h);
        };
        window.addEventListener('resize', onViewport);
        window.addEventListener('orientationchange', () => setTimeout(onViewport, 300));
        if (vv) {
            vv.addEventListener('resize', onViewport);
            vv.addEventListener('scroll', syncViewport);
        }
        // some WebViews do not send resize when the keyboard closes — re-check after focus is lost
        panel.addEventListener('focusout', () => setTimeout(onViewport, 350));
        panel.addEventListener('focusin', () => setTimeout(onViewport, 350));
        syncViewport();
    })();

    $('ai-close').onclick = () => panel.classList.remove('open');
    $('ai-gear').onclick = () => {
        const o = $('ai-settings').classList.toggle('open');
        $('ai-gear').setAttribute('aria-expanded', o);
    };
    $('ai-diag').onclick = async () => {
        const button = $('ai-diag');
        button.disabled = true;
        addMsg('assistant', T('diag_running'));
        try {
            const response = await jget('/api/roblox/assistant-diagnostics');
            if (!response.ok) throw new Error(response.error || 'HTTP ' + response.status);
            const lines = [
                '**Python:** ' + response.runtime.python,
                '**OpenSSL:** ' + response.runtime.openssl,
                '**Platform:** ' + response.runtime.platform,
                '**Proxy variables configured:** ' + Object.values(response.proxy).some(Boolean),
                '',
            ];
            for (const host of response.hosts) {
                const dns = host.dns || {};
                lines.push('**' + host.host + '**');
                lines.push(
                    '- DNS: ' +
                        (dns.ok ? 'OK' : 'FAILED') +
                        (dns.addresses ? ' — ' + dns.addresses.join(', ') : '') +
                        (dns.ms != null ? ' · ' + dns.ms + ' ms' : '') +
                        (dns.error ? ' — ' + dns.error : '') +
                        (dns.truncated ? ' · tested ' + dns.tested_count + '/' + dns.total_count + ' IPs' : '')
                );
                for (const ip of host.ips || []) {
                    const tcp = ip.tcp || {};
                    lines.push('**' + ip.ip + ' (' + ip.family + ')**');
                    lines.push(
                        '- TCP 443: ' +
                            (tcp.ok ? 'OK' : 'FAILED') +
                            (tcp.ms != null ? ' · ' + tcp.ms + ' ms' : '') +
                            (tcp.error ? ' — ' + tcp.error : '')
                    );
                    const tls = ip.tls || {};
                    for (const [key, label] of [
                        ['default', 'TLS default'],
                        ['tls_12', 'TLS 1.2'],
                        ['tls_13', 'TLS 1.3'],
                        ['default_alpn_http11', 'TLS default + ALPN http/1.1'],
                    ]) {
                        const result = tls[key] || {};
                        lines.push(
                            '- ' +
                                label +
                                ': ' +
                                (result.ok ? 'OK' : 'FAILED') +
                                (result.version ? ' (' + result.version + ')' : '') +
                                (result.alpn ? ' · ALPN ' + result.alpn : '') +
                                (result.cipher ? ' · ' + result.cipher : '') +
                                (result.ms != null ? ' · ' + result.ms + ' ms' : '') +
                                (result.error ? ' — ' + result.error : '')
                        );
                    }
                }
                lines.push('');
            }
            addMsg('assistant', lines.join('\n'));
        } catch (error) {
            addMsg('assistant', T('diag_failed', { msg: (error && error.message) || error }), 'err');
        } finally {
            button.disabled = false;
        }
    };
    $('ai-clear').onclick = () => {
        history.length = 0;
        rbxThreadId = newRbxThreadId();
        showEmpty();
        updateMeter();
    };
    $('ai-send').onclick = () => send();
    $('ai-input').addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send();
        }
    });
    $('ai-preset').onchange = () => {
        const p = PRESETS[+$('ai-preset').value];
        if (p[1]) $('ai-url').value = p[1];
    };
    $('ai-save').onclick = async () => {
        const body = { base_url: $('ai-url').value, model: $('ai-model').value, mcp: $('ai-mcpcfg').value };
        if ($('ai-key').value.trim()) body.api_key = $('ai-key').value;
        const c = await jpost('/api/assistant/config', body);
        setNote(c.ok ? T('saved') : c.error || T('error'));
        if (c.ok) loadCfg();
    };
    $('ai-clrkey').onclick = async () => {
        const c = await jpost('/api/assistant/config', { clear_key: true });
        setNote(c.ok ? T('key_removed') : c.error || T('error'));
        if (c.ok) loadCfg();
    };
    // datalist does not open in Android WebView — a custom dropdown filtered by the input
    let aiModels = [];
    function renderModList(all) {
        const box = $('ai-modlist'),
            q = $('ai-model').value.trim().toLowerCase();
        const items = aiModels.filter(m => all || !q || m.toLowerCase().includes(q)).slice(0, 200);
        box.innerHTML = items.map(m => '<div class="ai-mod" data-m="' + esc(m) + '">' + esc(m) + '</div>').join('');
        box.hidden = !items.length;
    }
    $('ai-modlist').addEventListener('click', e => {
        const el = e.target.closest('.ai-mod');
        if (!el) return;
        $('ai-model').value = el.dataset.m;
        $('ai-modlist').hidden = true;
    });
    $('ai-model').addEventListener('focus', () => {
        if (aiModels.length) renderModList(true);
    });
    $('ai-model').addEventListener('input', () => {
        if (aiModels.length) renderModList(false);
    });

    $('ai-load').onclick = async () => {
        setNote(T('loading_models'));
        // save the address/key first, otherwise the list would come from the previous provider
        const body = { base_url: $('ai-url').value };
        if ($('ai-key').value.trim()) body.api_key = $('ai-key').value;
        await jpost('/api/assistant/config', body);
        const r = await jget('/api/assistant/models');
        if (!r.ok) {
            setNote(T('models_fail', { msg: r.error }));
            return;
        }
        aiModels = r.models.slice();
        renderModList(true);
        setNote(T('models_n', { n: r.models.length }));
    };

    try {
        if (localStorage.getItem('rsw_ai_auto') === '0') $('ai-auto').checked = false;
    } catch (e) {
        /* no storage */
    }
    $('ai-auto').onchange = () => {
        try {
            localStorage.setItem('rsw_ai_auto', $('ai-auto').checked ? '1' : '0');
        } catch (e) {
            /* no storage */
        }
    };
    try {
        if (localStorage.getItem('rsw_ai_autofix') === '1') $('ai-autofix').checked = true;
    } catch (e) {
        /* no storage */
    }
    $('ai-autofix').onchange = () => {
        try {
            localStorage.setItem('rsw_ai_autofix', $('ai-autofix').checked ? '1' : '0');
        } catch (e) {
            /* no storage */
        }
    };

    try {
        if (localStorage.getItem('rsw_ai_mcp') === '1') $('ai-mcp').checked = true;
    } catch (e) {
        /* no storage */
    }
    $('ai-mcp').onchange = () => {
        try {
            localStorage.setItem('rsw_ai_mcp', $('ai-mcp').checked ? '1' : '0');
        } catch (e) {
            /* no storage */
        }
    };

    try {
        if (localStorage.getItem('rsw_ai_shot') === '1') $('ai-shot').checked = true;
    } catch (e) {
        /* no storage */
    }
    $('ai-shot').onchange = () => {
        try {
            localStorage.setItem('rsw_ai_shot', $('ai-shot').checked ? '1' : '0');
        } catch (e) {
            /* no storage */
        }
        updateMeter();
    };

    // dropdown menu with checkboxes: closes on outside click and on Esc
    const setMenu = open => {
        $('ai-menu').hidden = !open;
        $('ai-opts').setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    $('ai-opts').onclick = e => {
        e.stopPropagation();
        setMenu($('ai-menu').hidden);
    };
    panel.addEventListener('click', e => {
        if (!e.target.closest('#ai-menu') && !e.target.closest('#ai-opts')) setMenu(false);
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') setMenu(false);
    });

    showEmpty();
    $('ai-ctx').addEventListener('change', updateMeter);
    $('ai-input').addEventListener('input', scheduleMeter);
    setInterval(updateMeter, 5000); // selection and the open script change without events for the panel

    // Button in the top bar (blue, like «Account»)
    const bar = document.getElementById('toolbar-top');
    if (bar) {
        const b = document.createElement('button');
        b.className = 'purple';
        b.id = 'ai-btn';
        b.textContent = '🤖 AI';
        b.title = T('btn_title');
        b.onclick = () => {
            panel.classList.toggle('open');
            if (panel.classList.contains('open')) {
                loadCfg();
                updateMeter();
            }
        };
        bar.appendChild(b);
    }
})();
